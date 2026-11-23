/**
 * 核心记忆 —— 索引，不是日记。
 * 每条 ≤30 字、一句话一个钩子；只有强烈情绪或关于主人的重要决定才写。
 * 细节走日记，这里只放"看到就能想起"的锚点。
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { CoreMemory } from './types.js';
import { DATA_DIR } from './paths.js';
import { shingles, matchScore } from './diary.js';
import { logger } from './logger.js';

export class CoreMemoryStore {
  private items: CoreMemory[] = [];
  private filePath: string;

  constructor(private maxItems = 200, filePath = path.join(DATA_DIR, 'core-memory.json')) {
    this.filePath = path.resolve(filePath);
    this.load();
  }

  setLimit(max: number) {
    this.maxItems = Math.max(20, max);
    this.trim();
  }

  add(input: Omit<CoreMemory, 'id' | 'at'> & { at?: number }): CoreMemory | null {
    const text = input.text.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!text) return null;
    // 完全相同或高度相似就不重复记
    if (this.items.some((m) => m.text === text)) return null;

    const item: CoreMemory = {
      id: randomUUID(),
      at: input.at ?? Date.now(),
      ...input,
      text,
      emotion: Math.max(1, Math.min(5, Math.round(input.emotion ?? 3))),
    };
    this.items.push(item);
    this.trim();
    this.save();
    logger.info(`[core-memory] 记住：${text} (情绪 ${item.emotion})`);
    return item;
  }

  list(limit = 100): CoreMemory[] {
    return [...this.items].sort((a, b) => b.at - a.at).slice(0, Math.max(1, limit));
  }

  /** 关键词 + 情绪强度排序，给回复前召回 */
  recall(query: string, limit = 6): CoreMemory[] {
    const grams = shingles(query.slice(0, 200));
    const scored = this.items.map((m) => ({
      m,
      s: (grams.length ? matchScore(`${m.text} ${(m.tags ?? []).join(' ')}`, grams) : 0) + m.emotion + (m.source === 'subconscious' ? 1 : 0),
    }));
    return scored
      .sort((a, b) => b.s - a.s || b.m.at - a.m.at)
      .slice(0, limit)
      .map((x) => x.m);
  }

  remove(id: string): boolean {
    const before = this.items.length;
    this.items = this.items.filter((m) => m.id !== id);
    if (this.items.length === before) return false;
    this.save();
    return true;
  }

  get size(): number {
    return this.items.length;
  }

  /** 超出上限时：先淘汰情绪最低的，其次最旧的 */
  private trim() {
    if (this.items.length <= this.maxItems) return;
    this.items.sort((a, b) => b.emotion - a.emotion || b.at - a.at);
    this.items = this.items.slice(0, this.maxItems);
  }

  private load() {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf-8'));
      if (Array.isArray(raw)) this.items = raw;
      logger.info(`[core-memory] loaded ${this.items.length} items from ${this.filePath}`);
    } catch (e) {
      logger.error('[core-memory] load failed', e);
      this.items = [];
    }
  }

  private save() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.items, null, 2), 'utf-8');
    } catch (e) {
      logger.error('[core-memory] save failed', e);
    }
  }
}
