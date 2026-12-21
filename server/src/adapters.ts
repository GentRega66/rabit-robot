/**
 * LLM Chat Adapter — 本地 / DSH 双通道
 */

import type { BotConfig, BotContext, BotReply, ChatAdapter, ChatMessage, HandleOptions, LLMProvider, MediaItem, TranscriptLine } from './types.js';
import { sessionKeyOf } from './types.js';
import { getActiveProvider } from './config.js';
import { chat, chatWithTools } from './llm-provider.js';
import { logger } from './logger.js';
import { buildPersonaSystemPrompt } from './persona-compiler.js';
import { GroupStore } from './group-store.js';
import { Mem0Client } from './mem0-client.js';
import type { MoodStore } from './mood.js';
import { describeImages, imageToDataUrl } from './vision.js';
import type { InnerLife } from './inner-life.js';
import type { KnowledgeBase } from './knowledge.js';
import type { MediaLibrary } from './media-library.js';
import { ALL_STICKER_TAGS, matchStickerTags } from './sticker-tags.js';
import type { PluginManager } from './plugin-manager.js';

/** 按字符长度截断；超出时追加省略标记 */
function truncate(s: string, max: number, tail = '…（已截断）'): string {
  if (s.length <= max) return s;
  return s.slice(0, Math.max(10, max - tail.length)) + tail;
}

/**
 * 跨群召回时默认拦截的敏感词（财务 / 健康 / 情感 / 身份等隐私话题）。
 * 只拦截「来自其他群」的记忆，本群内的记忆不受影响。
 */
