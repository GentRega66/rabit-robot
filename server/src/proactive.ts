/**
 * 主动搭话 —— 参考 AstrBot 的主动消息插件
 *
 * 定时扫一遍"最近活跃过"的会话：群里安静够久、距机器人上次说话有冷却、
 * 处于免打扰时段之外、按概率抽中，就让模型基于最近的聊天记录主动说一两句。
 * 每个会话每天有次数上限，避免刷屏。
 */
import type { BotConfig, ChatMessage } from './types.js';
import { getActiveProvider } from './config.js';
import { chat } from './llm-provider.js';
import { sanitizeReply } from './adapters.js';
import { tryAcquire } from './group-dedup.js';
import { logger } from './logger.js';

/** 只对最近 8 小时内有人说过话的会话主动搭话 */
const ACTIVE_WINDOW_MS = 8 * 3_600_000;

export interface ProactiveDeps {
  send(target: string, content: string): Promise<boolean>;
  buildSystemPrompt(key: string, transcript: string): string;
}

interface Track {
  key: string;
  target: string;
  lastUserAt: number;
  lastBotAt: number;
  lastProactiveAt: number;
  day: string;
  countToday: number;
  /** 发送失败（通常是该群没有主动消息权限）后不再重试 */
  blocked?: boolean;
  recent: { username: string; content: string }[];
}

export class ProactiveChatter {
  private sessions = new Map<string, Track>();
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private getConfig: () => BotConfig,
    private deps: ProactiveDeps,
  ) {}

  /** 收到用户消息：更新活跃时间与最近上下文 */
  noteUserMessage(msg: ChatMessage, key: string) {
    const target = msg.groupOpenid || msg.channelId || msg.guildId;
    if (!key || !target) return;

    let t = this.sessions.get(key);
    if (!t) {
      t = { key, target, lastUserAt: 0, lastBotAt: 0, lastProactiveAt: 0, day: todayKey(), countToday: 0, recent: [] };
      this.sessions.set(key, t);
    }
    t.target = target;
    t.lastUserAt = Date.now();
    t.recent.push({ username: msg.username, content: msg.content.slice(0, 120) });
    while (t.recent.length > 12) t.recent.shift();
  }

  /** 机器人回过话：重置冷却计时 */
  noteBotReply(key: string) {
    const t = this.sessions.get(key);
    if (t) t.lastBotAt = Date.now();
  }

  start() {
    this.stop();
    const cfg = this.getConfig().proactive;
    if (!cfg?.enabled) {
      logger.info('[proactive] 未启用');
      return;
    }
    this.timer = setInterval(() => void this.tick(), cfg.checkIntervalMinutes * 60_000);
    this.timer.unref?.();
    logger.info(`[proactive] 已启用：每 ${cfg.checkIntervalMinutes} 分钟检查一次，安静 ${cfg.minIdleMinutes} 分钟后可能搭话`);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  private async tick() {
    if (this.running) return;
    const cfg = this.getConfig();
    const p = cfg.proactive;
    if (!p?.enabled) return;

    const hour = new Date().getHours();
    if (hour < p.awakeStart || hour >= p.awakeEnd) return;

    const provider = getActiveProvider(cfg);
    if (!provider?.apiKey || !cfg.activeLLM.modelId) return;

    this.running = true;
    try {
      for (const t of this.sessions.values()) {
        const today = todayKey();
        if (t.day !== today) {
          t.day = today;
          t.countToday = 0;
        }

        const now = Date.now();
        if (t.blocked) continue;
        if (t.countToday >= p.maxPerDay) continue;
        if (now - t.lastUserAt < p.minIdleMinutes * 60_000) continue;
        if (now - t.lastUserAt > ACTIVE_WINDOW_MS) continue;
        if (now - Math.max(t.lastBotAt, t.lastProactiveAt) < p.cooldownMinutes * 60_000) continue;
        if (t.recent.length < 2) continue;
        if (Math.random() > p.probability) continue;

        await this.generate(cfg, t);
      }
    } finally {
      this.running = false;
    }
  }

  private async generate(cfg: BotConfig, t: Track) {
    const transcript = t.recent.map((r) => `[${r.username}] ${r.content}`).join('\n');
    try {
      const raw = await chat(getActiveProvider(cfg)!, {
        model: cfg.activeLLM.modelId,
        messages: [
          { role: 'system', content: this.deps.buildSystemPrompt(t.key, transcript) },
          { role: 'user', content: '（群里安静了一会儿，你想说点什么就说）' },
        ],
        max_tokens: 150,
        temperature: 1.0,
      });
      const content = sanitizeReply(raw);
      if (!content) return;

      // 跨 engine 去重：同一个群同一次主动搭话窗口只让一个机器人发
      if (!tryAcquire(t.key, 'proactive', 30_000)) {
        logger.info(`[proactive] 去重跳过（另一个机器人刚搭过话）${t.key.slice(0, 10)}…`);
        return;
      }

      const ok = await this.deps.send(t.target, content);
      if (!ok) {
        // 没有主动消息权限时，这个会话后续不再尝试，避免每 10 分钟报一次错
        t.blocked = true;
        logger.warn(`[proactive] ${t.key.slice(0, 10)}… 无法主动发消息（可能该群未开通主动消息权限），已停止对该会话搭话`);
        return;
      }
      t.lastProactiveAt = Date.now();
      t.countToday++;
      logger.info(`[proactive] 主动搭话 → ${t.key.slice(0, 10)}…: ${content.slice(0, 50)}`);
    } catch (e: any) {
      logger.warn('[proactive] 生成失败（不影响主流程）', e?.message ?? e);
    }
  }
}

function todayKey(): string {
  return new Date().toDateString();
}
