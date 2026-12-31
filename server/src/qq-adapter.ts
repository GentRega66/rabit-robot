/**
 * QQAdapter — QQ 官方协议适配层（API v2）
 */

import { QQClient, EV } from './qq-client.js';
import type { BotConfig, ChatImage, ChatMessage } from './types.js';
import { logger } from './logger.js';
import { contentKey } from './group-dedup.js';

/**
 * QQAdapter.send() 的可选参数。
 * @param atUserId 被 @ 的用户 openid（群聊传 member_openid，频道传 user_openid）。
 *   有值时走 markdown 消息类型（msg_type=2），QQ 客户端才会渲染 @ 标签并通知到对方。
 */
export interface SendOptions {
  atUserId?: string;
}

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
  /**
   * inbound 消息去重：QQ 协议对同一条群消息会发两个事件
   * （GROUP_AT_MESSAGE_CREATE + GROUP_MESSAGE_CREATE），id 相同。
   * 只在 id 维度做 10 秒窗口内一次性处理，避免 engine 收到两条相同消息。
   */
  private seenMsg = new Map<string, { t: number; atBot: boolean; botIds?: string[] }>();
  private static readonly INBOUND_DEDUP_MS = 10_000;
  /**
   * 每个群学到的「自己的 member_openid」。
   *
   * 为什么需要：QQ 全量消息事件（GROUP_MESSAGE_CREATE）的 mentions 里放的是
   * member_openid（32 位十六进制串），跟配置里的 appId（纯数字）完全不是一个东西，
   * 直接比对永远不相等 —— 这正是之前「明明 @ 的是自己却判定成别的机器人」的根因。
   *
   * 学习方式：@事件 与全量事件会带同一条消息（发送者+正文相同）。
   * 全量事件的 mentions 里若只有唯一一个 bot，而随后收到了该消息的 @事件
   * （官方语义：@事件只投递给被 @ 的机器人，且 mentions 不含自身），
   * 那么那个唯一的 bot id 就是自己。
   */
  private selfOpenIds = new Map<string, Set<string>>();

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
    this.client.on(EV.AT_MESSAGE_CREATE, (d) => this.translate(d, 'channel', true, EV.AT_MESSAGE_CREATE));
    // QQ 群 @机器人
    this.client.on(EV.GROUP_AT_MESSAGE_CREATE, (d) => this.translate(d, 'group', true, EV.GROUP_AT_MESSAGE_CREATE));
    // QQ 群全量消息（需要开放平台开"接收所有消息"开关，intents 已包含）
    this.client.on(EV.GROUP_MESSAGE_CREATE, (d) => this.translate(d, 'group', false, EV.GROUP_MESSAGE_CREATE));
    // 私聊：QQ 官方 v2 的事件名是 C2C_MESSAGE_CREATE（旧名 DIRECT_MESSAGE_CREATE 一并兼容）
    this.client.on(EV.C2C_MESSAGE_CREATE, (d) => this.translate(d, 'dm', true, EV.C2C_MESSAGE_CREATE));
    this.client.on(EV.DIRECT_MESSAGE_CREATE, (d) => this.translate(d, 'dm', true, EV.DIRECT_MESSAGE_CREATE));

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
   * 拉取群成员列表（控制台「从 QQ 同步昵称」按钮用）。
   * 需要开放平台「获取群成员信息」权限，未开通会抛出带状态码的错误。
   */
  async fetchGroupMembers(groupOpenid: string): Promise<Array<{ id: string; name: string }>> {
    if (!this.client) throw new Error('QQ 网关未连接，无法拉取成员列表（检查 AppID/AppSecret 配置）');
    return this.client.getGroupMembers(groupOpenid);
  }

  /** 拉群基本信息（群名/简介/分类/标签/人数） */
  async fetchGroupInfo(groupOpenid: string) {
    if (!this.client) throw new Error('QQ 网关未连接');
    return this.client.getGroupInfo(groupOpenid);
  }

  /** 拉机器人在群内的状态（全量消息开关/角色/主动推送授权） */
  async fetchBotState(groupOpenid: string) {
    if (!this.client) throw new Error('QQ 网关未连接');
    return this.client.getBotGroupState(groupOpenid);
  }

  /**
   * 发群聊 Markdown 消息（文字 + 图片可以合并在同一条里）。
   * QQ 官方 markdown 支持 ![alt](公网url)，平台会下载转存；频道不适用时自动按群发。
   * 失败返回 false，由调用方退回「先发文字、再逐张发图」的老链路。
   */
  async sendMarkdown(
    target: string,
    markdown: string,
    replyMessageId?: string,
    msgSeq?: number,
  ): Promise<boolean> {
    if (!this.client) return false;
    try {
      try {
        await this.client.sendChannelMarkdown(target, markdown, replyMessageId);
        logger.info(`[QQ] ✅ 图文发送成功（频道）target=${target.slice(0, 8)}…`);
      } catch {
        await this.client.sendGroupMarkdown(target, markdown, replyMessageId, msgSeq);
        logger.info(`[QQ] ✅ 图文发送成功（群）target=${target.slice(0, 8)}…`);
      }
      return true;
    } catch (e: any) {
      logger.warn(`[QQ] 图文消息发送失败（将退回分开发送）: ${String(e?.message ?? e).slice(0, 160)}`);
      return false;
    }
  }

  /**
   * 发送图片（二进制直传，≤5MB）。
   * 表情包等有本地备份的图片走这里：不依赖公网 URL，也不会因 QQ 图链过期而发不出去。
   * 实测 multipart 会被网关拒绝（40093007），官方可用的是 JSON 里的 file_data（base64）。
   */
  async sendMediaBuffer(
    target: string,
    data: Buffer,
    fileName: string,
    dm = false,
    replyMessageId?: string,
    msgSeq?: number,
    fileType = 1,
  ): Promise<boolean> {
    if (!this.client) return false;
    try {
      const fileInfo = dm
        ? await this.client.uploadPrivateMediaData(target, data, fileName, fileType)
        : await this.client.uploadGroupMediaData(target, data, fileName, fileType);
      if (dm) await this.client.sendPrivateMedia(target, fileInfo, replyMessageId, msgSeq);
      else await this.client.sendGroupMedia(target, fileInfo, replyMessageId, msgSeq);
      logger.info(`[QQ] ✅ 富媒体发送成功（二进制 ${Math.round(data.length / 1024)}KB）target=${target.slice(0, 8)}…`);
      return true;
    } catch (e: any) {
      logger.warn(`[QQ] 富媒体发送失败（二进制）: ${String(e?.message ?? e).slice(0, 200)}`);
      return false;
    }
  }

  /** 发送图片等富媒体（先按 URL 上传，再以 msg_type=7 回复） */
  async sendMedia(
    groupOpenid: string,
    url: string,
    replyMessageId?: string,
    msgSeq?: number,
    fileType = 1,
  ): Promise<boolean> {
    if (!this.client) return false;
    try {
      const fileInfo = await this.client.uploadGroupMedia(groupOpenid, url, fileType);
      await this.client.sendGroupMedia(groupOpenid, fileInfo, replyMessageId, msgSeq);
      logger.info(`[QQ] ✅ 富媒体发送成功 target=${groupOpenid.slice(0, 8)}…`);
      return true;
    } catch (e: any) {
      logger.warn(`[QQ] 富媒体发送失败: ${String(e?.message ?? e).slice(0, 200)}`);
      return false;
    }
  }

  /** 发送语音（二进制直传，file_type=3；私聊走 /v2/users） */
  async sendVoice(
    target: string,
    data: Buffer,
    fileName: string,
    dm = false,
    replyMessageId?: string,
    msgSeq?: number,
  ): Promise<boolean> {
    if (!this.client) return false;
    try {
      logger.info(`[tts] 开始上传语音${dm ? '（私聊）' : '（群）'} ${Math.round(data.length / 1024)}KB`);
      const fileInfo = dm
        ? await this.client.uploadPrivateMediaData(target, data, fileName, 3)
        : await this.client.uploadGroupMediaData(target, data, fileName, 3);
      if (dm) await this.client.sendPrivateMedia(target, fileInfo, replyMessageId, msgSeq);
      else await this.client.sendGroupMedia(target, fileInfo, replyMessageId, msgSeq);
      logger.info(`[QQ] ✅ 语音发送成功${dm ? '（私聊）' : ''} target=${target.slice(0, 8)}…`);
      return true;
    } catch (e: any) {
      logger.warn(`[QQ] 语音发送失败: ${String(e?.message ?? e).slice(0, 200)}`);
      return false;
    }
  }

  /** 发私聊文本（C2C） */
  async sendPrivate(openid: string, content: string, replyMessageId?: string, msgSeq?: number): Promise<boolean> {
    if (!this.client) return false;
    try {
      await this.client.sendPrivateMessage(openid, content, replyMessageId, msgSeq);
      logger.info(`[QQ] ✅ 发送成功（私聊）target=${openid.slice(0, 8)}…`);
      return true;
    } catch (e: any) {
      logger.warn(`[QQ] 私聊发送失败: ${String(e?.message ?? e).slice(0, 200)}`);
      return false;
    }
  }

  /** 发私聊富媒体（C2C） */
  async sendPrivateMedia(openid: string, url: string, replyMessageId?: string, msgSeq?: number, fileType = 1): Promise<boolean> {
    if (!this.client) return false;
    try {
      const fileInfo = await this.client.uploadPrivateMedia(openid, url, fileType);
      await this.client.sendPrivateMedia(openid, fileInfo, replyMessageId, msgSeq);
      logger.info(`[QQ] ✅ 富媒体发送成功（私聊）target=${openid.slice(0, 8)}…`);
      return true;
    } catch (e: any) {
      logger.warn(`[QQ] 私聊富媒体发送失败: ${String(e?.message ?? e).slice(0, 200)}`);
      return false;
    }
  }

  /**
   * 主动发消息
   * @param target 子频道 ID（频道消息）/ group_openid（QQ 群消息）
   * @param opts  可选：带 @ 指定用户时传 { atUserId: '...' }
   * @returns 是否发送成功
   */
  async send(
    target: string,
    content: string,
    replyMessageId?: string,
    msgSeq?: number,
    opts?: SendOptions,
  ): Promise<boolean> {
    if (!this.client) {
      logger.warn('尚未连接 QQ 网关，无法发送消息');
      return false;
    }
    const hasAt = !!opts?.atUserId;
    // @ 时转成 markdown：<qqbot-at-user id="..." /> 放在正文前面
    const markdownContent = hasAt
      ? `<qqbot-at-user id="${opts!.atUserId}" /> ${content}`
      : content;
    try {
      if (hasAt) {
        // 带 @ → 只能用 markdown，先按频道发 → 失败按群发
        try {
          await this.client.sendChannelMarkdown(target, markdownContent, replyMessageId);
          logger.info(`[QQ] ✅ 发送成功（频道+@）target=${target.slice(0, 8)}…`);
        } catch {
          await this.client.sendGroupMarkdown(target, markdownContent, replyMessageId, msgSeq);
          logger.info(`[QQ] ✅ 发送成功（群+@）target=${target.slice(0, 8)}…`);
        }
      } else {
        // 纯文本：保持原有"频道→群"降级链
        try {
          await this.client.sendChannelMessage(target, content, replyMessageId);
          logger.info(`[QQ] ✅ 发送成功（频道）target=${target.slice(0, 8)}…`);
        } catch {
          try {
            await this.client.sendGroupMessage(target, content, replyMessageId, msgSeq);
            logger.info(`[QQ] ✅ 发送成功（群）target=${target.slice(0, 8)}…`);
          } catch (e: any) {
            // 40054005 = 同一个 msg_id 的这个 msg_seq 已经回复过。
            // 说明这条消息此前已经成功发出去了（重复事件 / 重试 导致的二次处理），
            // 此时换序号重发只会在群里再贴一条一模一样的话——直接当作已发送，不再重发。
            if (replyMessageId && String(e?.message ?? '').includes('40054005')) {
              logger.warn('[QQ] msg_seq 冲突（该消息已回复过），跳过重发以避免重复');
              return true;
            }
            // 40034024 = msg_id 无效或越权（消息过期、跨会话等）。
            // 兜底：去掉 msg_id 重试一次，作为主动消息发送（有权限的群仍能送达）
            if (replyMessageId && String(e?.message ?? '').includes('40034024')) {
              logger.warn('[QQ] msg_id 无效/过期（40034024），尝试去掉 msg_id 主动发送');
              await this.client.sendGroupMessage(target, content, undefined, msgSeq);
              logger.info(`[QQ] ✅ 发送成功（群·无msg_id 兜底）target=${target.slice(0, 8)}…`);
              return true;
            }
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
      if (hasAt && (msg.includes('markdown') || msg.includes('msg_type'))) {
        logger.warn('[QQ] 群聊 @ 用户失败：该群可能不支持 markdown 消息或机器人无权限。');
      }
      return false;
    }
  }

  // ---------- 内部 ----------

  private translate(raw: any, kind: 'channel' | 'group' | 'dm', atBot: boolean, evtName: string) {
    try {
      // GROUP_MESSAGE_CREATE 是群里所有消息，排除机器人自己发的
      if (raw.author?.bot) return;

      // QQ 群事件只给 member_openid，没有昵称；退化成"群友+id 尾号"保证能区分不同人
      const author = raw.author ?? {};
      const userId = author.id ?? author.member_openid ?? raw.user_openid ?? raw.group_member_openid ?? '';
      const rawName = author.username ?? author.nickname ?? author.member_nick ?? '';
      const username = rawName || (userId ? `群友${userId.slice(-4)}` : '群友');
      const content = this.cleanContent(raw.content ?? '', raw);
      const msgId = String(raw?.id ?? raw?.message_id ?? '');

      // ★ 核心：判断这条 @ 到底是不是给自己的
      // 官方语义（bot.q.qq.com）：
      //   GROUP_AT_MESSAGE_CREATE —— 只在「本机器人被 @」时投递，mentions 不含自身
      //   GROUP_MESSAGE_CREATE    —— 全量消息，mentions 含所有被 @ 成员，
      //                              每条带 is_you（是否是 @ 的当前 bot）
      // 所以优先看 is_you，其次看事件类型，最后用学到的自身 openid 兜底。
      const selfAppId = this.config.qq.appId ?? '';
      const groupKey = String(raw.group_openid ?? raw.guild_id ?? raw.channel_id ?? '');
      const { atBot: finalAtBot, mentionedBotIds, mentionsOtherBot } =
        this.resolveMentionTarget(raw, atBot, evtName, groupKey);

      // inbound 消息去重：QQ 协议可能对同一条消息投递多个事件
      // （GROUP_AT_MESSAGE_CREATE + GROUP_MESSAGE_CREATE，或网关重连后的重复投递）。
      //
      // ⚠️ 不能用 raw.id 当去重键——QQ 群消息的 raw.id 会在不同消息之间复用
      // （实测两条完全不同的消息拿到了同一个 id），用它去重会误杀正常消息。
      // 这里改用「发送者 + 正文」做键：同一条消息无论投递几次，这两项都一致。
      // 调试用：把 mentions 的关键字段打出来，便于定位「@ 到底判给了谁」
      const mentionBrief = (Array.isArray(raw?.mentions) ? raw.mentions : [])
        .map((m: any) => `${String(m?.member_openid ?? m?.id ?? '').slice(0, 6)}${m?.bot ? ':bot' : ''}${m?.is_you ? ':me' : ''}`)
        .join(',');
      logger.debug(`[QQ→engine] translate id=${msgId.slice(0, 12)} from=${userId.slice(-6)} atBot=${finalAtBot} mentionsOther=${mentionsOtherBot} self=${selfAppId.slice(-6)} evt=${evtName} mentions=[${mentionBrief}]`);
      const dedupKey = userId && content ? `${userId}:${contentKey(content)}` : msgId;
      if (dedupKey) {
        const prev = this.seenMsg.get(dedupKey);
        if (prev) {
          const prevAtBot = prev.atBot;
          // 已见过：只有「之前没 @ 现在 @」这个场景才升级重处理，其余跳过
          if (prevAtBot && !finalAtBot) {
            logger.info(`[QQ] 🚫 同一条消息重复投递（已由 @事件 处理过），跳过`);
            return;
          }
          if (!prevAtBot && !finalAtBot) {
            logger.info(`[QQ] 🚫 同一条消息重复投递，跳过`);
            return;
          }
          // 剩下的是 prevAtBot=false && finalAtBot=true → 升级处理（fall through）
          logger.info(`[QQ] 🔄 同一条消息升级为 @事件 重处理`);
        }
        // 学习自身 openid：优先用官方 is_you 字段；
        // 老网关没有该字段时，退回到「@事件 + 唯一 bot mention」推断
        this.learnSelfFromMentions(groupKey, raw);
        if (atBot && prev?.botIds) this.learnSelfOpenId(groupKey, prev.botIds);
        // 清理过期旧记录
        const now = Date.now();
        for (const [k, v] of this.seenMsg) {
          if (now - v.t > QQAdapter.INBOUND_DEDUP_MS) this.seenMsg.delete(k);
        }
        // 同时存 timestamp（过期清理用）、atBot 标志（升级判断用）、botIds（自身 openid 学习用）
        const botIds = this.extractBotMentionIds(raw);
        this.seenMsg.set(dedupKey, { t: now, atBot: finalAtBot, botIds });
      }

      const isDm = kind === 'dm';
      const msg: ChatMessage = {
        id: msgId,
        guildId: raw.guild_id ?? '',
        // 私聊没有 channel_id，用对方 openid 当目标/会话键，发送时也用它
        channelId: isDm ? userId : (raw.channel_id ?? ''),
        groupOpenid: raw.group_openid ?? '',
        userId,
        username,
        content,
        images: this.extractImages(raw),
        timestamp: raw.timestamp ? new Date(raw.timestamp).getTime() : Date.now(),
        atBot: finalAtBot,
        mentionsOtherBot,
        mentionedBotIds,
        mentions: this.collectMentions(raw),
        raw,
      };
      logger.info(
        `[QQ] ${kind === 'dm' ? '私聊' : kind === 'group' ? (finalAtBot ? '群@' : mentionsOtherBot ? '群@(别bot)' : '群消息') : '频道@'} ` +
        `来自 ${msg.username}: ${msg.content.slice(0, 80)}` +
        (msg.images?.length ? ` [+${msg.images.length} 张图]` : ''),
      );
      this.listeners.onMessage(msg);
    } catch (err) {
      logger.error('[QQ] 解析消息失败', err);
    }
  }

  // ========================================================
  // 自我认知：判断"这条 @ 是不是给我的"
  //
  // 官方语义（bot.q.qq.com）：
  //   1) GROUP_AT_MESSAGE_CREATE 只在「本机器人被 @」时投递，
  //      且 mentions 明确标注「不含 @机器人自身」——事件本身就是 @ 我的证明。
  //   2) GROUP_MESSAGE_CREATE（全量消息）的 mentions 才会列出所有被 @ 成员，
  //      但里面是 member_openid（32 位十六进制），跟 appId（纯数字）根本不是一个东西。
  //
  // 历史 bug：拿 mentions[].id 跟 appId 直接比对，永远不相等，
  // 于是「@ 自己」被误判成「@ 别的机器人」，机器人直接跳过不回复。
  // ========================================================

  /** 从事件 mentions 里取出所有 bot 的 member_openid */
  private extractBotMentionIds(raw: any): string[] {
    const mentions = Array.isArray(raw?.mentions) ? raw.mentions : [];
    return mentions
      .filter((m: any) => m?.bot === true)
      .map((m: any) => String(m?.member_openid ?? m?.id ?? ''))
      .filter((id: string) => id.length > 0);
  }

  /**
   * 学习「自己的 member_openid」。
   *
   * 官方 mentions[] 里带 is_you 字段（是否是 @ 的当前 bot），
   * 命中时把它的 member_openid 记下来，后续事件即使没有 is_you 也能判断。
   */
  private learnSelfFromMentions(groupKey: string, raw: any): void {
    if (!groupKey) return;
    const mentions = Array.isArray(raw?.mentions) ? raw.mentions : [];
    for (const m of mentions) {
      if (m?.is_you !== true) continue;
      const id = String(m?.member_openid ?? m?.id ?? '');
      if (id) this.learnSelfOpenId(groupKey, [id]);
    }
  }

  /**
   * 学习「自己的 member_openid」。
   *
   * 逻辑：@事件 说明"这条消息 @ 的是我"；同一条消息的全量事件里，
   * 如果只有唯一一个 bot mention，那这个 mention 只能是我自己。
   * 拿到之后，后续全量事件就能直接判断 atBot，不再依赖 @事件 是否投递。
   */
  private learnSelfOpenId(groupKey: string, prevBotIds: string[]): void {
    if (!groupKey || prevBotIds.length !== 1) return;
    const set = this.selfOpenIds.get(groupKey) ?? new Set<string>();
    if (set.has(prevBotIds[0])) return;
    set.add(prevBotIds[0]);
    this.selfOpenIds.set(groupKey, set);
    logger.info(`[QQ] 已识别自身 openid（群 ${groupKey.slice(-8)}）: ${prevBotIds[0].slice(0, 8)}…`);
  }

  /**
   * 解析一条消息到底在 @ 谁。
   *
   * @param raw        QQ 原始事件数据（d 对象）
   * @param gatewayAt  事件类型自带的 @ 语义（@事件 → true，全量消息 → false）
   * @param evtName    事件名
   * @param groupKey   会话 key，用于查该群学到的自身 openid
   */
  private resolveMentionTarget(
    raw: any,
    gatewayAt: boolean,
    evtName: string,
    groupKey: string,
  ): { atBot: boolean; mentionedBotIds: string[]; mentionsOtherBot: boolean } {
    // 私聊（C2C_MESSAGE_CREATE / DIRECT_MESSAGE_CREATE）：肯定是在找我
    if (evtName === 'C2C_MESSAGE_CREATE' || evtName === 'DIRECT_MESSAGE_CREATE') {
      return { atBot: true, mentionedBotIds: [], mentionsOtherBot: false };
    }

    const mentions = Array.isArray(raw?.mentions) ? raw.mentions : [];
    const botIds = this.extractBotMentionIds(raw);

    // ★ 官方字段 is_you：「是否是 @ 的当前 bot」，这是唯一权威判断依据
    const selfMentioned = mentions.some((m: any) => m?.is_you === true);
    // 有没有 @ 别的机器人（bot=true 且不是自己）
    const otherBotMentioned = mentions.some((m: any) => m?.bot === true && m?.is_you !== true);

    if (selfMentioned) {
      return { atBot: true, mentionedBotIds: botIds, mentionsOtherBot: false };
    }

    // @事件（群@机器人 / 频道@机器人）：官方保证这条就是发给我的
    if (gatewayAt) {
      return { atBot: true, mentionedBotIds: botIds, mentionsOtherBot: false };
    }

    // 全量消息：优先用学到的自身 openid 兜底（老网关没有 is_you 字段时）
    const selfIds = this.selfOpenIds.get(groupKey);
    if (selfIds?.size) {
      const selfById = botIds.some((id) => selfIds.has(id));
      const otherById = botIds.some((id) => !selfIds.has(id));
      return {
        atBot: selfById,
        mentionedBotIds: botIds,
        mentionsOtherBot: otherById && !selfById,
      };
    }

    // 有 is_you 字段但没有命中自己、确实 @ 了别的 bot → 明确不是给我的
    if (mentions.length && otherBotMentioned) {
      return { atBot: false, mentionedBotIds: botIds, mentionsOtherBot: true };
    }

    // 完全无法判断：不臆断成「@的是别的机器人」，交给后续 LLM 判断
    return { atBot: false, mentionedBotIds: botIds, mentionsOtherBot: false };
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

  /** 从事件 mentions[] 里挑出真实用户（过滤机器人自己/其他机器人），用于自动收集别名 */
  private collectMentions(raw: any): Array<{ id: string; name: string }> {
    const out: Array<{ id: string; name: string }> = [];
    for (const m of raw.mentions ?? []) {
      if (m?.bot) continue;
      const id = m?.id ?? m?.member_openid;
      const name = m?.username ?? m?.nick ?? m?.member_nick;
      if (id && name) out.push({ id: String(id), name: String(name) });
    }
    return out;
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
