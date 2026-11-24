import type { BotConfig, BotContext, BotReply, ChatAdapter, ChatMessage, LLMProvider, TranscriptLine } from './types.js';
import { sessionKeyOf } from './types.js';
import { getActiveProvider } from './config.js';
import { chat, chatWithTools } from './llm-provider.js';
import { logger } from './logger.js';
import { compilePersona } from './persona-compiler.js';
import { normalizePersona } from './persona.js';
import { GroupStore } from './group-store.js';
import { Mem0Client } from './mem0-client.js';
import type { MoodStore } from './mood.js';
import { describeImages, imageToDataUrl } from './vision.js';
import type { InnerLife } from './inner-life.js';
import type { KnowledgeBase } from './knowledge.js';

/**
 * 本地 LLM 适配器：直接把消息发给当前激活的 Provider（多协议自适应）
 */
export class LocalLLMAdapter implements ChatAdapter {
  readonly name = 'local-llm';
  private history = new Map<string, { role: 'user' | 'assistant'; content: string }[]>();
  private maxTurns = 8;

  constructor(
    private config: BotConfig,
    private groupStore?: GroupStore,
    private mem0?: Mem0Client,
    private mood?: MoodStore,
    private inner?: InnerLife,
    private knowledge?: KnowledgeBase,
  ) {}

  private getActiveLLM(): { provider: LLMProvider; modelId: string } | null {
    const provider = getActiveProvider(this.config);
    if (!provider) return null;
    const modelId = this.config.activeLLM.modelId || provider.models[0]?.id;
    if (!modelId) return null;
    return { provider, modelId };
  }

  /** native 模式：把消息里的图片下载成 data URL，随本次请求一起发给主模型 */
  private async buildNativeImageParts(msg: ChatMessage): Promise<any[]> {
    const v = this.config.vision;
    if (!v?.enabled || v.mode !== 'native' || !msg.images?.length) return [];
    if (this.getActiveLLM()?.provider.protocol !== 'openai-chat') {
      logger.warn('[adapter:local] 当前协议不支持图片直传，请把识图模式改成「转述」');
      return [];
    }
    const parts: any[] = [];
    for (const img of msg.images.slice(0, Math.max(1, v.maxImages))) {
      try {
        const url = await imageToDataUrl(img.url);
        parts.push({ type: 'image_url', image_url: { url } });
      } catch (e: any) {
        logger.warn('[adapter:local] 图片下载失败，跳过这张', e?.message ?? e);
      }
    }
    return parts;
  }

