/**
 * Token 用量统计 — 按 Provider / 模型 / 用途分桶
 */

import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './paths.js';
import { logger } from './logger.js';

/**
 * Token 用量统计
 *
 * 关键点：按「Provider + 模型 + 用途」分桶，绝不把不同模型加在一起。
 * 用途只区分协议层能明确知道的：对话 / 识图 / 向量 / 语音合成。
 * 数据按本地日期落盘到 data/usage.json，重启不丢。
 */
export type UsageKind = 'chat' | 'vision' | 'embedding' | 'tts' | 'image';

export interface UsageTotals {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  requests: number;
  /** 上游没有返回 usage 的请求数（避免把 0 当成真的 0 Token） */
  missingUsage: number;
  /** 语音合成按字符计费，单独记录，不混进 Token 总数 */
  chars: number;
}

export interface UsageBucket extends UsageTotals {
  providerId: string;
  providerName: string;
  protocol: string;
  model: string;
  kind: UsageKind;
  lastAt: number;
}

interface UsageFile {
  version: 1;
  days: Record<string, Record<string, UsageBucket>>;
}

export type UsageRange = 'today' | '7d' | '30d' | 'all';

export interface UsageRecordInput {
  providerId: string;
  providerName?: string;
  protocol?: string;
  model: string;
  kind: UsageKind;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  requests?: number;
  /** 上游是否返回了 usage；false 时计入 missingUsage */
  usageReturned?: boolean;
  missingUsage?: number;
  chars?: number;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function dateOf(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function today(): string {
  return dateOf(new Date());
}

function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return dateOf(d);
}

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

const FILE = path.join(DATA_DIR, 'usage.json');

const emptyFile = (): UsageFile => ({ version: 1, days: {} });

function load(): UsageFile {
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf-8'));
    if (raw?.version === 1 && raw.days && typeof raw.days === 'object') {
      return { version: 1, days: raw.days };
    }
  } catch {
    /* 首次运行或文件损坏，从空开始 */
  }
  return emptyFile();
}

let data: UsageFile = load();
let flushTimer: NodeJS.Timeout | null = null;

function persistNow() {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(data), 'utf-8');
  } catch (e: any) {
    logger.warn(`[usage] 写入失败: ${e?.message ?? e}`);
  }
}

function schedulePersist() {
  if (flushTimer) return;
  flushTimer = setTimeout(persistNow, 800);
  flushTimer.unref?.();
}

process.once('exit', persistNow);

function bucketKey(providerId: string, model: string, kind: UsageKind): string {
  return `${providerId}\u0000${model}\u0000${kind}`;
}

/** 记录一次上游调用（一次 HTTP 请求 = requests 1；工具调用可传多轮） */
export function recordUsage(input: UsageRecordInput) {
  const providerId = String(input.providerId || 'unknown');
  const model = String(input.model || 'unknown');
  const kind = input.kind;
  const day = today();
  const dayData = (data.days[day] ??= {});
  const key = bucketKey(providerId, model, kind);
  const inputTokens = num(input.inputTokens);
  const outputTokens = num(input.outputTokens);
  const totalTokens = num(input.totalTokens) || inputTokens + outputTokens;
  const requests = Math.max(1, Math.round(Number(input.requests) || 1));
  const missing = input.missingUsage ?? (input.usageReturned === false ? requests : 0);

  const b: UsageBucket = (dayData[key] ??= {
    providerId,
    providerName: input.providerName || providerId,
    protocol: input.protocol || '',
    model,
    kind,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    requests: 0,
    missingUsage: 0,
    chars: 0,
    lastAt: 0,
  });

  // Provider/模型改名后，后续记录以最新名称为准；历史桶不跨 Provider 合并
  if (input.providerName) b.providerName = input.providerName;
  if (input.protocol) b.protocol = input.protocol;

  b.inputTokens += inputTokens;
  b.outputTokens += outputTokens;
  b.totalTokens += totalTokens;
  b.requests += requests;
  b.missingUsage += Math.max(0, Math.round(missing));
  b.chars += Math.max(0, Math.round(Number(input.chars) || 0));
  b.lastAt = Date.now();
  schedulePersist();
}

interface Agg extends UsageTotals {
  lastAt: number;
}

function emptyAgg(): Agg {
  return {
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    requests: 0,
    missingUsage: 0,
    chars: 0,
    lastAt: 0,
  };
}

function addBucket(a: Agg, b: UsageBucket) {
  a.inputTokens += num(b.inputTokens);
  a.outputTokens += num(b.outputTokens);
  a.totalTokens += num(b.totalTokens);
  a.requests += num(b.requests);
  a.missingUsage += num(b.missingUsage);
  a.chars += num(b.chars);
  a.lastAt = Math.max(a.lastAt, Number(b.lastAt) || 0);
}

export interface UsageKindReport extends UsageTotals {
  kind: UsageKind;
}

export interface UsageModelReport {
  model: string;
  totals: UsageTotals;
  kinds: UsageKindReport[];
}

