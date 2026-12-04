/**
 * 内心生活：日记 / 自我进化 / 核心记忆 的编排层。
 *
 *   - 回复前 recall()：把核心记忆 + 相关日记 + 已批准的性格调整注入 System Prompt
 *   - 回复后 observeExchange()：用一次便宜的 LLM 调用判断"这轮值不值得留下什么"
 *   - 每小时检查一次，凌晨把没消化的群聊沉淀成一条「潜意识」记忆
 */
import type { BotConfig, ChatMessage, TranscriptLine } from './types.js';
import type { DiaryStore } from './diary.js';
import type { EvolutionStore } from './evolution.js';
import type { CoreMemoryStore } from './core-memory.js';
import { getActiveProvider } from './config.js';
import { chat } from './llm-provider.js';
import { logger } from './logger.js';

interface ReflectResult {
  diary?: {
    trigger?: string;
    feeling?: string;
    reflection?: string;
    takeaway?: string;
    mood?: string;
  } | null;
  evolution?: {
    trait?: string;
    from?: string;
    to?: string;
    reason?: string;
  } | null;
  memories?: Array<{ text?: string; emotion?: number }>;
}

export class InnerLife {
  private lastReflect = new Map<string, number>();
  private lastSubconsciousDay = '';
  private timer?: NodeJS.Timeout;

  constructor(
    private config: BotConfig,
    private stores: {
      diary: DiaryStore;
      evolution: EvolutionStore;
      coreMemory: CoreMemoryStore;
      transcripts: () => Map<string, TranscriptLine[]>;
    },
  ) {}

  setConfig(config: BotConfig) {
    this.config = config;
    this.stores.coreMemory.setLimit(config.inner?.maxCoreMemories ?? 200);
  }

  private get enabled(): boolean {
    return this.config.inner?.enabled !== false;
  }

  // ==================== 回复前：召回 ====================

  recall(query: string, _key?: string): string {
    if (!this.enabled) return '';
    const cfg = this.config.inner;
    const sections: string[] = [];

    const coreTopK = cfg.coreMemoryTopK ?? 6;
    if (cfg.coreMemory) {
      const memories = this.stores.coreMemory.recall(query, coreTopK);
      if (memories.length) {
        sections.push(
          `# 你的核心记忆（你自己以前记下的锚点）\n` +
            memories.map((m) => `- ${m.text}${m.source === 'subconscious' ? '（潜意识）' : ''}`).join('\n') +
            `\n这些是你记得的事，可以自然地用上，但不要逐条复述，也不要声称"我查了一下记忆"。`,
        );
      }
    }

    if (cfg.diary && query.trim().length >= 2) {
      const entries = this.stores.diary.search(query, 3);
      if (entries.length) {
        const lines = entries.map((e) => {
          const day = new Date(e.at).toISOString().slice(0, 10);
          const gist = [e.trigger, e.takeaway].filter(Boolean).join('；').slice(0, 100);
          return `- ${day}：${gist}`;
        });
        sections.push(
          `# 日记里翻到的相关片段（只当背景，别主动说"我日记里写着"）\n${lines.join('\n')}`,
        );
      }
    }

    if (cfg.evolution) {
      const accepted = this.stores.evolution.accepted();
      if (accepted.length) {
        sections.push(
          `# 你给自己做过的调整（主人已同意）\n` +
            accepted.map((n) => `- ${n.trait}：${n.to}`).join('\n'),
        );
      }
    }

    let out = sections.join('\n\n');
    const max = cfg.recallMaxChars ?? 1500;
    if (out.length > max) {
      // sections 顺序：coreMemory → diary → evolution。核心记忆最重要，优先保留；
      // 日记/evolution 是背景，不够时从尾部切。
      out = sections.slice(0, 1).join('\n\n');
      for (let i = 1; i < sections.length; i++) {
        const extra = '\n\n' + sections[i];
        if (out.length + extra.length > max) {
          const room = Math.max(0, max - out.length - 40);
          if (room > 30) out += extra.slice(0, room) + '\n…（内心块太长已截断）';
          break;
        }
        out += extra;
      }
    }
    return out;
  }

  // ==================== 回复后：反思 ====================

  /** 不阻塞回复；同会话按配置间隔限流 */
  observeExchange(key: string, msg: ChatMessage, answer: string) {
    const cfg = this.config.inner;
    if (!cfg?.enabled) return;
    if (!cfg.diary && !cfg.evolution && !cfg.coreMemory) return;

    const now = Date.now();
    const interval = Math.max(1, cfg.reflectIntervalMinutes) * 60_000;
    if (now - (this.lastReflect.get(key) ?? 0) < interval) return;
    this.lastReflect.set(key, now);

    void this.reflect(key, msg, answer).catch((e) => {
      logger.debug('[inner] 反思失败（不影响回复）', e?.message ?? e);
    });
  }

