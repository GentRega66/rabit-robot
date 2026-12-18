import { useCallback, useEffect, useState } from 'react';
import {
  fetchUsage,
  type UsageKind,
  type UsageRange,
  type UsageReport,
  type UsageTotals,
} from '../api';
import { Icon } from '../components/NavIcon';

const RANGES: { id: UsageRange; label: string }[] = [
  { id: 'today', label: '今日' },
  { id: '7d', label: '近 7 天' },
  { id: '30d', label: '近 30 天' },
  { id: 'all', label: '全部' },
];

const KIND_META: Record<UsageKind, { label: string; cls: string }> = {
  chat: { label: '对话', cls: 'bg-sky2-300/45 text-sky2-600' },
  vision: { label: '识图', cls: 'bg-sakura-300/45 text-sakura-500' },
  embedding: { label: '向量', cls: 'bg-cream-300/70 text-ink-800' },
  tts: { label: '语音', cls: 'bg-amber-100 text-amber-700' },
  image: { label: '生图', cls: 'bg-violet-300/45 text-violet-600' },
};

function fmt(n: number): string {
  return (Number(n) || 0).toLocaleString('zh-CN');
}

function compact(n: number): string {
  const x = Number(n) || 0;
  if (x >= 1_000_000_000) return `${(x / 1_000_000_000).toFixed(1)}B`;
  if (x >= 1_000_000) return `${(x / 1_000_000).toFixed(1)}M`;
  if (x >= 10_000) return `${(x / 1_000).toFixed(1)}K`;
  return fmt(x);
}

function hasAnyUsage(t: UsageTotals): boolean {
  return t.totalTokens > 0 || t.requests > 0 || t.chars > 0;
}

