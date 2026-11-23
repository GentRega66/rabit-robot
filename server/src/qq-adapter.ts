import { QQClient, EV } from './qq-client.js';
import type { BotConfig, ChatImage, ChatMessage } from './types.js';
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

  constructor(
    private config: BotConfig,
    listeners: QQAdapterEvents,
    /** 已知群成员的 userId -> 昵称，用于把 @ 的 id 还原成名字 */
    private resolveName?: (key: string, userId: string) => string | undefined,
  ) {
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
   * @returns 是否发送成功
   */
  async send(target: string, content: string, replyMessageId?: string, msgSeq?: number): Promise<boolean> {
    if (!this.client) {
      logger.warn('尚未连接 QQ 网关，无法发送消息');
      return false;
    }
    try {
      // 先按频道发 → 失败按群发
      try {
        await this.client.sendChannelMessage(target, content, replyMessageId);
        logger.info(`[QQ] ✅ 发送成功（频道）target=${target.slice(0, 8)}…`);
      } catch {
        try {
          await this.client.sendGroupMessage(target, content, replyMessageId, msgSeq);
          logger.info(`[QQ] ✅ 发送成功（群）target=${target.slice(0, 8)}…`);
        } catch (e: any) {
          // 极端情况下序号仍冲突，换一个区间重试一次
          if (replyMessageId && String(e?.message ?? '').includes('40054005')) {
            logger.warn('[QQ] msg_seq 冲突，换序号重试');
            await this.client.sendGroupMessage(target, content, replyMessageId, (msgSeq ?? 1) + 100);
            logger.info(`[QQ] ✅ 重试发送成功（群）target=${target.slice(0, 8)}…`);
          } else {
            throw e;
          }
        }
      }
      return true;
    } catch (err) {
      const msg = String((err as any)?.message ?? err);
      logger.error('[QQ] ❌ 发送消息失败', err);
      if (msg.includes('40034105') || msg.includes('主动消息失败')) {
        logger.warn(
          '[QQ] 该群未开通「主动消息」权限：只能被动回复。分段消息和主动搭话都会失败，' +
            '可在 QQ 开放平台申请权限，或把 proactive.enabled 设为 false。',
        );
      }
      return false;
    }
  }

  // ---------- 内部 ----------

  private translate(raw: any, kind: 'channel' | 'group' | 'dm', atBot: boolean) {
    try {
      // GROUP_MESSAGE_CREATE 是群里所有消息，排除机器人自己发的
      if (raw.author?.bot) return;

      // QQ 群事件只给 member_openid，没有昵称；退化成"群友+id 尾号"保证能区分不同人
      const author = raw.author ?? {};
      const userId = author.id ?? author.member_openid ?? raw.user_openid ?? raw.group_member_openid ?? '';
      const rawName = author.username ?? author.nickname ?? author.member_nick ?? '';
      const username = rawName || (userId ? `群友${userId.slice(-4)}` : '群友');

      const msg: ChatMessage = {
        id: raw.id ?? raw.msg_id ?? '',
        guildId: raw.guild_id ?? '',
        channelId: raw.channel_id ?? '',
        groupOpenid: raw.group_openid ?? '',
        userId,
        username,
        content: this.cleanContent(raw.content ?? '', raw),
        images: this.extractImages(raw),
        timestamp: raw.timestamp ? new Date(raw.timestamp).getTime() : Date.now(),
        atBot,
        raw,
      };
      logger.info(
        `[QQ] ${kind === 'dm' ? '私聊' : kind === 'group' ? (atBot ? '群@' : '群消息') : '频道@'} ` +
        `来自 ${msg.username}: ${msg.content.slice(0, 80)}` +
        (msg.images?.length ? ` [+${msg.images.length} 张图]` : ''),
      );
      this.listeners.onMessage(msg);
    } catch (err) {
      logger.error('[QQ] 解析消息失败', err);
    }
  }

  /** 从事件里挑出图片附件（QQ 群的 attachments[].content_type = image/*） */
  private extractImages(raw: any): ChatImage[] | undefined {
    const list = Array.isArray(raw.attachments) ? raw.attachments : [];
    const images = list
      .map((a: any) => ({
        url: String(a?.url ?? a?.proxy_url ?? ''),
        contentType: String(a?.content_type ?? ''),
      }))
      .filter(
        (x: ChatImage) =>
          !!x.url &&
          (x.contentType?.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp)(\?|$)/i.test(x.url)),
      );
    return images.length ? images : undefined;
  }

  /**
   * 清洗消息里的 @ 标记：QQ 的 @ 是 markup，直接删掉模型就不知道这句话在对谁说。
   * 这里把 @ 还原成「@昵称」，实在解析不出来的用「@某人」占位。
   */
  private cleanContent(content: string, raw: any): string {
    const key = raw.group_openid ?? raw.guild_id ?? raw.channel_id ?? '';

    // 事件里自带的 mentions 数组：优先用它的昵称
    const names = new Map<string, string>();
    for (const m of raw.mentions ?? []) {
      const id = m?.id ?? m?.member_openid;
      const name = m?.username ?? m?.nick ?? m?.member_nick;
      if (id && name) names.set(String(id), String(name));
    }
    const nameOf = (id: string) =>
      names.get(String(id)) || this.resolveName?.(key, String(id)) || '某人';

    return content
      // QQ 群：<qqbot-at-user id="xxx" />
      .replace(/<qqbot-at-user\s+id="([^"]+)"\s*\/?>/gi, (_, id) => `@${nameOf(id)} `)
      // 频道：<@123> / <@!123>
      .replace(/<@!?([^>]+)>/g, (_, id) => `@${nameOf(id)} `)
      .replace(/<qqbot-at-everyone\s*\/?>/gi, '@全体成员 ')
      .replace(/<qqbot-at-here\s*\/?>/gi, '@在线成员 ')
      // 其余 HTML/markup 一律清掉
      .replace(/<[^>]+>/g, '')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }
}