const SENSITIVE_WORDS = [
  '密码', '验证码', '身份证', '证件号', '银行卡', '手机号', '住址', '家庭住址',
  '工资', '薪资', '收入', '存款', '欠款', '借钱', '贷款', '债务', '报销',
  '离职', '辞职', '辞退', '开除', '裁员', '跳槽',
  '生病', '住院', '手术', '病史', '体检', '抑郁', '焦虑', '看医生', '吃药',
  '分手', '离婚', '出轨', '表白', '暗恋',
  '去世', '葬礼', '事故', '官司', '报警', '投诉',
];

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
    private media?: MediaLibrary,
    private plugins?: PluginManager,
  ) {}

  private getActiveLLM(): { provider: LLMProvider; modelId: string } | null {
    const provider = getActiveProvider(this.config);
    if (!provider) return null;
    const modelId = this.config.activeLLM.modelId || provider.models[0]?.id;
    if (!modelId) return null;
    return { provider, modelId };
  }

  /**
   * 主模型 + 备用模型候选列表：主 provider 失败时（中转站敏感词拦截、网络抖动、
   * 额度耗尽等）自动换下一个配了 key 的 provider，避免机器人直接哑火。
   */
  private llmCandidates(): Array<{ provider: LLMProvider; modelId: string }> {
    const active = this.getActiveLLM();
    if (!active) return [];
    const list = [active];
    for (const p of this.config.providers) {
      if (p.id === active.provider.id || !p.apiKey) continue;
      // 有同名模型优先沿用，否则用该 provider 的第一个模型
      const modelId = p.models.find((m) => m.id === active.modelId)?.id ?? p.models[0]?.id;
      if (modelId) list.push({ provider: p, modelId });
    }
    return list;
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

  async handle(msg: ChatMessage, ctx: BotContext, recent: TranscriptLine[] = [], opts?: HandleOptions): Promise<BotReply | null> {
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
    let systemPrompt = buildPersonaSystemPrompt(this.config, {
      media: this.config.media.enabled,
      personaOverride: profile?.personaOverride ?? null,
      emergentOverride: profile?.emergentPersonaOverride ?? null,
    });

    // ===== 2. 群配置（印象 / 黑话 / 称呼规则）——总长度截断由 group.maxBlockChars 控制 =====
    const groupBlock = key ? this.groupStore?.compilePromptSection(key) ?? '' : '';
    if (groupBlock) {
      const maxGroup = this.config.group?.maxBlockChars ?? 1500;
      systemPrompt = `${systemPrompt}\n\n${truncate(groupBlock, maxGroup, '…（群块太长已截断）')}`;
    }

    // ===== 2.5 图片 / 表情包能力 =====
    // 关闭时明确禁止输出图片标记；开启时告诉模型可用的固定标签（发图由系统按标签自动挑，不注入素材候选）。
    const mediaCfg = this.config.media;
    if (!mediaCfg.enabled) {
      systemPrompt += `\n\n# 媒体能力\n当前不支持发送图片或表情包，不要输出任何图片、表情包或 [img:] / [sticker:] 标记。`;
    } else if (mediaCfg.stickers) {
      systemPrompt +=
        `\n\n# 表情包\n想在回复里配表情包时，可以在正文末尾写 \`[sticker:标签]\`（标签只能从这些里选：${ALL_STICKER_TAGS.join('、')}）。` +
        `没有合适的就不写，别硬凑。`;
    }

    // ===== 2.6 AI 生图能力 =====
    // 和语音同理：不写清楚，模型会凭「我是个文字机器人」的常识说自己画不了图
    // （实测把明确的画图请求答成「我画不了图啊喂，你找错人了」）
    if (mediaCfg.enabled && mediaCfg.image?.enabled) {
      systemPrompt += `\n\n# 生图能力
你具备 AI 生图能力：用户明确要你画图/生成图片时，系统会自动生成并把图片发出去。
不要说「我画不了图」「我没有绘图功能」「你找错人了」这类话。
如果这条回复最终没有配图，说明本次没生成成功，简单说一句这次没画出来即可，不要否认自己的能力。
用户描述的细节（发型、瞳色、服装、光照…）都按他说的来，不要自己改设定。`;
    }


    // ===== 2.7 语音能力 =====
    // 不写清楚的话，模型会凭“我是个文字机器人”的常识说自己发不了语音
    if (this.config.tts?.enabled) {
      systemPrompt += `\n\n# 语音能力
你可以发语音：被 @ 或私聊时，系统会把你的回复自动转成语音补发；对方明确要语音时会优先发。
不要说“发不了语音”“只能打字”之类的话，也不要解释语音是怎么合成的。
对方要语音时，用两三句口语化的短句正常回复即可，系统会自动处理。`;
    }

    // ===== 3. Mem0 召回 =====
    let mem0Block = '';
    if (this.mem0?.enabled) {
      try {
        // 记忆按「人」对齐：既查本群上下文，也查这个人在其他群说过的内容。
        // scope 配置决定查哪些范围：all=两者都查，user-only=只查人，group-only=只查群。
        const mode = this.config.mem0.scope;
        const scopes: { userId?: string; agentId?: string }[] = [];
        if (mode !== 'user-only' && isGroupChat && key) scopes.push({ agentId: key });
        if (mode !== 'group-only' && msg.userId) scopes.push({ userId: msg.userId });
        if (!scopes.length) scopes.push(isGroupChat ? { agentId: key } : { userId: msg.userId });

        // 额外做一次「全局内容召回」：当聊天里提到某个人或某段经历时，
        // 相关记忆可能挂在别的群、甚至历史上没归属到具体人（user_id 为空），
        // 只按「人」查会永远漏掉。全局结果只保留内容高度相关的前几条。
        // 关键词兜底：提到具体名字（如 piaji）时，语义检索基本命中不到，
        // 直接从全量记忆里做原文匹配
        const lists = await Promise.all(scopes.map((s) => this.mem0!.search(msg.content, s)));
        const related = await this.mem0!.keywordSearch(msg.content, 3);
        const globalIds = new Set(related.map((x) => x.id));
        // 同一条记忆可能多次命中，按 id 去重，保留分数更高的
        const merged = new Map<string, (typeof lists)[number][number]>();
        for (const list of [...lists, related]) {
          for (const x of list) {
            const prev = merged.get(x.id);
            if (!prev || (x.score ?? 0) > (prev.score ?? 0)) merged.set(x.id, x);
          }
        }
        // 敏感话题不外传：不属于本人/本群、且命中敏感词的记忆直接拦掉
        const sensCfg = this.config.mem0.crossGroupSensitive;
        const sensWords = sensCfg?.enabled === false
          ? []
          : (sensCfg?.keywords?.length ? sensCfg.keywords : SENSITIVE_WORDS);
        const isOwn = (m: { user_id?: string | null; agent_id?: string | null }) =>
          (!!m.user_id && m.user_id === msg.userId) || (!!m.agent_id && m.agent_id === key);
        let blocked = 0;
        const kept = [...merged.values()].filter((m) => {
          if (isOwn(m)) return true;
          if (sensWords.some((w) => w && m.memory.includes(w))) {
            blocked++;
            return false;
          }
          // 非本人/本群的记忆：只有内容是全局召回命中的才保留（说明确实相关）
          return globalIds.has(m.id);
        });

        const sorted = kept.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
        const ownMem = sorted.filter(isOwn).slice(0, this.config.mem0.topK);
        const relatedMem = sorted.filter((m) => !isOwn(m)).slice(0, 2);
        const memories = [...ownMem, ...relatedMem];
        mem0Block = Mem0Client.compileContextBlock(memories);
        if (memories.length) {
          logger.debug(
            `[adapter:local] 召回 ${memories.length} 条记忆（范围 ${scopes.map((s) => (s.agentId ? '群' : '人')).join('+')}` +
            `${relatedMem.length ? `，含 ${relatedMem.length} 条相关内容` : ''}）`,
          );
        }
        if (blocked) logger.debug(`[adapter:local] 跨群敏感记忆已拦截 ${blocked} 条`);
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

    // ===== 4.2 插件能力（例如地狱笑话模式） =====
    const pluginBlock = this.plugins?.systemPromptBlock ?? '';
    if (pluginBlock) systemPrompt = `${systemPrompt}\n\n${pluginBlock}`;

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
        const maxLines = this.config.reply?.transcript?.maxLines ?? 10;
        const lineMax = this.config.reply?.transcript?.lineMaxChars ?? 120;
        const lines = recent
          .slice(-maxLines)
          .map((l) => `[${profile?.nicknames?.[l.userId] || l.username}] ${l.content.slice(0, lineMax)}`)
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

      const effort = this.config.activeLLM.reasoningEffort || undefined;

      // ===== 彩蛋：大文豪模式 =====
      // 覆盖人格里"单条 40 字以内"那条硬限制，让 Gemini 能放飞写长段华丽辞藻。
      let writerMode = opts?.writerMode ?? false;
      if (writerMode) {
        systemPrompt += `

# 🎭 彩蛋：大文豪模式已激活（覆盖人格里的回复长度限制）
当前这条回复，请完全抛弃"单条 40 字以内"的约束。
用你最华丽、最浪漫、最有画面感的文风来写——可以写 200-400 字甚至更长的段落，
善用比喻、拟人、排比、通感等修辞，引用古诗词意象、四季意象、日月星辰、花草树木、风露烟霞，
让每一句话都像一幅画、一首诗。可以稍微书面化一点，不用口语。
记住你平时的人设和语调和语气习惯，但**文风的华丽程度**请拉到最大。`;
        logger.info(`[adapter:local] ✨ 大文豪模式 → ${llm.modelId}`);
      }

      // writerMode 时放大 max_tokens，避免物理长度上限把华丽辞藻截断
      // emergent 模式不卡"40字以内"，给模型更高的物理上限让它自然说话
      const isEmergent = (this.config.personaMode ?? 'structured') === 'emergent';
      const baseMaxTokens = writerMode
        ? (effort ? 1500 : 1000)
        : isEmergent
          ? (effort ? 600 : 400)     // emergent：约 200-300 中文字，够长段
          : (effort ? 400 : 120);    // structured：约 60-100 中文字

      const callLLM = (target: { provider: LLMProvider; modelId: string }, msgs: any[]) =>
        tools.length
          ? chatWithTools(
            target.provider,
            { model: target.modelId, messages: msgs, max_tokens: Math.max(400, baseMaxTokens), temperature: 0.95, reasoning_effort: effort },
            tools,
            (name, args) => {
              if (ctx.builtinTools?.has(name)) return ctx.builtinTools.call(name, args);
              if (ctx.dshTools) return ctx.dshTools.call(name, args);
              throw new Error(`未知工具：${name}`);
            },
          )
          : chat(target.provider, { model: target.modelId, messages: msgs, max_tokens: baseMaxTokens, temperature: 0.95, reasoning_effort: effort });

      // 主模型失败（敏感词拦截 / 网络抖动 / 额度）→ 依次试备用 provider，避免直接哑火
      const candidates = this.llmCandidates();
      let raw = '';
      let succeeded = false;
      let lastErr: any;
      for (const cand of candidates) {
        try {
          try {
            raw = await callLLM(cand, [
              { role: 'system', content: systemPrompt },
              ...session,
              userMessage,
            ]);
          } catch (e: any) {
            if (!nativeParts.length) throw e;
            // 主模型不支持多模态时退回「图片转述」，保证还能回话
            logger.warn(`[adapter:local] 图片直传失败（${String(e?.message ?? e).slice(0, 80)}），退回图片转述`);
            const visionResults = await describeImages(this.config, msg.images);
            const text = `${userContent} ${visionResults.map((r, i) => `[图片${visionResults.length > 1 ? i + 1 : ''}：${r.desc}]`).join(' ')}`.trim();
            raw = await callLLM(cand, [
              { role: 'system', content: systemPrompt },
              ...session,
              { role: 'user', content: text },
            ]);
          }
          if (cand.provider.id !== llm.provider.id) {
            logger.warn(`[adapter:local] 主模型不可用，已改用备用模型 ${cand.provider.id}/${cand.modelId}`);
          }
          succeeded = true;
          break;
        } catch (e: any) {
          lastErr = e;
          logger.warn(`[adapter:local] ${cand.provider.id}/${cand.modelId} 失败: ${String(e?.message ?? e).slice(0, 120)}`);
        }
      }
      if (!succeeded) throw lastErr ?? new Error('所有 LLM provider 均失败');
      const answer = sanitizeReply(raw, isEmergent ? { maxChars: 200, maxSentences: 6 } : undefined);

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
      // 只存用户的消息：机器人自己说的话若被抽成事实（"它说过/它是X"），
      // 会在后续每轮被召回，形成自我强化的死循环，越说越像。
      if (this.mem0?.enabled && this.config.mem0.autoStore) {
        void this.mem0.storeMessages(
          [{ role: 'user', content: userContent }],
          { userId: msg.userId, agentId: isGroupChat ? key : undefined },
        );
      }

      // ===== 5.5 表情包：按概率 + 标签自动选图 =====
      // 模型自己写了 [sticker:…] 就不重复配；否则概率命中后按「用户消息 + 回复」匹配标签，
      // 从对应标签池里挑一张（池空回落到「日常」）。
      let finalAnswer = answer;
      const media = this.media;
      if (mediaCfg.enabled && mediaCfg.stickers && media && !/\[sticker:/i.test(answer)) {
        const p = Math.max(0, Math.min(1, mediaCfg.stickerProbability ?? 0.3));
        if (Math.random() < p) {
          const tags = matchStickerTags(`${msg.content}\n${answer}`);
          let picked: MediaItem | null = null;
          for (const t of tags) {
            picked = media.pickByTag(t);
            if (picked) break;
          }
          if (!picked) picked = media.pickByTag('日常');
          if (picked) finalAnswer = `${answer} [sticker:${picked.id}]`;
        }
      }

      // 群消息返回 groupOpenid，频道消息返回 channelId
      const target = msg.groupOpenid || msg.channelId;
      return { channelId: target, content: finalAnswer, replyMessageId: msg.id };
    } catch (err: any) {
      logger.error(`[adapter:local] 调用 LLM 失败 (provider=${llm.provider.id})`, err?.message ?? err);
      return null;
    }
  }
}

/** 去掉模型残留的 Markdown 结构和自曝 AI 身份的话；默认压短到两句/80 字，emergent 模式放宽到 200 字 */
export function sanitizeReply(text: string, opts?: { maxChars?: number; maxSentences?: number }): string {
  // 模型偶尔会把工具调用协议当成正文输出（实测出现过畸形形态：
  // `<tool<tool_call>_call>search_memory<arg_key>query</arg_key><arg_value>...</arg_value></tool_call>`）。
  // 这段内容对用户毫无意义且格式混乱，整段丢弃，返回空串让上层跳过发送。
  if (/(?:<\/?(?:tool_call|tool_call|arg_key|arg_value|function_call)\b|search_memory\b|get_weather\b|get_time\b)/i.test(text)) {
    return '';
  }

  let t = text
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/^\s*\d+[.、]\s+/gm, '')
    .replace(/`{1,3}/g, '')
    .replace(/^(作为(一个)?(AI|人工智能|语言模型|大模型)[^。！？~…\n]*[。！？~…]?\s*)+/gm, '')
    .replace(/\n{2,}/g, '\n')
    .trim();

  const maxSentences = opts?.maxSentences ?? 2;
  const maxChars = opts?.maxChars ?? 80;

  // 最多 N 句；超过上限按标点截断
  const sentences = t.match(/.*?[。！？!?~…]+|.+$/gs) ?? [t];
  if (sentences.length > maxSentences) t = sentences.slice(0, maxSentences).join('').trim();
  if (t.length > maxChars) {
    const cut = t.slice(0, maxChars);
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

  async handle(msg: ChatMessage, ctx: BotContext, _recent?: TranscriptLine[], _opts?: HandleOptions): Promise<BotReply | null> {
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
