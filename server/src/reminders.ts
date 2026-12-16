/**
 * ReminderService — 聊天里建提醒，到点主动发到群里或私聊
 */

import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './paths.js';
import { tryAcquire } from './group-dedup.js';
import { logger } from './logger.js';
import type { ToolSpec } from './llm-provider.js';

/**
 * 定时提醒：模型在聊天里通过 create_reminder 工具创建，
 * 到点后由定时器触发，用大模型按人格生成提醒文案并主动发送。
 */

export type RepeatMode = 'once' | 'daily' | 'workdays' | 'weekends';

export interface Reminder {
  id: string;
  /** 会话 key（QQ 群 = group_openid，频道 = guild/channel） */
  sessionKey: string;
  /** 实际发送目标（group_openid 或 channel_id） */
  target: string;
  /** 群名 / 频道名，便于控制台展示 */
  sessionName: string;
  /** 创建者 */
  userId: string;
  userName: string;
  /** 提醒什么事 */
  content: string;
  /** HH:mm（24 小时制） */
  time: string;
  repeat: RepeatMode;
  /** once 模式的目标日期 YYYY-MM-DD */
  date?: string;
  /** 下次触发时间戳（ms） */
  nextRunAt: number;
  createdAt: number;
  lastSentAt?: number;
  sentCount: number;
  failCount: number;
  enabled: boolean;
  /** 该群没有主动消息权限，发送连续失败后置位 */
  blocked?: boolean;
}

export interface ReminderSession {
  key: string;
  target: string;
  name: string;
  userId: string;
  userName: string;
}

export interface ReminderDeps {
  /** 主动发送，返回是否成功 */
  send: (target: string, content: string) => Promise<boolean>;
  /** 用大模型生成提醒文案（失败时由调用方给兜底文案） */
  generate: (r: Reminder) => Promise<string>;
}

const REPEAT_LABEL: Record<RepeatMode, string> = {
  once: '仅一次',
  daily: '每天',
  workdays: '每个工作日',
  weekends: '每周末',
};

/** 错过的提醒超过这个时长就不再补发，直接跳到下一次 */
const MAX_LATE_MS = 30 * 60 * 1000;

function parseTime(time: string): { hh: number; mm: number } | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((time ?? '').trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return { hh, mm };
}

function ymd(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * 计算下一次触发时间；返回 null 表示不会再触发（例如 once 已经过期）
 */
export function nextOccurrence(
  time: string,
  repeat: RepeatMode,
  date: string | undefined,
  from: Date,
): number | null {
  const t = parseTime(time);
  if (!t) return null;

  if (repeat === 'once') {
    const day = date ? new Date(`${date}T00:00:00`) : null;
    if (day && !Number.isNaN(day.getTime())) {
      const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), t.hh, t.mm, 0, 0);
      return at.getTime() > from.getTime() ? at.getTime() : null;
    }
    // 没给日期：今天这个点还没过就今天，否则明天
    const today = new Date(from.getFullYear(), from.getMonth(), from.getDate(), t.hh, t.mm, 0, 0);
    if (today.getTime() > from.getTime()) return today.getTime();
    return new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1, t.hh, t.mm, 0, 0).getTime();
  }

  // 最多往后找 14 天足够覆盖 workdays / weekends
  for (let i = 0; i <= 14; i++) {
    const at = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i, t.hh, t.mm, 0, 0);
    if (at.getTime() <= from.getTime()) continue;
    const day = at.getDay();
    if (repeat === 'daily') return at.getTime();
    if (repeat === 'workdays' && day >= 1 && day <= 5) return at.getTime();
    if (repeat === 'weekends' && (day === 0 || day === 6)) return at.getTime();
  }
  return null;
}

export class ReminderService {
  private file: string;
  private items: Reminder[] = [];
  private deps?: ReminderDeps;
  private timer?: NodeJS.Timeout;
  private ticking = false;

  constructor(file = path.resolve(DATA_DIR, 'reminders.json')) {
    this.file = file;
    this.load();
  }

