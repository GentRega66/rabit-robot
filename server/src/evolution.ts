/**
 * 自我进化草稿箱 —— 她可以提议改自己的性格，但改不改由主人决定。
 * 只有 accepted 的条目会被注入 System Prompt，成为"她自己的调整"。
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { EvolutionNote } from './types.js';
import { DATA_DIR } from './paths.js';
import { logger } from './logger.js';

const MAX_NOTES = 500;

export class EvolutionStore {
  private notes: EvolutionNote[] = [];
  private filePath: string;

  constructor(filePath = path.join(DATA_DIR, 'evolution.json')) {
    this.filePath = path.resolve(filePath);
    this.load();
  }

  add(input: Omit<EvolutionNote, 'id' | 'at' | 'status'> & { at?: number }): EvolutionNote {
    const note: EvolutionNote = {
      id: randomUUID(),
      at: input.at ?? Date.now(),
      status: 'pending',
      ...input,
    };
    this.notes.push(note);
    if (this.notes.length > MAX_NOTES) this.notes = this.notes.slice(-MAX_NOTES);
    this.save();
    logger.info(`[evolution] 新草稿：${note.trait} → ${note.to.slice(0, 30)}`);
    return note;
  }

  list(limit = 100): EvolutionNote[] {
    return [...this.notes].sort((a, b) => b.at - a.at).slice(0, Math.max(1, limit));
  }

  decide(id: string, status: 'accepted' | 'rejected'): EvolutionNote | null {
    const note = this.notes.find((n) => n.id === id);
    if (!note) return null;
    note.status = status;
    note.decidedAt = Date.now();
    this.save();
    return note;
  }

  /** 已批准的调整，按时间顺序（注入提示词） */
  accepted(): EvolutionNote[] {
    return this.notes
      .filter((n) => n.status === 'accepted')
      .sort((a, b) => a.at - b.at)
      .slice(-20);
  }

  get pendingCount(): number {
    return this.notes.filter((n) => n.status === 'pending').length;
  }

  private load() {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf-8'));
      if (Array.isArray(raw)) this.notes = raw;
      logger.info(`[evolution] loaded ${this.notes.length} notes from ${this.filePath}`);
    } catch (e) {
      logger.error('[evolution] load failed', e);
      this.notes = [];
    }
  }

  private save() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.notes, null, 2), 'utf-8');
    } catch (e) {
      logger.error('[evolution] save failed', e);
    }
  }
}
