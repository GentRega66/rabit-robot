import type { BotConfig, BotContext, BotReply, ChatAdapter, ChatMessage, LLMProvider } from './types.js';
import { getActiveProvider } from './config.js';
import { chat } from './llm-provider.js';
import { logger } from './logger.js';
import { compilePersona } from './persona-compiler.js';
import { normalizePersona } from './persona.js';
import { GroupStore } from './group-store.js';
import { Mem0Client } from './mem0-client.js';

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
  ) {}

  private getActiveLLM(): { provider: LLMProvider; modelId: string } | null {
    const provider = getActiveProvider(this.config);
    if (!provider) return null;
    const modelId = this.config.activeLLM.modelId || provider.models[0]?.id;
    if (!modelId) return null;
    return { provider, modelId };
  }

  async handle(msg: ChatMessage, ctx: BotContext): Promise<BotReply | null> {
    // engine 已经做了 shouldReply 判定，adapter 直接处理即可
    // 不再用 atBot 过滤了
    const llm = this.getActiveLLM();
    if (!llm || !llm.provider.apiKey) {
      logger.warn('[adapter:local] 未配置 LLM provider / model / apiKey');
      return null;
    }

    // 群暂停保护
    const profile = msg.guildId ? this.groupStore?.get(msg.guildId) : undefined;
    if (profile?.paused) {
      logger.info(`[adapter:local] 群 ${profile.name} 已暂停`);
      return null;
    }
    if (msg.guildId) this.groupStore?.touch(msg.guildId);

    // 会话
    const key = msg.guildId || msg.channelId;
    const session = this.history.get(key) ?? [];
    session.push({ role: 'user', content: msg.content });

    // ===== 1. 人格 =====
    const persona = profile?.personaOverride ?? normalizePersona(this.config.persona as any);
    let systemPrompt = compilePersona(persona);

    // ===== 2. 群配置 =====
    const groupBlock = msg.guildId ? this.groupStore?.compilePromptSection(msg.guildId) ?? '' : '';
    if (groupBlock) systemPrompt = `${systemPrompt}\n\n${groupBlock}`;

    // ===== 3. Mem0 召回 =====
    let mem0Block = '';
    if (this.mem0?.enabled) {
      try {
        const recallScope: { userId?: string; agentId?: string } = msg.guildId
          ? { agentId: msg.guildId }
          : { userId: msg.userId };
        const memories = await this.mem0.search(msg.content, recallScope);
        mem0Block = Mem0Client.compileContextBlock(memories);
        if (memories.length) logger.debug(`[adapter:local] 召回 ${memories.length} 条记忆`);
      } catch (e) {
        logger.warn('[adapter:local] Mem0 召回失败（不影响主流程）', e);
      }
    }
    if (mem0Block) systemPrompt = `${systemPrompt}\n\n${mem0Block}`;

    // ===== 4. 调 LLM =====
    try {
      logger.info(`[adapter:local] → ${msg.username} @ ${llm.provider.id} / ${llm.modelId}`);
      const answer = await chat(llm.provider, {
        model: llm.modelId,
        messages: [
          { role: 'system', content: systemPrompt },
          ...session,
        ],
        max_tokens: 512,
        temperature: 0.8,
      });

      if (!answer) return null;
      session.push({ role: 'assistant', content: answer });
      while (session.length > this.maxTurns * 2) session.shift();
      this.history.set(key, session);

      logger.info(`[adapter:local] ← ${msg.username}: ${answer.slice(0, 60)}${answer.length > 60 ? '…' : ''}`);

      // ===== 5. 异步存 Mem0 =====
      if (this.mem0?.enabled && this.config.mem0.autoStore) {
        const bot = answer;
        void this.mem0.storeMessages(
          [
            { role: 'user', content: msg.content },
            { role: 'assistant', content: bot },
          ],
          { userId: msg.userId, agentId: msg.guildId || undefined },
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

// ============ DSH 转发适配器 ============
export class DSHAdapter implements ChatAdapter {
  readonly name = 'dsh-forward';

  constructor(
    private config: BotConfig,
    private groupStore?: GroupStore,
  ) {}

  async handle(msg: ChatMessage, ctx: BotContext): Promise<BotReply | null> {
    if (!msg.atBot) return null;
    if (!ctx.config.dsh.endpoint) {
      logger.warn('[adapter:dsh] dsh.endpoint 未配置');
      return null;
    }

    const profile = msg.guildId ? this.groupStore?.get(msg.guildId) : undefined;
    if (profile?.paused) {
      logger.info(`[adapter:dsh] 群 ${profile.name} 已暂停`);
      return null;
    }
    if (msg.guildId) this.groupStore?.touch(msg.guildId);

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