  private async reflect(key: string, msg: ChatMessage, answer: string) {
    const provider = getActiveProvider(this.config);
    const modelId = this.config.inner.modelId || this.config.activeLLM.modelId;
    if (!provider?.apiKey || !modelId) return;

    const existing = this.stores.coreMemory.list(20).map((m) => `- ${m.text}`).join('\n') || '（还没有）';
    const system =
      `你是「${this.config.persona?.name ?? '她'}」的内心记录员。她刚跟人聊完天，你判断这轮对话有没有值得留下的东西。` +
      `只输出 JSON，不要解释、不要 markdown 代码块。`;
    const user = [
      `# 这轮对话`,
      `${msg.username}：${msg.content.slice(0, 500)}`,
      `她：${answer.slice(0, 500)}`,
      ``,
      `# 她已经记住的核心记忆（不要重复）`,
      existing,
      ``,
      `# 输出 JSON`,
      `{`,
      `  "diary": {"trigger":"发生了什么、谁、原话","feeling":"当时的判断和心里话","reflection":"事后回看的复盘","takeaway":"以后遇到X我会Y","mood":"心情标签"} 或 null,`,
      `  "evolution": {"trait":"性格维度","from":"原来的样子","to":"想改成什么","reason":"为什么，不超300字"} 或 null,`,
      `  "memories": [{"text":"不超过30字的一句话钩子","emotion":1到5}]`,
      `}`,
      ``,
      `# 规则`,
      `- 日记只在特别开心、委屈、无奈、被感动，或涉及主人的重要时刻才写；日常闲聊写 null。日记是私密的，聊天里绝不提起。`,
      `- 进化只在学到新说法、发现自己错了、或确实想调整性格时写；不要为了讨好主人而改性格。`,
      `- 核心记忆最多 2 条，只记强烈情绪或关于主人的重要决定；鸡毛蒜皮不要记。`,
      `- 什么都没有就返回 {"diary":null,"evolution":null,"memories":[]}`,
    ].join('\n');

    const raw = await chat(provider, {
      model: modelId,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      max_tokens: 500,
      temperature: 0.4,
    });

    const parsed = parseJson<ReflectResult>(raw);
    if (!parsed) {
      logger.debug('[inner] 反思结果不是合法 JSON，跳过');
      return;
    }

    if (this.config.inner.diary && parsed.diary?.trigger?.trim()) {
      const d = parsed.diary;
      this.stores.diary.add({
        sessionKey: key,
        trigger: String(d.trigger).slice(0, 400),
        feeling: String(d.feeling ?? '').slice(0, 400),
        reflection: String(d.reflection ?? '').slice(0, 400),
        takeaway: String(d.takeaway ?? '').slice(0, 200),
        mood: d.mood ? String(d.mood).slice(0, 20) : undefined,
        secret: true,
      });
    }

    if (this.config.inner.evolution && parsed.evolution?.to?.trim()) {
      const e = parsed.evolution;
      this.stores.evolution.add({
        sessionKey: key,
        trait: String(e.trait ?? '性格').slice(0, 40),
        from: String(e.from ?? '').slice(0, 200),
        to: String(e.to ?? '').slice(0, 200),
        reason: String(e.reason ?? '').slice(0, 300),
      });
    }

    if (this.config.inner.coreMemory && Array.isArray(parsed.memories)) {
      for (const m of parsed.memories.slice(0, 2)) {
        if (!m?.text?.trim()) continue;
        this.stores.coreMemory.add({
          text: String(m.text).slice(0, 30),
          emotion: Number(m.emotion) || 3,
          source: 'chat',
        });
      }
    }
  }

  // ==================== 夜间：潜意识沉淀 ====================

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.subconsciousTick(), 30 * 60_000);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  private async subconsciousTick() {
    const cfg = this.config.inner;
    if (!cfg?.enabled || !cfg.subconscious) return;
    const hour = new Date().getHours();
    if (hour < 3 || hour >= 6) return;

    const day = new Date().toISOString().slice(0, 10);
    if (this.lastSubconsciousDay === day) return;
    this.lastSubconsciousDay = day;

    const provider = getActiveProvider(this.config);
    const modelId = cfg.modelId || this.config.activeLLM.modelId;
    if (!provider?.apiKey || !modelId) return;

    for (const [key, lines] of this.stores.transcripts()) {
      const recent = lines.slice(-20);
      if (recent.length < 6) continue;
      try {
        const raw = await chat(provider, {
          model: modelId,
          messages: [
            {
              role: 'system',
              content:
                '你是她的潜意识。夜里你会把白天看到、但没刻意去记的群聊片段，沉淀成一句很短的话。只输出那一句话（不超过30字），或者输出 NONE。',
            },
            {
              role: 'user',
              content:
                `# 最近的群聊片段\n` +
                recent.map((l) => `[${l.username}] ${l.content.slice(0, 80)}`).join('\n') +
                `\n\n# 输出\n如果其中有值得记住的情绪或关于主人的事，就给一句潜意识记忆；没有就输出 NONE。`,
            },
          ],
          max_tokens: 60,
          temperature: 0.6,
        });
        const text = raw.replace(/[`"']/g, '').trim();
        if (!text || /^none$/i.test(text)) continue;
        this.stores.coreMemory.add({
          text: text.slice(0, 30),
          emotion: 3,
          source: 'subconscious',
        });
        logger.info(`[inner] 潜意识沉淀：${text.slice(0, 30)}`);
      } catch (e: any) {
        logger.debug('[inner] 潜意识沉淀失败', e?.message ?? e);
      }
    }
  }
}

/** 从模型输出里抠出第一个 JSON 对象（容忍 ```json 包裹和多余解释） */
function parseJson<T>(raw: string): T | null {
  const text = raw.trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}
