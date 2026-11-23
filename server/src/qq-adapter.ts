import { QQClient, EV } from './qq-client.js';
import type { BotConfig, ChatMessage } from './types.js';
import { logger } from './logger.js';

/**
 * QQ 官方机器人协议适配层（API v2）
 *
 * 事件来源：
 *   - AT_MESSAGE_CREATE          频道内 @机器人（公开群）
 *   - GROUP_AT_MESSAGE_CREATE    QQ 群里 @机器人
 *   - DIRECT_MESSAGE_CREATE      私聊
 */
export interface QQAdapterEvents {
  onMessage(msg: ChatMessage): void;
}

export class QQAdapter {
  private client: QQClient | null = null;
  private listeners: QQAdapterEvents;

  constructor(private config: BotConfig, listeners: QQAdapterEvents) {
    this.listeners = listeners;
  }

  async start() {
    const { appId, appSecret } = this.config.qq;
    if (!appId || !appSecret) {
      logger.warn('QQ AppID / AppSecret 未配置，机器人不会连接网关，仅以 API-only 模式运行。');
      return;
    }

    this.client = new QQClient({
      appId,
      appSecret,
      sandbox: this.config.qq.sandbox,
    });

    // 事件订阅 —— 三种 @机器人 的来源
    this.client.on(EV.READY, () => {
      logger.info('QQ 官方网关已连接，机器人在线 ✨');
    });

    this.client.on(EV.ERROR, (err) => {
      logger.error('[QQ] 网关错误', err);
    });

    // 频道内 @机器人
    this.client.on(EV.AT_MESSAGE_CREATE, (d) => this.translate(d, 'channel', true));
    // QQ 群 @机器人
    this.client.on(EV.GROUP_AT_MESSAGE_CREATE, (d) => this.translate(d, 'group', true));
    // QQ 群全量消息（需要开放平台开"接收所有消息"开关，intents 已包含）
    this.client.on(EV.GROUP_MESSAGE_CREATE, (d) => this.translate(d, 'group', false));
    // 私聊
    this.client.on(EV.DIRECT_MESSAGE_CREATE, (d) => this.translate(d, 'dm', true));

    // Intents：按官方 v2 文档的位掩码
    // 频道 @ = 1 << 30 (PUBLIC_GUILD_MESSAGES)
    // QQ 群 @  = 需要申请权限后启用，先保守一点
    const PUBLIC_GUILD_MESSAGES = 1 << 30;

    // 订阅所有消息相关事件：频道@、QQ群@、C2C私聊
    const ALL_MSG_INTENTS =
      (1 << 25) |  // GROUP_AND_C2C_EVENT（QQ群@机器人 + 私聊）
      (1 << 30);   // PUBLIC_GUILD_MESSAGES（频道@机器人）
    await this.client.connectGateway(ALL_MSG_INTENTS);
  }

  async stop() {
    await this.client?.close();
    logger.info('QQ Adapter 已断开');
  }

  /**
   * 主动发消息
   * @param target 子频道 ID（频道消息）/ group_openid（QQ 群消息）
   */
  async send(target: string, content: string, replyMessageId?: string) {
    if (!this.client) {
      logger.warn('尚未连接 QQ 网关，无法发送消息');
      return;
    }
    try {
      // 先按频道发 → 失败按群发
      try {
        await this.client.sendChannelMessage(target, content, replyMessageId);
        logger.info(`[QQ] ✅ 发送成功（频道）target=${target.slice(0, 8)}…`);
      } catch {
        await this.client.sendGroupMessage(target, content, replyMessageId);
        logger.info(`[QQ] ✅ 发送成功（群）target=${target.slice(0, 8)}…`);
      }
    } catch (err) {
      logger.error('[QQ] ❌ 发送消息失败', err);
    }
  }

  // ---------- 内部 ----------

  private translate(raw: any, kind: 'channel' | 'group' | 'dm', atBot: boolean) {
    try {
      // GROUP_MESSAGE_CREATE 是群里所有消息，排除机器人自己发的
      if (raw.author?.bot) return;

      const msg: ChatMessage = {
        id: raw.id ?? raw.msg_id ?? '',
        guildId: raw.guild_id ?? '',
        channelId: raw.channel_id ?? '',
        groupOpenid: raw.group_openid ?? '',
        userId: raw.author?.id ?? raw.user_openid ?? '',
        username: raw.author?.username ?? raw.author?.nickname ?? 'unknown',
        content: this.cleanContent(raw.content ?? ''),
        timestamp: raw.timestamp ? new Date(raw.timestamp).getTime() : Date.now(),
        atBot,
        raw,
      };
      logger.info(
        `[QQ] ${kind === 'dm' ? '私聊' : kind === 'group' ? (atBot ? '群@' : '群消息') : '频道@'} ` +
        `来自 ${msg.username}: ${msg.content.slice(0, 80)}`,
      );
      this.listeners.onMessage(msg);
    } catch (err) {
      logger.error('[QQ] 解析消息失败', err);
    }
  }

  private cleanContent(content: string): string {
    return content
      .replace(/<@!?\d+>/g, '')
      .replace(/<[^>]+>/g, '')
      .trim();
  }
}