  async handle(msg: ChatMessage, ctx: BotContext, recent: TranscriptLine[] = []): Promise<BotReply | null> {
    // engine 已经做了 shouldReply 判定，adapter 直接处理即可
    // 不再用 atBot 过滤了
    const llm = this.getActiveLLM();
    if (!llm || !llm.provider.apiKey) {
      logger.warn('[adapter:local] 未配置 LLM provider / model / apiKey');
      return null;
    }

    // 会话 key：QQ 群用 group_openid，频道用 guild/channel
    const key = sessionKeyOf(msg);
    const isGroupChat = !!(msg.groupOpenid || msg.guildId);

    // 群配置（暂停 / 印象 / 黑话 / 昵称 / 人格覆盖）
    const profile = key ? this.groupStore?.get(key) : undefined;
    if (profile?.paused) {
      logger.info(`[adapter:local] 群 ${profile.name} 已暂停`);
      return null;
    }
    if (key) this.groupStore?.touch(key);

    // 群里如果有昵称映射，优先用映射后的名字，模型更容易对上人
    const speaker = (profile?.nicknames?.[msg.userId] || msg.username || '群友').trim();
    // 称呼优先级高于昵称（比如人格卡里的「老爸」）；昵称只在认人时用
    const address = profile?.addresses?.[msg.userId]?.trim() || '';
    const displayName = address || speaker;

    // 会话（群聊里给每条消息带上说话人，否则模型分不清是谁说的）
    const userContent = isGroupChat ? `${speaker}：${msg.content}` : msg.content;
    const session = this.history.get(key) ?? [];

    // ===== 1. 人格 =====
    const persona = profile?.personaOverride ?? normalizePersona(this.config.persona as any);
    let systemPrompt = compilePersona(persona);

    // ===== 2. 群配置 =====
    const groupBlock = key ? this.groupStore?.compilePromptSection(key) ?? '' : '';
    if (groupBlock) systemPrompt = `${systemPrompt}\n\n${groupBlock}`;

    // ===== 3. Mem0 召回 =====
    let mem0Block = '';
    if (this.mem0?.enabled) {
      try {
        const recallScope: { userId?: string; agentId?: string } = isGroupChat
          ? { agentId: key }
          : { userId: msg.userId };
        const memories = await this.mem0.search(msg.content, recallScope);
        mem0Block = Mem0Client.compileContextBlock(memories);
        if (memories.length) logger.debug(`[adapter:local] 召回 ${memories.length} 条记忆`);
      } catch (e) {
        logger.warn('[adapter:local] Mem0 召回失败（不影响主流程）', e);
      }
    }
    if (mem0Block) systemPrompt = `${systemPrompt}\n\n${mem0Block}`;

    // ===== 3.5 知识库召回（按群话题 + 消息里的实体别名命中） =====
    if (this.knowledge?.enabled) {
      try {
        const groupTopics = key ? this.groupStore?.get(key)?.topics ?? [] : [];
        const kbBlock = await this.knowledge.compileContext(msg.content, groupTopics);
        if (kbBlock) systemPrompt = `${systemPrompt}\n\n${kbBlock}`;
      } catch (e) {
        logger.warn('[adapter:local] 知识库召回失败（不影响主流程）', e);
      }
    }

    // ===== 4. 当前情绪状态 =====
    const moodBlock = this.mood?.compilePrompt(key, displayName, msg.userId) ?? '';
    if (moodBlock) systemPrompt = `${systemPrompt}\n\n${moodBlock}`;

    // ===== 4.1 核心记忆 + 相关日记 + 已批准的性格调整 =====
    const innerBlock = this.inner?.recall(msg.content, key) ?? '';
    if (innerBlock) systemPrompt = `${systemPrompt}\n\n${innerBlock}`;

    // ===== 4.5 群聊里区分不同的人 + 最近的聊天上下文 =====
    if (isGroupChat) {
      systemPrompt += `\n\n# 群聊记录格式
下面聊天记录是多人对话：用户消息开头的「名字：」表示这句话是谁说的，没有名字的是你自己说的。
不同名字代表不同的人，不要把甲说的话记成乙说的；提到某人时直接叫他的名字，不要笼统地说"你们"。
消息里的「@名字」表示这句话在点名那个人，不是叫你，除非那个名字就是你的称呼。`;
      if (address) {
        systemPrompt += `\n\n# 现在说话的人
正在跟你说话的人（记录里显示为「${speaker}」）应当称呼为「${address}」，按这个称呼叫他，不要用昵称。`;
      }
      if (recent.length) {
        const lines = recent
          .slice(-10)
          .map((l) => `[${profile?.nicknames?.[l.userId] || l.username}] ${l.content.slice(0, 120)}`)
          .join('\n');
        systemPrompt += `\n\n# 最近群里在聊（用来理解上下文，不要复述、不要总结）
${lines}`;
      }
    }

    // ===== 4.6 工具（DSH 插件 + 内置定时提醒等） =====
    const dshTools = ctx.dshTools?.toolInfos ?? [];
    const builtinTools = ctx.builtinTools?.toolInfos ?? [];
    const tools = [...dshTools, ...builtinTools];
    if (tools.length) {
      systemPrompt += `\n\n# 可用工具
你可以调用这些工具来补充信息或完成操作：${tools.map((t) => t.name).join('、')}。
只在确实需要时调用，不要为了用工具而用；工具返回什么就基于什么回答，不要编造结果。`;
    }

    // ===== 5. 调 LLM =====
    try {
      logger.info(`[adapter:local] → ${msg.username} @ ${llm.provider.id} / ${llm.modelId}${tools.length ? ` (tools=${tools.length})` : ''}`);

      // 图片直传（native）：原图跟着这一次请求一起发给主模型，比"先转述再读文字"准得多
      const nativeParts = await this.buildNativeImageParts(msg);
      const userMessage: any = nativeParts.length
        ? { role: 'user', content: [{ type: 'text', text: userContent || '（发了张图片）' }, ...nativeParts] }
        : { role: 'user', content: userContent };

      const callLLM = (msgs: any[]) =>
        tools.length
          ? chatWithTools(
            llm.provider,
            { model: llm.modelId, messages: msgs, max_tokens: 400, temperature: 0.95 },
            tools,
            (name, args) => {
              if (ctx.builtinTools?.has(name)) return ctx.builtinTools.call(name, args);
              if (ctx.dshTools) return ctx.dshTools.call(name, args);
              throw new Error(`未知工具：${name}`);
            },
          )
          : chat(llm.provider, { model: llm.modelId, messages: msgs, max_tokens: 120, temperature: 0.95 });

      let raw: string;
      try {
        raw = await callLLM([
          { role: 'system', content: systemPrompt },
          ...session,
          userMessage,
        ]);
      } catch (e: any) {
        if (!nativeParts.length) throw e;
        // 主模型不支持多模态时退回「图片转述」，保证还能回话
        logger.warn(`[adapter:local] 图片直传失败（${String(e?.message ?? e).slice(0, 80)}），退回图片转述`);
        const descs = await describeImages(this.config, msg.images);
        const text = `${userContent} ${descs.map((d, i) => `[图片${descs.length > 1 ? i + 1 : ''}：${d}]`).join(' ')}`.trim();
        raw = await callLLM([
          { role: 'system', content: systemPrompt },
          ...session,
          { role: 'user', content: text },
        ]);
      }
      const answer = sanitizeReply(raw);

      if (!answer) return null;
      session.push({
        role: 'user',
        content: nativeParts.length ? `${userContent} [图片×${nativeParts.length}]`.trim() : userContent,
      });
      session.push({ role: 'assistant', content: answer });
      while (session.length > this.maxTurns * 2) session.shift();
      this.history.set(key, session);

      logger.info(`[adapter:local] ← ${msg.username}: ${answer.slice(0, 60)}${answer.length > 60 ? '…' : ''}`);

      // ===== 5. 异步存 Mem0 =====
      if (this.mem0?.enabled && this.config.mem0.autoStore) {
        const bot = answer;
        void this.mem0.storeMessages(
          [
            { role: 'user', content: userContent },
            { role: 'assistant', content: bot },
          ],
          { userId: msg.userId, agentId: isGroupChat ? key : undefined },
        );
      }

      // 群消息返回 groupOpenid，频道消息返回 channelId
      const target = msg.groupOpenid || msg.channelId;
      return { channelId: target, content: answer, replyMessageId: msg.id };
    } catch (err: any) {
      logger.error(`[adapter:local] 调用 LLM 失败 (provider=${llm.provider.id})`, err?.message ?? err);
      return null;
    }
  }
}

