/**
 * 情绪状态机 —— 参考 AstrBot 陪伴插件的多档情绪
 *
 * 每个会话（群/私聊）维护一组慢变量：心情 / 压力 / 疲惫 / 对每个人的好感。
 * 用户每发一条消息，用一次极便宜的 LLM 判定情绪倾向（POS/NEG/NEU），
 * 再按规则推动状态；长时间没人说话会自然回落到基线。
 * 状态只以"语气暗示"的形式注入 System Prompt，模型不会说出分数本身。
 *
 * 所有数值均可通过 config.mood 配置覆盖（deltas / baseline / thresholds / nightHours / halfLifeHours）。
 */
import fs from 'node:fs';
import path from 'node:path';
import type { BotConfig, ChatMessage, LLMProvider, MoodConfig } from './types.js';
import { getActiveProvider } from './config.js';
import { chat } from './llm-provider.js';
import { DATA_DIR } from './paths.js';
import { logger } from './logger.js';

export type MoodKind = '日常' | '低落' | '生气' | '撒娇' | '困倦';
export type Sentiment = -1 | 0 | 1;

export interface MoodState {
  joy: number;       // 0-100 心情
  stress: number;    // 0-100 压力
  fatigue: number;   // 0-100 疲惫
  affinity: Record<string, number>; // userId -> 好感 0-100
  updatedAt: number;
}

const clamp = (n: number) => Math.max(0, Math.min(100, n));