export default function Usage() {
  const [range, setRange] = useState<UsageRange>('today');
  const [data, setData] = useState<UsageReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(
    async (showLoading = true) => {
      if (showLoading) setLoading(true);
      try {
        const r = await fetchUsage(range);
        setData(r);
        setError('');
      } catch (e: any) {
        setError(e?.message ?? String(e));
      } finally {
        setLoading(false);
      }
    },
    [range],
  );

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(false), 30_000);
    return () => clearInterval(timer);
  }, [load]);

  const totals = data?.totals;
  const hasData = !!data && data.providers.length > 0;
  const dailyMax = Math.max(1, ...(data?.daily.map((d) => d.totalTokens) ?? [0]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-ink-900 inline-flex items-center gap-2">
            <Icon name="chart" />
            Token 用量
          </h2>
          <p className="text-sm text-ink-800/60">
            按 Provider、模型、用途分开统计，不会把不同模型加在一起
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="glass rounded-2xl p-1 flex gap-1">
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRange(r.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium transition ${
                  range === r.id
                    ? 'bg-gradient-to-r from-sakura-400 to-sky2-500 text-white shadow-soft'
                    : 'text-ink-800/65 hover:bg-white/70'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn-ghost !px-3 !py-2 text-xs"
            onClick={() => void load()}
            title="刷新"
          >
            <Icon name="refresh" size={16} />
            刷新
          </button>
        </div>
      </div>

      {error && (
        <div className="glass rounded-2xl p-4 text-sm text-red-600 bg-red-50/70">加载失败：{error}</div>
      )}

      {/* 汇总卡片 */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <SummaryCard icon="chart" label="总 Tokens" value={totals ? fmt(totals.totalTokens) : '—'} accent="from-sakura-300 to-sky2-300" />
        <SummaryCard icon="cpu" label="输入 Tokens" value={totals ? fmt(totals.inputTokens) : '—'} accent="from-sky2-300 to-cream-200" />
        <SummaryCard icon="sparkles" label="输出 Tokens" value={totals ? fmt(totals.outputTokens) : '—'} accent="from-sakura-300 to-cream-200" />
        <SummaryCard icon="bubble" label="请求次数" value={totals ? fmt(totals.requests) : '—'} accent="from-cream-200 to-sky2-300" />
      </div>

      {/* 用途拆分 */}
      {data && data.byKind.length > 0 && (
        <div className="glass rounded-2xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-ink-900 inline-flex items-center gap-1.5">
              <Icon name="sliders" size={18} />
              按用途拆分
            </h3>
            <span className="text-xs text-ink-800/50">
              {data.since ? `最早记录 ${data.since}` : '暂无数据'}
            </span>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {data.byKind.map((k) => (
              <div key={k.kind} className="rounded-xl bg-white/55 border border-white/70 px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className={`chip ${KIND_META[k.kind].cls}`}>{KIND_META[k.kind].label}</span>
                  <span className="text-sm font-semibold text-ink-900">
                    {k.kind === 'tts' ? `${fmt(k.chars)} 字` : fmt(k.totalTokens)}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-ink-800/55">
                  {k.kind === 'tts'
                    ? `${fmt(k.requests)} 次${k.totalTokens ? ` · ${fmt(k.totalTokens)} tokens` : ' · 按字符计费'}`
                    : `入 ${fmt(k.inputTokens)} · 出 ${fmt(k.outputTokens)} · ${fmt(k.requests)} 次`}
                </div>
                {k.missingUsage > 0 && (
                  <div className="mt-1 text-[10px] text-amber-600">
                    {fmt(k.missingUsage)} 次上游未返回 usage
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 每日趋势 */}
      {data && range !== 'today' && data.daily.some((d) => d.requests > 0) && (
        <div className="glass rounded-2xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-ink-900 inline-flex items-center gap-1.5">
              <Icon name="chart" size={18} />
              每日趋势
            </h3>
            <span className="text-xs text-ink-800/50">悬停查看当天明细</span>
          </div>
          <div className="flex items-end gap-1 h-40">
            {data.daily.map((d) => {
              const h = d.totalTokens > 0 ? Math.max(3, Math.round((d.totalTokens / dailyMax) * 100)) : 2;
              const labelEvery = Math.max(1, Math.ceil(data.daily.length / 10));
              const showLabel = data.daily.indexOf(d) % labelEvery === 0;
              return (
                <div
                  key={d.date}
                  className="flex-1 min-w-0 flex flex-col items-center justify-end gap-1 h-full"
                  title={`${d.date} · ${fmt(d.totalTokens)} tokens · ${fmt(d.requests)} 次请求`}
                >
                  <div
                    className={`w-full rounded-t-lg ${
                      d.totalTokens > 0
                        ? 'bg-gradient-to-t from-sakura-300 to-sky2-400'
                        : 'bg-white/50'
                    }`}
                    style={{ height: `${h}%` }}
                  />
                  {showLabel && (
                    <span className="text-[9px] text-ink-800/45 whitespace-nowrap">{d.date.slice(5)}</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 分 Provider / 模型明细 */}
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-ink-900 inline-flex items-center gap-1.5">
          <Icon name="db" size={18} />
          分模型明细
        </h3>
        {data && (
          <span className="text-xs text-ink-800/50">
            更新于 {new Date(data.generatedAt).toLocaleTimeString()}
          </span>
        )}
      </div>

      {loading && !data && <div className="glass rounded-2xl p-8 text-center text-sm text-ink-800/50">统计加载中…</div>}

      {!loading && !hasData && (
        <div className="glass rounded-2xl p-10 text-center">
          <div className="text-sakura-400 flex justify-center mb-3"><Icon name="chart" size={40} /></div>
          <div className="text-sm font-medium text-ink-900">这个时间段还没有调用记录</div>
          <p className="mt-1 text-xs text-ink-800/55">
            统计从本版本上线后开始记录，历史调用不会补记。聊天、识图、记忆向量和语音合成都会计入。
          </p>
        </div>
      )}

      {hasData && (
        <div className="space-y-4">
          {data!.providers.map((p) => (
            <div key={p.id} className="glass rounded-2xl p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold text-ink-900 truncate">{p.name}</div>
                  <div className="mt-0.5 text-[11px] text-ink-800/50 truncate">
                    {p.id}
                    {p.protocol ? ` · ${p.protocol}` : ''}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-lg font-bold text-ink-900">{compact(p.totals.totalTokens)}</div>
                  <div className="text-[11px] text-ink-800/50">
                    tokens · {fmt(p.totals.requests)} 次请求
                    {p.totals.chars > 0 ? ` · ${fmt(p.totals.chars)} 字语音` : ''}
                  </div>
                </div>
              </div>

              <div className="mt-3 space-y-2">
                {p.models.map((m) => (
                  <div key={m.model} className="rounded-xl bg-white/50 border border-white/70 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-medium text-ink-900 break-all">{m.model}</span>
                      <span className="text-xs text-ink-800/60">
                        {m.totals.totalTokens > 0
                          ? `${fmt(m.totals.totalTokens)} tokens`
                          : m.totals.chars > 0
                            ? `${fmt(m.totals.chars)} 字语音`
                            : `${fmt(m.totals.requests)} 次请求`}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                      {m.kinds.map((k) => (
                        <div key={k.kind} className="rounded-lg bg-white/60 px-2.5 py-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className={`chip ${KIND_META[k.kind].cls}`}>{KIND_META[k.kind].label}</span>
                            <span className="text-xs font-semibold text-ink-900">
                              {k.kind === 'tts' ? `${fmt(k.chars)} 字` : fmt(k.totalTokens)}
                            </span>
                          </div>
                          <div className="mt-1 text-[10px] text-ink-800/55">
                            {k.kind === 'tts'
                              ? `${fmt(k.requests)} 次${k.totalTokens ? ` · ${fmt(k.totalTokens)} tokens` : ''}`
                              : `入 ${fmt(k.inputTokens)} · 出 ${fmt(k.outputTokens)} · ${fmt(k.requests)} 次`}
                          </div>
                          {k.missingUsage > 0 && (
                            <div className="mt-0.5 text-[10px] text-amber-600">
                              {fmt(k.missingUsage)} 次未返回 usage
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {hasData && !hasAnyUsage(data!.totals) && (
        <div className="text-center text-xs text-ink-800/45">该时间段只有请求记录，上游没有返回 Token 数。</div>
      )}

      <p className="text-[11px] leading-relaxed text-ink-800/45">
        说明：Token 总数只汇总上游返回的 usage；未返回 usage 的调用会计入「未返回」次数，不会用字数估算。
        语音合成按字符单独统计，不混进 Token；MiMo 如果返回 usage，也会记在该模型下。不同 Provider 即使模型同名也分开显示。
      </p>
    </div>
  );
}

function SummaryCard({
  icon,
  label,
  value,
  accent,
}: {
  icon: 'chart' | 'cpu' | 'sparkles' | 'bubble';
  label: string;
  value: string;
  accent: string;
}) {
  return (
    <div className="glass rounded-2xl p-5 relative overflow-hidden">
      <div className={`absolute -top-8 -right-8 w-28 h-28 rounded-full bg-gradient-to-br ${accent} opacity-40 blur-2xl`} />
      <div className="mb-1 text-sakura-500"><Icon name={icon} /></div>
      <div className="text-xs text-ink-800/60">{label}</div>
      <div className="mt-1 text-lg font-bold text-ink-900 truncate">{value}</div>
    </div>
  );
}