export interface UsageProviderReport {
  id: string;
  name: string;
  protocol: string;
  totals: UsageTotals;
  models: UsageModelReport[];
}

export interface UsageDayReport extends UsageTotals {
  date: string;
}

export interface UsageReport {
  range: UsageRange;
  generatedAt: number;
  /** 有数据的最早日期 */
  since: string | null;
  totals: UsageTotals;
  byKind: UsageKindReport[];
  providers: UsageProviderReport[];
  daily: UsageDayReport[];
}

const KIND_ORDER: UsageKind[] = ['chat', 'vision', 'embedding', 'tts', 'image'];

function cutoffOf(range: UsageRange): string | null {
  if (range === 'today') return today();
  if (range === '7d') return daysAgo(6);
  if (range === '30d') return daysAgo(29);
  return null;
}

function selectedDates(range: UsageRange): string[] {
  if (range === 'all') return Object.keys(data.days).sort();
  const count = range === 'today' ? 1 : range === '7d' ? 7 : 30;
  return Array.from({ length: count }, (_, i) => daysAgo(count - 1 - i));
}

export function usageReport(range: UsageRange = 'today'): UsageReport {
  const cutoff = cutoffOf(range);
  const dates = selectedDates(range);

  const providers = new Map<
    string,
    {
      id: string;
      name: string;
      protocol: string;
      totals: Agg;
      models: Map<string, { model: string; totals: Agg; kinds: Map<UsageKind, UsageBucket> }>;
    }
  >();
  const kindTotals = new Map<UsageKind, Agg>();
  const daily = new Map<string, Agg>();
  const totals = emptyAgg();

  for (const [date, buckets] of Object.entries(data.days)) {
    if (cutoff && date < cutoff) continue;
    for (const b of Object.values(buckets)) {
      addBucket(totals, b);

      const dayAgg = daily.get(date) ?? emptyAgg();
      addBucket(dayAgg, b);
      daily.set(date, dayAgg);

      const kindAgg = kindTotals.get(b.kind) ?? emptyAgg();
      addBucket(kindAgg, b);
      kindTotals.set(b.kind, kindAgg);

      const p = providers.get(b.providerId) ?? {
        id: b.providerId,
        name: b.providerName || b.providerId,
        protocol: b.protocol || '',
        totals: emptyAgg(),
        models: new Map(),
      };
      if (b.providerName) p.name = b.providerName;
      if (b.protocol) p.protocol = b.protocol;
      addBucket(p.totals, b);
      providers.set(b.providerId, p);

      const m = p.models.get(b.model) ?? { model: b.model, totals: emptyAgg(), kinds: new Map() };
      addBucket(m.totals, b);
      const prev = m.kinds.get(b.kind);
      m.kinds.set(b.kind, prev ? { ...prev, ...sumBuckets(prev, b) } : { ...b });
      p.models.set(b.model, m);
    }
  }

  // 按日期补零，方便前端画趋势
  const dailyList: UsageDayReport[] = dates.map((date) => ({
    date,
    ...(daily.get(date) ?? emptyAgg()),
  }));

  const providerList: UsageProviderReport[] = [...providers.values()]
    .sort((a, b) => b.totals.totalTokens - a.totals.totalTokens || b.totals.requests - a.totals.requests)
    .map((p) => ({
      id: p.id,
      name: p.name,
      protocol: p.protocol,
      totals: pickTotals(p.totals),
      models: [...p.models.values()]
        .sort((a, b) => b.totals.totalTokens - a.totals.totalTokens || b.totals.requests - a.totals.requests)
        .map((m) => ({
          model: m.model,
          totals: pickTotals(m.totals),
          kinds: KIND_ORDER.filter((k) => m.kinds.has(k)).map((k) => ({
            kind: k,
            ...pickTotals(m.kinds.get(k)!),
          })),
        })),
    }));

  const since = Object.keys(data.days).sort()[0] ?? null;

  return {
    range,
    generatedAt: Date.now(),
    since,
    totals: pickTotals(totals),
    byKind: KIND_ORDER.filter((k) => kindTotals.has(k)).map((k) => ({
      kind: k,
      ...pickTotals(kindTotals.get(k)!),
    })),
    providers: providerList,
    daily: dailyList,
  };
}

function sumBuckets(a: UsageBucket, b: UsageBucket): UsageBucket {
  return {
    ...a,
    inputTokens: num(a.inputTokens) + num(b.inputTokens),
    outputTokens: num(a.outputTokens) + num(b.outputTokens),
    totalTokens: num(a.totalTokens) + num(b.totalTokens),
    requests: num(a.requests) + num(b.requests),
    missingUsage: num(a.missingUsage) + num(b.missingUsage),
    chars: num(a.chars) + num(b.chars),
    lastAt: Math.max(Number(a.lastAt) || 0, Number(b.lastAt) || 0),
  };
}

function pickTotals(a: UsageTotals): UsageTotals {
  return {
    inputTokens: a.inputTokens,
    outputTokens: a.outputTokens,
    totalTokens: a.totalTokens,
    requests: a.requests,
    missingUsage: a.missingUsage,
    chars: a.chars,
  };
}