function deepDefaults<T extends object>(target: Partial<T> | undefined, base: T): T {
  if (!target) return { ...base };
  const out: any = { ...base };
  for (const [k, v] of Object.entries(target)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

function resolveCfg(cfg: MoodConfig | undefined) {
  const d = deepDefaults(cfg?.deltas, {
    joyPos: 4, joyNeg: -4, joyNeu: 0,              // 新默认；joyNeu 已废弃（NEU 不推动情绪）
    stressPos: -4, stressNeg: 4,                    // 新默认：只在被针对时按事件推进
    fatigueNeg: 2, fatigueActivity: 0,              // fatigueActivity 已废弃（不再按活跃累计）
    fatiguePosRelax: -3,
    affinityDelta: 3,
  });
  const b = deepDefaults(cfg?.baseline, { joy: 55, stress: 15, fatigue: 5, affinity: 50 });
  const t = deepDefaults(cfg?.thresholds, {
    fatigueSleepy: 85,
    stressAngry: 75,
    stressAffinityAngry: 55,
    affinityAngryFloor: 28,
    joyLow: 35,
    joyCheerful: 60,
    affinityCheerful: 72,
  });
  const halfLife = cfg?.halfLifeHours ?? 2;
  const nightHours = cfg?.nightHours?.length ? cfg.nightHours : [[0, 6]];
  return { deltas: d, baseline: b, thresholds: t, halfLife, nightHours };
}

function isNight(hours: Array<[number, number]> | number[][]): boolean {
  const h = new Date().getHours();
  return hours.some((pair) => {
    const start = pair[0];
    const end = pair[1];
    if (start <= end) return h >= start && h < end;
    return h >= start || h < end;
  });
}

/** 同会话 NEG 情绪事件冷却（10 分钟） */
const NEG_COOLDOWN_MS = 600_000;
/** 同会话 POS 情绪事件冷却（3 分钟） */
const POS_COOLDOWN_MS = 180_000;

export class MoodStore {
  private states: Record<string, MoodState> = {};
  private lastClassifyAt: Record<string, number> = {};
  private lastNegAt: Record<string, number> = {};
  private lastPosAt: Record<string, number> = {};
  private filePath: string;
  private saveTimer?: NodeJS.Timeout;

  constructor(private config: BotConfig, filePath = path.join(DATA_DIR, 'mood.json')) {
    this.filePath = path.resolve(filePath);
    this.load();
  }

  setConfig(config: BotConfig) {
    this.config = config;
  }

  get enabled(): boolean {
    return this.config.mood?.enabled !== false;
  }

  /** 机器人名字（优先当前人格模式的 name，为空回退另一个） */
  private botName(): string {
    const c = this.config;
    const primary = c.personaMode === 'emergent' ? c.emergentPersona?.name : c.persona?.name;
    const secondary = c.personaMode === 'emergent' ? c.persona?.name : c.emergentPersona?.name;
    return (primary ?? '').trim() || (secondary ?? '').trim();
  }

  /** 观察一条用户消息（异步判定情绪，不阻塞回复；同会话 45s 内最多判一次）
   *  只对可能针对机器人本人的消息做判定（@机器人 / 叫了机器人名字，私聊恒 atBot=true）。 */
  observe(key: string, msg: ChatMessage) {
    if (!this.enabled || msg.content.trim().length < 2) return;
    const now = Date.now();
    if (now - (this.lastClassifyAt[key] ?? 0) < 45_000) return;

    const botName = this.botName();
    const addressed = msg.atBot === true || (botName.length > 0 && msg.content.includes(botName));
    if (!addressed) return;

    const provider = getActiveProvider(this.config);
    const modelId = this.config.activeLLM.modelId;
    if (!provider?.apiKey || !modelId) return;

    this.lastClassifyAt[key] = now;
    void this.classify(provider, modelId, msg.content, botName, msg.atBot === true)
      .then((s) => {
        if (s !== null) this.apply(key, msg.userId, s);
      })
      .catch(() => {});
  }

  /** 根据情绪倾向推进状态：事件驱动 + 同会话冷却 + 中性完全不动 */
  apply(key: string, userId: string, sentiment: Sentiment) {
    if (sentiment === 0) return;
    const now = Date.now();
    if (sentiment < 0) {
      if (now - (this.lastNegAt[key] ?? 0) < NEG_COOLDOWN_MS) return;
    } else {
      if (now - (this.lastPosAt[key] ?? 0) < POS_COOLDOWN_MS) return;
    }

    const s = this.get(key);
    const { deltas, baseline, nightHours } = resolveCfg(this.config.mood);
    const nightMul = isNight(nightHours) ? 1.2 : 1; // 原 1.5 → 1.2（夜间加倍太狠）

    if (sentiment > 0) {
      s.joy = clamp(s.joy + deltas.joyPos);
      s.stress = clamp(s.stress + deltas.stressPos);
      s.fatigue = clamp(s.fatigue + deltas.fatiguePosRelax);
      this.lastPosAt[key] = now;
    } else {
      s.joy = clamp(s.joy + deltas.joyNeg);
      s.stress = clamp(s.stress + deltas.stressNeg * nightMul);
      s.fatigue = clamp(s.fatigue + deltas.fatigueNeg * nightMul);
      this.lastNegAt[key] = now;
    }

    // 对当前说话人的好感：正面涨 / 负面跌
    s.affinity[userId] = clamp(
      (s.affinity[userId] ?? baseline.affinity) + sentiment * deltas.affinityDelta,
    );

    s.updatedAt = Date.now();
    this.scheduleSave();
  }

  /** 取状态（顺带按时间衰减回落） */
  get(key: string): MoodState {
    let s = this.states[key];
    const { baseline } = resolveCfg(this.config.mood);
    if (!s) {
      s = { joy: baseline.joy, stress: baseline.stress, fatigue: baseline.fatigue, affinity: {}, updatedAt: Date.now() };
      this.states[key] = s;
    }
    this.decay(s);
    return s;
  }

  /** 当前情绪档位 + 对模型的语气要求（按人判断，A 惹的和 B 无关） */
  mode(key: string, userId?: string): { kind: MoodKind; hint: string } {
    const s = this.get(key);
    const { thresholds: t, baseline } = resolveCfg(this.config.mood);
    const aff = userId ? s.affinity[userId] ?? baseline.affinity : baseline.affinity;

    if (aff <= t.affinityAngryFloor && s.stress >= t.stressAffinityAngry) {
      return { kind: '生气', hint: '你现在对这个人有点来气，回复更短更淡，不要主动找话题，等对方把话说清楚。' };
    }
    if (s.stress >= t.stressAngry && s.joy <= t.joyLow) {
      return { kind: '生气', hint: '你现在有点火大，说话更短、更冲一点，别绕弯子，但不要骂人。' };
    }
    if (s.fatigue >= t.fatigueSleepy) {
      return { kind: '困倦', hint: '你现在很困，回得又短又慢，句子可以说一半就停。' };
    }
    if (s.joy <= t.joyLow) {
      return { kind: '低落', hint: '你现在情绪不高，话少，不主动逗人；被问起也只是轻轻带过。' };
    }
    if (aff >= t.affinityCheerful && s.joy >= t.joyCheerful) {
      return { kind: '撒娇', hint: '你现在心情好、跟对方很熟，可以黏人一点、撒个娇，但别过头。' };
    }
    return { kind: '日常', hint: '你现在心情平稳，按你平时的样子聊天就好。' };
  }

  /** 编译成注入 System Prompt 的片段；不传 userId 时不显示好感（用于主动搭话） */
  compilePrompt(key: string, username?: string, userId?: string): string {
    if (!this.enabled) return '';
    const s = this.get(key);
    const m = this.mode(key, userId);
    const { baseline } = resolveCfg(this.config.mood);

    const lines = [
      '# 你现在的状态（不要说出分数，也不要解释自己的情绪）',
      `- 心情：${joyWord(s.joy)}`,
      `- 疲惫：${fatigueWord(s.fatigue)}`,
    ];
    if (userId && username) {
      lines.push(`- 对「${username}」的好感：${affWord(s.affinity[userId] ?? baseline.affinity)}`);
    }
    lines.push(`- 情绪档位：${m.kind}。${m.hint}`);
    lines.push('情绪只体现在语气、用词和回复长短上，绝对不要说"我现在心情……"之类的话。');
    return lines.join('\n');
  }

  /** 列出所有会话当前的情绪状态（前端控制台用） */
  list(): Array<{
    key: string;
    state: MoodState;
    mode: { kind: MoodKind; hint: string };
  }> {
    const out: Array<{
      key: string;
      state: MoodState;
      mode: { kind: MoodKind; hint: string };
    }> = [];
    for (const key of Object.keys(this.states)) {
      out.push({ key, state: this.get(key), mode: this.mode(key) });
    }
    // 按最近更新时间倒序
    out.sort((a, b) => (b.state.updatedAt ?? 0) - (a.state.updatedAt ?? 0));
    return out;
  }

  // ---------- 内部 ----------

  private async classify(
    provider: LLMProvider,
    modelId: string,
    content: string,
    botName: string,
    atBot: boolean,
  ): Promise<Sentiment | null> {
    const system = [
      '你在帮一个 QQ 群里的机器人判断一条消息是不是在针对它本人表达情绪。',
      '',
      `机器人名字：${botName || '（未命名）'}`,
      `这条消息是否直接 @ 了机器人：${atBot ? '是' : '否'}`,
      '',
      '- NEG：明确在辱骂、指责、嫌弃、攻击机器人本人（例："你真笨"、"闭嘴"、"你好烦"）',
      '- POS：明确在夸奖、感谢、喜欢、友好地调侃机器人本人（例："好可爱"、"谢谢你"、"喜欢你"）',
      '- NEU：其他一切情况——聊自己的事、吐槽生活、抱怨别人、说累说烦但不是在说机器人、普通闲聊、拿不准',
      '',
      '只输出一个词：POS / NEG / NEU。不要解释。',
    ].join('\n');
    const raw = await chat(provider, {
      model: modelId,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: content.slice(0, 200) },
      ],
      max_tokens: 4,
      temperature: 0,
    });
    const t = raw.trim().toUpperCase();
    if (t.includes('POS')) return 1;
    if (t.includes('NEG')) return -1;
    if (t.includes('NEU')) return 0;
    logger.debug(`[mood] 情绪判定无法识别: ${raw.slice(0, 20)}`);
    return null;
  }

  /** 手动设置会话中某个属性的值（前端情绪控制台用） */
  set(key: string, patch: Partial<MoodState>): MoodState {
    const s = this.get(key);
    if (typeof patch.joy === 'number') s.joy = clamp(patch.joy);
    if (typeof patch.stress === 'number') s.stress = clamp(patch.stress);
    if (typeof patch.fatigue === 'number') s.fatigue = clamp(patch.fatigue);
    if (patch.affinity && typeof patch.affinity === 'object') {
      for (const [uid, value] of Object.entries(patch.affinity)) {
        if (typeof value === 'number') s.affinity[uid] = clamp(value);
      }
    }
    s.updatedAt = Date.now();
    this.scheduleSave();
    return s;
  }

  /** 重置某个会话到基线 */
  reset(key: string): MoodState {
    const { baseline } = resolveCfg(this.config.mood);
    return this.set(key, {
      joy: baseline.joy,
      stress: baseline.stress,
      fatigue: baseline.fatigue,
    });
  }

  /** 长时间不说话，情绪向基线回落 */
  private decay(s: MoodState) {
    const { baseline, halfLife } = resolveCfg(this.config.mood);
    const hours = (Date.now() - s.updatedAt) / 3_600_000;
    if (hours < 0.1) return;
    // 半衰期约 halfLife 小时：k = 1 - 2^(-h/H)
    const k = Math.min(0.5, 1 - Math.pow(0.5, hours / halfLife));
    s.joy += (baseline.joy - s.joy) * k;
    s.stress += (baseline.stress - s.stress) * k;
    s.fatigue += (baseline.fatigue - s.fatigue) * k;
    for (const u of Object.keys(s.affinity)) {
      s.affinity[u] += (baseline.affinity - s.affinity[u]) * k * 0.5;
    }
    s.updatedAt = Date.now();
  }

  private load() {
    try {
      if (fs.existsSync(this.filePath)) {
        this.states = JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) ?? {};
        logger.info(`[mood] loaded ${Object.keys(this.states).length} sessions from ${this.filePath}`);
      }
    } catch (e) {
      logger.error('[mood] load failed', e);
      this.states = {};
    }
  }

  private scheduleSave() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      try {
        fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
        fs.writeFileSync(this.filePath, JSON.stringify(this.states, null, 2), 'utf-8');
      } catch (e) {
        logger.error('[mood] persist failed', e);
      }
    }, 2000);
    this.saveTimer.unref?.();
  }
}

function joyWord(n: number): string {
  return n >= 70 ? '挺好' : n >= 45 ? '一般' : '有点低落';
}

function fatigueWord(n: number): string {
  return n >= 70 ? '很累' : n >= 40 ? '有点累' : '挺精神';
}

function affWord(n: number): string {
  return n >= 75 ? '很亲近' : n >= 55 ? '还不错' : n >= 35 ? '一般' : '有点疏远';
}
