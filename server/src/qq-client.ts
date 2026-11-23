/**
 * QQ 官方机器人 API v2 —— 轻量客户端
 *
 * 为什么不直接用 npm 上的 SDK？
 *   @qq-guild-sdk/core@2.2.2 停更 4 年，还在走旧版 Bot {appid}.{token} 鉴权，
 *   跟官方现在的 Access Token 流程完全对不上。
 *   本客户端直接对齐 https://bot.q.qq.com/wiki/develop/api-v2/
 *
 * 流程：
 *   1. 用 AppID + AppSecret POST /app/getAppAccessToken 换短期 access_token（2 小时）
 *   2. REST 请求 Header: Authorization: QQBot {token}
 *   3. WebSocket 网关：GET /gateway 拿 ws_url → OPCode 2 Identify → 心跳 → 收事件
 */
import WebSocket from 'ws';
import { logger } from './logger.js';

export interface QQAPIOptions {
  appId: string;
  appSecret: string;
  sandbox?: boolean;
}

export interface GatewayPayload {
  id?: string;
  op: number;
  d?: any;
  s?: number | null;
  t?: string;
}

/** 网关 OpCode，和官方文档一一对应 */
export const OP = {
  DISPATCH: 0,
  HEARTBEAT: 1,
  IDENTIFY: 2,
  RESUME: 6,
  RECONNECT: 7,
  INVALID_SESSION: 9,
  HELLO: 10,
  HEARTBEAT_ACK: 11,
} as const;

/** 常用事件名 */
export const EV = {
  READY: 'READY',
  ERROR: 'ERROR',
  // 频道内 @机器人
  AT_MESSAGE_CREATE: 'AT_MESSAGE_CREATE',
  // 频道全部消息（需要私域权限）
  MESSAGE_CREATE: 'MESSAGE_CREATE',
  // 群聊：@机器人（仅 @ 才推）
  GROUP_AT_MESSAGE_CREATE: 'GROUP_AT_MESSAGE_CREATE',
  // 群聊：全量消息（需要开放平台后台开"接收所有消息"）
  GROUP_MESSAGE_CREATE: 'GROUP_MESSAGE_CREATE',
  DIRECT_MESSAGE_CREATE: 'DIRECT_MESSAGE_CREATE',
} as const;

const BASE_API = 'https://api.bot.qq.com';
const SANDBOX_API = 'https://sandbox.api.bot.qq.com';

export class QQClient {
  private apiBase: string;
  private appId: string;
  private appSecret: string;

  private accessToken: string | null = null;
  private tokenExpiresAt = 0; // ms
  private tokenRefreshTimer: NodeJS.Timeout | null = null;

  private ws: WebSocket | null = null;
  private lastSeq: number | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private sessionId: string | null = null;
  private reconnectAttempts = 0;
  private eventHandlers = new Map<string, Set<(d: any) => void>>();
  private gatewayURL = '';
  private intents = 0;
  private gatewayRetries = 0;
  private stopped = false;

  constructor(opts: QQAPIOptions) {
    this.appId = opts.appId;
    this.appSecret = opts.appSecret;
    this.apiBase = (opts.sandbox ? SANDBOX_API : BASE_API).replace(/\/$/, '');
  }

  // ------------ Token ------------

