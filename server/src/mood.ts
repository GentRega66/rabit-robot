/**
 * 情绪状态机 —— 参考 AstrBot 陪伴插件的多档情绪
 *
 * 每个会话（群/私聊）维护一组慢变量：心情 / 压力 / 疲惫 / 对每个人的好感。
 * 用户每发一条消息，用一次极便宜的 LLM 判定情绪倾向（POS/NEG/NEU），
 * 再按规则推动状态；长时间没人说话会自然回落到基线。
 * 状态只以"语气暗示"的形式注入 System Prompt，模型不会说出分数本身。
 */
import fs from 'node:fs';
import path from 'node:path';
import type { BotConfig, ChatMessage, LLMProvider } from './types.js';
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

const AFFINITY_DEFAULT = 50;

const clamp = (n: number) => Math.max(0, Math.min(100, n));

export class MoodStore {
  private states: Record<string, MoodState> = {};
  private lastClassifyAt: Record<string, number> = {};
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

  /** 观察一条用户消息（异步判定情绪，不阻塞回复；同会话 45s 内最多判一次） */
  observe(key: string, msg: ChatMessage) {
    if (!this.enabled || msg.content.trim().length < 2) return;
    const now = Date.now();
    if (now - (this.lastClassifyAt[key] ?? 0) < 45_000) return;

    const provider = getActiveProvider(this.config);
    const modelId = this.config.activeLLM.modelId;
    if (!provider?.apiKey || !modelId) return;

    this.lastClassifyAt[key] = now;
    void this.classify(provider, modelId, msg.content)
      .then((s) => {
        if (s !== null) this.apply(key, msg.userId, s);
      })
      .catch(() => {});
  }

  /** 根据情绪倾向推进状态 */
  apply(key: string, userId: string, sentiment: Sentiment) {
    const s = this.get(key);
    const night = isNight();
    s.joy = clamp(s.joy + sentiment * 6 + (sentiment === 0 ? 1 : 0));
    s.stress = clamp(s.stress + (sentiment < 0 ? 10 : -6));
    s.fatigue = clamp(s.fatigue + (night ? 6 : 2));
    s.affinity[userId] = clamp((s.affinity[userId] ?? AFFINITY_DEFAULT) + sentiment * 5);
    s.updatedAt = Date.now();
    this.scheduleSave();
  }

  /** 取状态（顺带按时间衰减回落） */
  get(key: string): MoodState {
    let s = this.states[key];
    if (!s) {
      s = { joy: 58, stress: 18, fatigue: 20, affinity: {}, updatedAt: Date.now() };
      this.states[key] = s;
    }
    this.decay(s);
    return s;
  }

  /** 当前情绪档位 + 对模型的语气要求（按人判断，A 惹的和 B 无关） */
  mode(key: string, userId?: string): { kind: MoodKind; hint: string } {
    const s = this.get(key);
    const aff = userId ? s.affinity[userId] ?? AFFINITY_DEFAULT : AFFINITY_DEFAULT;

    if (aff <= 28 && s.stress >= 55) {
      return { kind: '生气', hint: '你现在对这个人有点来气，回复更短更淡，不要主动找话题，等对方把话说清楚。' };
    }
    if (s.stress >= 75 && s.joy <= 35) {
      return { kind: '生气', hint: '你现在有点火大，说话更短、更冲一点，别绕弯子，但不要骂人。' };
    }
    if (s.fatigue >= 70) {
      return { kind: '困倦', hint: '你现在很困，回得又短又慢，句子可以说一半就停。' };
    }
    if (s.joy <= 35) {
      return { kind: '低落', hint: '你现在情绪不高，话少，不主动逗人；被问起也只是轻轻带过。' };
    }
    if (aff >= 72 && s.joy >= 60) {
      return { kind: '撒娇', hint: '你现在心情好、跟对方很熟，可以黏人一点、撒个娇，但别过头。' };
    }
    return { kind: '日常', hint: '你现在心情平稳，正常聊天，别太热情也别端着。' };
  }

  /** 编译成注入 System Prompt 的片段；不传 userId 时不显示好感（用于主动搭话） */
  compilePrompt(key: string, username?: string, userId?: string): string {
    if (!this.enabled) return '';
    const s = this.get(key);
    const m = this.mode(key, userId);

    const lines = [
      '# 你现在的状态（不要说出分数，也不要解释自己的情绪）',
      `- 心情：${joyWord(s.joy)}`,
      `- 疲惫：${fatigueWord(s.fatigue)}`,
    ];
    if (userId && username) {
      lines.push(`- 对「${username}」的好感：${affWord(s.affinity[userId] ?? AFFINITY_DEFAULT)}`);
    }
    lines.push(`- 情绪档位：${m.kind}。${m.hint}`);
    lines.push('情绪只体现在语气、用词和回复长短上，绝对不要说"我现在心情……"之类的话。');
    return lines.join('\n');
  }

  // ---------- 内部 ----------

  private async classify(provider: LLMProvider, modelId: string, content: string): Promise<Sentiment | null> {
    const raw = await chat(provider, {
      model: modelId,
      messages: [
        { role: 'system', content: '判断这句话的情绪倾向，只输出一个词：POS / NEG / NEU。不要解释。' },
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

  /** 长时间不说话，情绪向基线回落 */
  private decay(s: MoodState) {
    const hours = (Date.now() - s.updatedAt) / 3_600_000;
    if (hours < 0.1) return;
    const k = Math.min(0.5, hours * 0.12);
    s.joy += (55 - s.joy) * k;
    s.stress += (15 - s.stress) * k;
    s.fatigue += (15 - s.fatigue) * k;
    for (const u of Object.keys(s.affinity)) {
      s.affinity[u] += (AFFINITY_DEFAULT - s.affinity[u]) * k * 0.5;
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

function isNight(): boolean {
  const h = new Date().getHours();
  return h >= 0 && h < 6;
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
