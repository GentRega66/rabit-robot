/**
 * 日志系统 — console + 环形 history buffer + WS 推送
 */

import { WebSocketServer } from 'ws';
import type { LogLevel } from './types.js';

export interface LogEntry {
  id: string;
  level: LogLevel;
  time: number;
  message: string;
  meta?: unknown;
}

/** 简易日志总线：写 stdout + 推送给所有 WebSocket 客户端（前端实时日志） */
class Logger {
  private wss: WebSocketServer | null = null;
  private history: LogEntry[] = [];
  private maxHistory = 500;
  private pid: string;

  constructor() {
    // 缓存一次 pid：主进程和 fork 出来的子进程各自独立 logger 实例
    this.pid = String(process.pid).padStart(5, ' ');
  }

  attach(wss: WebSocketServer) {
    this.wss = wss;
  }

  log(level: LogLevel, message: string, meta?: unknown) {
    const entry: LogEntry = {
      id: Math.random().toString(36).slice(2),
      level,
      time: Date.now(),
      message,
      meta,
    };
    this.history.push(entry);
    if (this.history.length > this.maxHistory) this.history.shift();

    const line = `[P${this.pid}] [${new Date(entry.time).toISOString()}] [${level.toUpperCase()}] ${message}`;
    if (level === 'error') console.error(line, meta ?? '');
    else if (level === 'warn') console.warn(line, meta ?? '');
    else console.log(line, meta ?? '');

    const payload = JSON.stringify({ type: 'log', data: entry });
    this.wss?.clients.forEach((c) => {
      if (c.readyState === c.OPEN) c.send(payload);
    });
  }

  getHistory(): LogEntry[] {
    return this.history.slice();
  }

  info(m: string, meta?: unknown) { this.log('info', m, meta); }
  warn(m: string, meta?: unknown) { this.log('warn', m, meta); }
  error(m: string, meta?: unknown) { this.log('error', m, meta); }
  debug(m: string, meta?: unknown) { this.log('debug', m, meta); }
}

export const logger = new Logger();