  /** 交换 Access Token，自动在过期前 60s 刷新 */
  async ensureToken(): Promise<string> {
    const now = Date.now();
    if (this.accessToken && this.tokenExpiresAt - now > 60_000) return this.accessToken;

    logger.info('[QQ] 正在交换 Access Token…');
    const r = await fetch(`${this.apiBase}/app/getAppAccessToken`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ appId: this.appId, clientSecret: this.appSecret }),
    });
    const data: any = await r.json().catch(() => ({}));
    if (!data.access_token) {
      const msg = data.message ?? `HTTP ${r.status}`;
      throw new Error(`获取 Access Token 失败: ${msg} (code=${data.code ?? '-'})`);
    }
    this.accessToken = data.access_token as string;
    const expiresIn = Number(data.expires_in ?? 7200);
    this.tokenExpiresAt = now + expiresIn * 1000;

    // 定时刷新：比官方建议更早 2 分钟
    if (this.tokenRefreshTimer) clearTimeout(this.tokenRefreshTimer);
    this.tokenRefreshTimer = setTimeout(
      () => this.ensureToken().catch((e) => logger.error('[QQ] Token 自动刷新失败', e)),
      Math.max(10_000, (expiresIn - 120) * 1000),
    );

    logger.info(`[QQ] Access Token 获取成功，${Math.round(expiresIn / 60)} 分钟后过期`);
    return this.accessToken as string;
  }

  // ------------ REST ------------

  private async authHeaders(): Promise<Record<string, string>> {
    const token = await this.ensureToken();
    return {
      authorization: `QQBot ${token}`,
      'content-type': 'application/json',
    };
  }

  async get<T = any>(path: string): Promise<T> {
    const r = await fetch(`${this.apiBase}${path}`, { headers: await this.authHeaders() });
    if (!r.ok) {
      const body = await r.text().catch(() => '');
      throw new Error(`GET ${path} -> ${r.status} ${body.slice(0, 200)}`);
    }
    return r.json();
  }

  async post<T = any>(path: string, body: any): Promise<T> {
    const r = await fetch(`${this.apiBase}${path}`, {
      method: 'POST',
      headers: await this.authHeaders(),
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`POST ${path} -> ${r.status} ${await r.text()}`);
    return r.json();
  }

  /** 发频道消息 */
  async sendChannelMessage(channelId: string, content: string, replyMessageId?: string) {
    const body: Record<string, unknown> = { content };
    if (replyMessageId) {
      // 引用回复
      body.message_reference = { message_id: replyMessageId, ignore_get_message_error: true };
    }
    return this.post(`/v2/channels/${channelId}/messages`, body);
  }

  /** 发群聊消息（QQ 群） */
  async sendGroupMessage(groupOpenId: string, content: string, replyMessageId?: string, msgSeq?: number) {
    const body: Record<string, unknown> = { content };
    if (replyMessageId) {
      body.msg_id = replyMessageId;
      // 同一个 msg_id 多次回复时必须递增 msg_seq，否则会被判为重复消息（40054005）
      body.msg_seq = msgSeq ?? 1;
    }
    return this.post(`/v2/groups/${groupOpenId}/messages`, body);
  }

  /** 获取网关地址（WebSocket 连接前先调） */
  async getGatewayURL(): Promise<string> {
    const data = await this.get<any>('/gateway');
    const url: string = data?.url;
    if (!url) throw new Error('获取网关地址失败');
    return url;
  }

  // ------------ WebSocket ------------

  on(event: string, handler: (data: any) => void) {
    let set = this.eventHandlers.get(event);
    if (!set) {
      set = new Set();
      this.eventHandlers.set(event, set);
    }
    set.add(handler);
    return () => set?.delete(handler);
  }

  private emit(event: string, data: any) {
    this.eventHandlers.get(event)?.forEach((h) => {
      try { h(data); } catch (e) { logger.error('[QQ] 事件处理器抛错', e); }
    });
    // error 事件也特殊处理
    if (event !== EV.ERROR) this.eventHandlers.get('*')?.forEach((h) => h({ event, data }));
  }

  /**
   * 启动 WebSocket 网关监听
   * @param intents 位掩码，建议：PUBLIC_GUILD_MESSAGES | GROUP_AT_MESSAGE_CREATE
   *   intents 含义：
   *     PUBLIC_GUILD_MESSAGES  1073741824   频道 @机器人
   *     GROUP_AT_MESSAGE_CREATE            QQ 群 @机器人（具体数值请用官方定义）
   */
  async connectGateway(intents: number) {
    this.intents = intents;
    await this._ensureGateway();
  }

  /** 拿网关地址失败时按退避重试——否则本地实例会一直收不到任何消息 */
  private async _ensureGateway() {
    if (this.stopped) return;
    try {
      this.gatewayURL = await this.getGatewayURL();
      logger.info(`[QQ] 网关地址: ${maskWs(this.gatewayURL)}`);
    } catch (e: any) {
      const delay = Math.min(30_000, 3_000 * Math.pow(1.5, this.gatewayRetries++));
      logger.error(`[QQ] 获取网关地址失败，${Math.round(delay / 1000)}s 后重试`, e?.message ?? e);
      setTimeout(() => void this._ensureGateway(), delay).unref?.();
      return;
    }
    this.gatewayRetries = 0;
    await this._wsConnect(this.intents);
  }

  private async _wsConnect(intents: number) {
    const url = this.gatewayURL;
    logger.info(`[QQ] 连接 WebSocket…`);
    this.ws = new WebSocket(url);

    this.ws.on('open', () => logger.info('[QQ] WebSocket 已打开'));

    this.ws.on('message', async (raw) => {
      let payload: GatewayPayload;
      try {
        payload = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (payload.s != null) this.lastSeq = payload.s;

      switch (payload.op) {
        case OP.HELLO: {
          const heartbeatMs = (payload.d as any)?.heartbeatInterval ?? 41250;
          // Identify
          const token = await this.ensureToken();
          const identify: GatewayPayload = {
            op: OP.IDENTIFY,
            d: {
              token: `QQBot ${token}`,
              intents,
              shard: [0, 1],
              properties: {},
            },
          };
          this.ws?.send(JSON.stringify(identify));
          // 心跳
          if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
          this.heartbeatTimer = setInterval(() => {
            if (this.ws?.readyState === WebSocket.OPEN) {
              this.ws.send(JSON.stringify({ op: OP.HEARTBEAT, d: this.lastSeq }));
            }
          }, heartbeatMs);
          logger.info(`[QQ] Hello 收到，heartbeatInterval=${heartbeatMs}ms`);
          break;
        }

        case OP.DISPATCH: {
          const t = payload.t ?? '';
          this.emit(t, payload.d);
          break;
        }

        case OP.HEARTBEAT_ACK:
          break;

        case OP.RECONNECT:
          logger.warn('[QQ] 服务端要求重连');
          this.ws?.close();
          break;

        case OP.INVALID_SESSION:
          logger.warn('[QQ] 会话无效，重新 Identify');
          this.sessionId = null;
          // 简单粗暴：直接重连
          this.ws?.close();
          break;

        default:
          logger.debug(`[QQ] 未处理 opcode=${payload.op}`, payload);
      }
    });

    this.ws.on('close', (code: number, reason: Buffer) => {
      if (this.stopped) return;
      const why = reason?.toString?.() ?? '';
      logger.warn(`[QQ] WebSocket 关闭 code=${code}${why ? ` reason=${why}` : ''}，稍后自动重连`);
      if (this.heartbeatTimer) { clearInterval(this.heartbeatTimer); this.heartbeatTimer = null; }
      // 指数退避重连
      const delay = Math.min(30_000, 3_000 * Math.pow(1.4, this.reconnectAttempts++));
      setTimeout(() => void this._ensureGateway(), delay).unref?.();
    });

    this.ws.on('error', (e) => {
      logger.error('[QQ] WebSocket 错误', e.message ?? e);
      this.emit(EV.ERROR, e);
    });
  }

  async close() {
    this.stopped = true;
    if (this.tokenRefreshTimer) clearTimeout(this.tokenRefreshTimer);
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.ws?.close();
  }
}

function maskWs(url: string) {
  return url.replace(/(access_token=)[^&]+/, '$1●●●●');
}