  // ---------- 持久化 ----------

  private load() {
    try {
      if (!fs.existsSync(this.file)) {
        this.items = [];
        return;
      }
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf-8'));
      const list: any[] = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
      this.items = list.filter(
        (r) => r && typeof r === 'object' && typeof r.id === 'string' && typeof r.target === 'string',
      ) as Reminder[];
      logger.info(`[reminders] loaded ${this.items.length} 条定时提醒`);
    } catch (e) {
      logger.error('[reminders] load failed', e);
      this.items = [];
    }
  }

  private persist() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.items, null, 2), 'utf-8');
    } catch (e) {
      logger.error('[reminders] persist failed', e);
    }
  }

  reload() {
    this.load();
  }

  // ---------- CRUD ----------

  list(): Reminder[] {
    return [...this.items].sort((a, b) => a.nextRunAt - b.nextRunAt);
  }

  get(id: string): Reminder | undefined {
    return this.items.find((r) => r.id === id);
  }

  create(input: {
    content: string;
    time: string;
    repeat?: RepeatMode;
    date?: string;
    sessionKey?: string;
    target: string;
    sessionName?: string;
    userId?: string;
    userName?: string;
  }): Reminder {
    const repeat: RepeatMode = input.repeat ?? 'once';
    const content = String(input.content ?? '').trim();
    if (!content) throw new Error('提醒内容不能为空');
    if (!parseTime(input.time)) throw new Error('时间格式应为 HH:mm，例如 18:28');
    if (!input.target) throw new Error('缺少发送目标');

    const now = new Date();
    const nextRunAt = nextOccurrence(input.time, repeat, input.date, now);
    if (!nextRunAt) throw new Error(repeat === 'once' ? '这个时间已经过去了' : '无法计算下次触发时间');

    // 去重：同一个群 + 同一时刻 + 同一条内容 已有启用的提醒时，直接复用，不再新建。
    // 否则模型在聊天里被反复要求「提醒我打卡」会重复创建多条，到点一起刷屏。
    const dup = this.items.find(
      (x) =>
        x.enabled &&
        x.target === input.target &&
        x.time === input.time &&
        x.repeat === repeat &&
        x.content.replace(/\s+/g, '') === content.replace(/\s+/g, ''),
    );
    if (dup) {
      logger.info(`[reminders] 重复提醒已存在，跳过新建：「${content}」${input.time}`);
      return dup;
    }

    const r: Reminder = {
      id: `rm_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      sessionKey: input.sessionKey ?? input.target,
      target: input.target,
      sessionName: input.sessionName ?? '',
      userId: input.userId ?? '',
      userName: input.userName ?? '你',
      content,
      time: input.time,
      repeat,
      date: repeat === 'once' ? input.date ?? ymd(new Date(nextRunAt)) : undefined,
      nextRunAt,
      createdAt: Date.now(),
      sentCount: 0,
      failCount: 0,
      enabled: true,
    };
    this.items.push(r);
    this.persist();
    logger.info(
      `[reminders] 新建：${REPEAT_LABEL[repeat]} ${r.time} 「${r.content}」→ ${r.target.slice(0, 8)}…`,
    );
    return r;
  }

  remove(id: string): boolean {
    const before = this.items.length;
    this.items = this.items.filter((r) => r.id !== id);
    if (this.items.length === before) return false;
    this.persist();
    return true;
  }

  setEnabled(id: string, enabled: boolean): Reminder | undefined {
    const r = this.get(id);
    if (!r) return undefined;
    r.enabled = enabled;
    if (enabled) {
      const next = nextOccurrence(r.time, r.repeat, r.date, new Date());
      if (next) r.nextRunAt = next;
      r.failCount = 0;
      r.blocked = false;
    }
    this.persist();
    return r;
  }

  /** 控制台「试发」：立刻发一条，不影响原有排期 */
  async test(id: string): Promise<{ ok: boolean; text?: string; error?: string }> {
    const r = this.get(id);
    if (!r) return { ok: false, error: '提醒不存在' };
    if (!this.deps) return { ok: false, error: '提醒服务未启动' };
    const text = await this.deps.generate(r);
    const ok = await this.deps.send(r.target, text);
    return ok ? { ok: true, text } : { ok: false, text, error: '发送失败（可能该群未开通主动消息权限）' };
  }

  // ---------- 调度 ----------

  start(deps: ReminderDeps) {
    this.deps = deps;
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), 20_000);
    this.timer.unref?.();
    logger.info(`[reminders] 调度器已启动，共 ${this.items.filter((r) => r.enabled).length} 条启用中`);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    logger.info('[reminders] 调度器已停止');
  }

  private async tick() {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const now = Date.now();
      const due = this.items.filter((r) => r.enabled && !r.blocked && r.nextRunAt <= now);
      // 同群 + 同一时刻只发一条：提醒配置里如果同一件事被存了多条（历史重复创建），
      // 到点会一次性刷出好几条消息。这里按「群 + 时间点」去重，只让第一条真正发送，
      // 其余的直接推进到下一次，避免刷屏。
      const seenSlots = new Set<string>();
      for (const r of due) {
        const slot = `${r.target}:${r.time}`;
        if (seenSlots.has(slot)) {
          logger.info(`[reminders] 同群同时刻重复提醒，跳过「${r.content}」`);
          this.advance(r, new Date(now));
          continue;
        }
        seenSlots.add(slot);
        await this.fire(r, now);
      }
      if (due.length) this.persist();
    } catch (e) {
      logger.error('[reminders] tick 失败', e);
    } finally {
      this.ticking = false;
    }
  }

  private async fire(r: Reminder, now: number) {
    const late = now - r.nextRunAt;
    if (late > MAX_LATE_MS) {
      logger.warn(`[reminders] 错过 ${Math.round(late / 60000)} 分钟，跳过「${r.content}」`);
      this.advance(r, new Date(now));
      return;
    }
    if (!this.deps) return;

    // 跨 engine 去重：两个机器人如果在同一个群各配了同一时刻的提醒，
    // 只让最先触发的那一个发出去。
    // ⚠️ 不能用 r.id 当 key —— 两个 bot 的 reminder id 完全不同，永远撞不上；
    // 用「时间点 + 日期」做 key，同一时刻全局只允许一条提醒发出。
    const dayKey = new Date(now).toISOString().slice(0, 10);
    if (!tryAcquire('reminder', `${r.time}:${dayKey}`, 30_000)) {
      logger.info(`[reminders] 去重跳过（另一个机器人刚发过同时间提醒）「${r.content}」`);
      this.advance(r, new Date(now));
      return;
    }

    let text = '';
    try {
      text = await this.deps.generate(r);
    } catch (e) {
      logger.warn('[reminders] 生成文案失败，用兜底文案', e);
    }
    if (!text) text = `⏰ ${r.userName}，${r.content} 的时间到啦。`;

    const ok = await this.deps.send(r.target, text);
    if (ok) {
      r.lastSentAt = Date.now();
      r.sentCount += 1;
      r.failCount = 0;
      logger.info(`[reminders] ✅ 已提醒「${r.content}」→ ${r.target.slice(0, 8)}…`);
      this.advance(r, new Date());
    } else {
      r.failCount += 1;
      if (r.failCount >= 3) {
        r.enabled = false;
        r.blocked = true;
        logger.warn(
          `[reminders] 「${r.content}」连续 3 次发送失败，已停用。` +
            'QQ 群需要「主动消息」权限才能定时提醒。',
        );
      } else {
        // 5 分钟后重试
        r.nextRunAt = Date.now() + 5 * 60_000;
      }
    }
  }

  private advance(r: Reminder, from: Date) {
    if (r.repeat === 'once') {
      r.enabled = false;
      return;
    }
    const next = nextOccurrence(r.time, r.repeat, r.date, from);
    if (next) r.nextRunAt = next;
    else r.enabled = false;
  }

  // ---------- 模型工具 ----------

  /**
   * 为当前这条消息生成工具集合。
   * 每次消息动态创建，工具内部绑定会话与发言人，模型不用自己填群 id。
   */
  buildTools(session: ReminderSession): {
    toolInfos: ToolSpec[];
    has(name: string): boolean;
    call(name: string, args: any): Promise<unknown>;
  } {
    const toolInfos: ToolSpec[] = [
      {
        name: 'create_reminder',
        description:
          '当用户希望你在未来某个时间提醒他做某件事时调用。例如「18:28 提醒我下班打卡」。' +
          '如果用户说到「工作日/上班日」就用 workdays；说「每天」用 daily；只有这一次就用 once 并尽量补上 date。',
        parameters: {
          type: 'object',
          properties: {
            content: { type: 'string', description: '要提醒的事情，简短一句话，例如「下班打卡」' },
            time: { type: 'string', description: '24 小时制时间，格式 HH:mm，例如 18:28' },
            repeat: {
              type: 'string',
              enum: ['once', 'daily', 'workdays', 'weekends'],
              description: '重复方式：once 仅一次 / daily 每天 / workdays 每个工作日 / weekends 周末',
            },
            date: { type: 'string', description: 'once 模式下的日期 YYYY-MM-DD；没给就按今天或明天算' },
          },
          required: ['content', 'time'],
        },
      },
      {
        name: 'list_reminders',
        description: '列出当前会话里还没到点的定时提醒，用于回答「我有哪些提醒」。',
        parameters: { type: 'object', properties: {} },
      },
      {
        name: 'cancel_reminder',
        description: '取消当前会话里的定时提醒，按内容关键词匹配。用户说「取消下班打卡的提醒」时调用。',
        parameters: {
          type: 'object',
          properties: {
            keyword: { type: 'string', description: '提醒内容里的关键词，例如「打卡」' },
          },
          required: ['keyword'],
        },
      },
    ];

    const names = new Set(toolInfos.map((t) => t.name));

    return {
      toolInfos,
      has: (name: string) => names.has(name),
      call: async (name: string, args: any) => {
        if (name === 'create_reminder') {
          try {
            const r = this.create({
              content: args?.content,
              time: args?.time,
              repeat: (args?.repeat as RepeatMode) ?? 'once',
              date: args?.date,
              sessionKey: session.key,
              target: session.target,
              sessionName: session.name,
              userId: session.userId,
              userName: session.userName,
            });
            const when = `${REPEAT_LABEL[r.repeat]} ${r.time}`;
            return `已创建提醒：${when}「${r.content}」，下次触发 ${new Date(r.nextRunAt).toLocaleString('zh-CN')}。回复用户时简短确认这个时间即可。`;
          } catch (e: any) {
            return `创建失败：${e?.message ?? e}。请向用户确认时间格式（HH:mm）后重试。`;
          }
        }
        if (name === 'list_reminders') {
          const mine = this.items
            .filter((r) => r.enabled && r.sessionKey === session.key && r.nextRunAt > Date.now())
            .sort((a, b) => a.nextRunAt - b.nextRunAt)
            .slice(0, 10);
          if (!mine.length) return '当前会话没有未到点的提醒。';
          return mine
            .map((r, i) => `${i + 1}. ${REPEAT_LABEL[r.repeat]} ${r.time}「${r.content}」`)
            .join('\n');
        }
        if (name === 'cancel_reminder') {
          const kw = String(args?.keyword ?? '').trim();
          if (!kw) return '缺少关键词，请向用户确认要取消哪条提醒。';
          const hit = this.items.find(
            (r) => r.enabled && r.sessionKey === session.key && r.content.includes(kw),
          );
          if (!hit) return `没找到包含「${kw}」的提醒。`;
          this.remove(hit.id);
          return `已取消提醒：「${hit.content}」（${REPEAT_LABEL[hit.repeat]} ${hit.time}）。`;
        }
        return `未知工具：${name}`;
      },
    };
  }
}
