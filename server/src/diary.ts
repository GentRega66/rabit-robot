/**
 * 带锁日记 —— 只在她自己"想写"的时候写（由 inner-life 的反思环节决定）。
 * 存在本地 JSON，Web 控制台可以翻看/删除，但机器人聊天里不会主动提起。
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { DiaryEntry } from './types.js';
import { DATA_DIR } from './paths.js';
import { logger } from './logger.js';

const MAX_ENTRIES = 2000;

/** 去掉标点、统一小写，中文按字、英文按词 */
function normalize(s: string): string {
  return s.toLowerCase().replace(/[^\p{Script=Han}a-z0-9]+/gu, ' ').trim();
}

/** 中文二元组 + 英文单词，用于粗粒度关键词匹配 */
export function shingles(text: string): string[] {
  const out = new Set<string>();
  for (const token of normalize(text).split(/\s+/)) {
    if (!token) continue;
    if (/^[a-z0-9]+$/.test(token)) {
      if (token.length >= 2) out.add(token);
    } else {
      for (let i = 0; i + 2 <= token.length; i++) out.add(token.slice(i, i + 2));
      if (token.length === 1) out.add(token);
    }
  }
  return [...out];
}

export function matchScore(text: string, grams: string[]): number {
  const t = normalize(text);
  let score = 0;
  for (const g of grams) if (t.includes(g)) score += 2;
  return score;
}

export class DiaryStore {
  private entries: DiaryEntry[] = [];
  private filePath: string;

  constructor(filePath = path.join(DATA_DIR, 'diary.json')) {
    this.filePath = path.resolve(filePath);
    this.load();
  }

  add(input: Omit<DiaryEntry, 'id' | 'at'> & { at?: number }): DiaryEntry {
    const entry: DiaryEntry = {
      id: randomUUID(),
      at: input.at ?? Date.now(),
      ...input,
    };
    this.entries.push(entry);
    if (this.entries.length > MAX_ENTRIES) this.entries = this.entries.slice(-MAX_ENTRIES);
    this.save();
    logger.info(`[diary] 记下一条：${entry.trigger.slice(0, 40)}`);
    return entry;
  }

  list(limit = 100): DiaryEntry[] {
    return [...this.entries].sort((a, b) => b.at - a.at).slice(0, Math.max(1, limit));
  }

  /** 按关键词翻旧日记（给模型召回用） */
  search(query: string, limit = 4): DiaryEntry[] {
    const grams = shingles(query.slice(0, 200));
    if (!grams.length) return [];
    return this.entries
      .map((e) => ({
        e,
        s: matchScore(`${e.trigger} ${e.feeling} ${e.reflection} ${e.takeaway} ${e.mood ?? ''}`, grams),
      }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || b.e.at - a.e.at)
      .slice(0, limit)
      .map((x) => x.e);
  }

  remove(id: string): boolean {
    const before = this.entries.length;
    this.entries = this.entries.filter((e) => e.id !== id);
    if (this.entries.length === before) return false;
    this.save();
    return true;
  }

  get size(): number {
    return this.entries.length;
  }

  private load() {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf-8'));
      if (Array.isArray(raw)) this.entries = raw;
      logger.info(`[diary] loaded ${this.entries.length} entries from ${this.filePath}`);
    } catch (e) {
      logger.error('[diary] load failed', e);
      this.entries = [];
    }
  }

  private save() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.entries, null, 2), 'utf-8');
    } catch (e) {
      logger.error('[diary] save failed', e);
    }
  }
}