/** 去掉模型残留的 Markdown 结构和自曝 AI 身份的话，并硬性压短，避免一长串 */
export function sanitizeReply(text: string): string {
  let t = text
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/^\s*\d+[.、]\s+/gm, '')
    .replace(/`{1,3}/g, '')
    .replace(/^(作为(一个)?(AI|人工智能|语言模型|大模型)[^。！？~…\n]*[。！？~…]?\s*)+/gm, '')
    .replace(/\n{2,}/g, '\n')
    .trim();

  // 最多两句；超过 80 字按标点截断
  const sentences = t.match(/.*?[。！？!?~…]+|.+$/gs) ?? [t];
  if (sentences.length > 2) t = sentences.slice(0, 2).join('').trim();
  if (t.length > 80) {
    const cut = t.slice(0, 80);
    const idx = Math.max(...['。', '！', '？', '~', '…', '!', '?'].map((c) => cut.lastIndexOf(c)));
    t = (idx >= 20 ? cut.slice(0, idx + 1) : cut).trim();
  }
  return t;
}

// ============ DSH 转发适配器 ============
export class DSHAdapter implements ChatAdapter {
  readonly name = 'dsh-forward';

  constructor(
    private config: BotConfig,
    private groupStore?: GroupStore,
  ) {}

  async handle(msg: ChatMessage, ctx: BotContext, _recent?: TranscriptLine[]): Promise<BotReply | null> {
    if (!msg.atBot) return null;
    if (!ctx.config.dsh.endpoint) {
      logger.warn('[adapter:dsh] dsh.endpoint 未配置');
      return null;
    }

    const key = sessionKeyOf(msg);
    const profile = key ? this.groupStore?.get(key) : undefined;
    if (profile?.paused) {
      logger.info(`[adapter:dsh] 群 ${profile.name} 已暂停`);
      return null;
    }
    if (key) this.groupStore?.touch(key);

    try {
      const body: any = {
        event: 'qq.message',
        ts: Date.now(),
        signature: ctx.config.dsh.secret,
        data: {
          id: msg.id, guildId: msg.guildId, channelId: msg.channelId,
          userId: msg.userId, username: msg.username, content: msg.content,
        },
      };
      if (profile) {
        body.data.groupProfile = {
          name: profile.name, impression: profile.impression,
          jargon: profile.jargon, nicknames: profile.nicknames,
        };
      }

      const resp = await fetch(ctx.config.dsh.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(ctx.config.dsh.secret ? { 'x-dsh-signature': ctx.config.dsh.secret } : {}) },
        body: JSON.stringify(body),
      });

      if (!resp.ok) {
        logger.warn(`[adapter:dsh] webhook 返回 ${resp.status}`);
        return null;
      }
      const data: any = await resp.json();
      if (data && typeof data.content === 'string') {
        logger.info(`[adapter:dsh] 已收到 DSH 回复`);
        return { channelId: msg.channelId, content: data.content, replyMessageId: msg.id };
      }
      return null;
    } catch (err) {
      logger.error('[adapter:dsh] 转发失败', err);
      return null;
    }
  }
}
