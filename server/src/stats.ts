/**
 * StatsStore — 今日 @ 次数 / 回复条数（落盘）
 */

import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './paths.js';

/**
 * 每日统计（落盘，重启不丢）
 *
 * 只记两件事：今天被 @ 了多少次、今天回了多少条。
 * 日期用本地时区的 YYYY-MM-DD，跨天第一次读写时自动归零。
 */
interface StatsFile {
  date: string;
  atMessages: number;
  replies: number;
}

export interface DailyStats {
  date: string;
  atMessages: number;
  replies: number;
}

function today(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export class StatsStore {
  private file = path.join(DATA_DIR, 'stats.json');
  private data: StatsFile;

  constructor() {
    this.data = this.load();
  }

  private load(): StatsFile {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf-8'));
      if (raw && typeof raw.date === 'string') {
        return {
          date: raw.date,
          atMessages: Number(raw.atMessages) || 0,
          replies: Number(raw.replies) || 0,
        };
      }
    } catch {
      /* 文件不存在或损坏，从零开始 */
    }
    return { date: today(), atMessages: 0, replies: 0 };
  }

  /** 跨天归零（在每次读写前调用，避免依赖定时器） */
  private rollover() {
    const t = today();
    if (this.data.date !== t) {
      this.data = { date: t, atMessages: 0, replies: 0 };
      this.persist();
    }
  }

  private persist() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.data), 'utf-8');
    } catch {
      /* 统计写失败不影响主流程 */
    }
  }

  incAt() {
    this.rollover();
    this.data.atMessages += 1;
    this.persist();
  }

  incReply() {
    this.rollover();
    this.data.replies += 1;
    this.persist();
  }

  snapshot(): DailyStats {
    this.rollover();
    return { ...this.data };
  }
}
