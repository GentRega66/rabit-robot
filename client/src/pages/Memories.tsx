import { useEffect, useState } from 'react';
import { api, type Mem0Memory } from '../api';
import { Icon } from '../components/NavIcon';

type Mode = 'ping' | 'list' | 'search';

export default function Memories() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [ping, setPing] = useState<{ ok: boolean; message: string } | null>(null);
  const [mode, setMode] = useState<Mode>('list');
  const [results, setResults] = useState<Mem0Memory[]>([]);
  const [loading, setLoading] = useState(false);

  const [scope, setScope] = useState<'all' | 'user' | 'group'>('all');
  const [userId, setUserId] = useState('');
  const [agentId, setAgentId] = useState('');
  const [query, setQuery] = useState('');

  // 分页（仅「列出全部」模式）
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    api<any>('/api/config').then((c) => setEnabled(c.mem0?.enabled)).catch(() => setEnabled(false));
    void runList(1);
  }, []);

  const runPing = async () => {
    setMode('ping');
    const r = await api<{ ok: boolean; message: string }>('/api/mem0/ping').catch(() => ({ ok: false, message: '请求失败' }));
    setPing(r);
  };

  const runList = async (targetPage = 1, size = pageSize) => {
    setMode('list');
    setLoading(true);
    const params = new URLSearchParams();
    if (scope === 'user' && userId) params.set('user_id', userId);
    if (scope === 'group' && agentId) params.set('agent_id', agentId);
    params.set('page', String(targetPage));
    params.set('pageSize', String(size));
    const r = await api<{ items: Mem0Memory[]; total: number }>(`/api/mem0?${params}`).catch(() => ({ items: [], total: 0 }));
    setResults(r.items ?? []);
    setTotal(r.total ?? 0);
    setPageSize(size);
    setPage(targetPage);
    setLoading(false);
  };

  const runSearch = async () => {
    setMode('search');
    setLoading(true);
    const r = await api<{ ok: boolean; results: Mem0Memory[] }>('/api/mem0/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        query,
        userId: scope !== 'group' ? userId || undefined : undefined,
        agentId: scope !== 'user' ? agentId || undefined : undefined,
      }),
    }).catch(() => ({ ok: false, results: [] }));
    setResults(r.results);
    setTotal(r.results?.length ?? 0);
    setLoading(false);
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const clearAll = async () => {
    const msg = scope === 'all'
      ? '⚠ 确定清空全部记忆？这个操作无法恢复！'
      : `⚠ 确定清空 ${scope === 'user' ? `用户 ${userId}` : `群 ${agentId}`} 的全部记忆？`;
    if (!confirm(msg)) return;
    const params = new URLSearchParams();
    if (scope === 'user' && userId) params.set('user_id', userId);
    if (scope === 'group' && agentId) params.set('agent_id', agentId);
    const r = await api<{ ok: boolean }>(`/api/mem0?${params}`, { method: 'DELETE' }).catch(() => ({ ok: false }));
    if (r.ok) { alert('已清空 ✨'); runList(1); }
  };

  return (
    <div className="flex flex-col h-full min-h-0 gap-4">
      <div className="flex items-center justify-between flex-wrap gap-3 shrink-0">
        <div>
          <h2 className="text-xl font-bold text-ink-900 inline-flex items-center gap-2">
            <Icon name="memories" />
            记忆管理（Mem0）
          </h2>
          <p className="text-sm text-ink-800/60">
            让机器人跨群跨用户记住事情。去「配置 → 记忆」填好 API Key 就会自动存储。
          </p>
        </div>
        <div className="flex gap-2">
          <span className={`chip ${enabled ? 'bg-sky2-300/60 text-sky2-600' : 'bg-sakura-300/60 text-sakura-500'}`}>
            {enabled ? '✓ 已启用' : '未启用'}
          </span>
          <button className="btn-ghost text-xs" onClick={runPing}><Icon name="plug" /> 测试连通</button>
        </div>
      </div>

      {ping && (
        <div className={`glass rounded-2xl p-3 text-sm shrink-0 ${ping.ok ? 'text-sky2-600' : 'text-red-500'}`}>
          {ping.message}
        </div>
      )}

      {/* 查询区（固定） */}
      <div className="glass rounded-2xl p-5 space-y-4 shrink-0">
        <div className="flex gap-2">
          <button
            onClick={() => setMode('list')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-sm ${mode === 'list' ? 'bg-sakura-400 text-white' : 'bg-white/60'}`}
          ><Icon name="list" /> 列出全部</button>
          <button
            onClick={() => setMode('search')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-sm ${mode === 'search' ? 'bg-sakura-400 text-white' : 'bg-white/60'}`}
          ><Icon name="search" /> 语义搜索</button>
        </div>

        <div className="grid md:grid-cols-4 gap-3">
          <div>
            <div className="text-[11px] text-ink-800/60 mb-1">范围</div>
            <select className="select" value={scope} onChange={(e) => setScope(e.target.value as any)}>
              <option value="all">所有</option>
              <option value="user">按用户</option>
              <option value="group">按群</option>
            </select>
          </div>
          {(scope === 'all' || scope === 'user') && (
            <div>
              <div className="text-[11px] text-ink-800/60 mb-1">userId（可选）</div>
              <input className="input" value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="QQ 用户 ID" />
            </div>
          )}
          {(scope === 'all' || scope === 'group') && (
            <div>
              <div className="text-[11px] text-ink-800/60 mb-1">群 agentId（可选）</div>
              <input className="input" value={agentId} onChange={(e) => setAgentId(e.target.value)} placeholder="guildId" />
            </div>
          )}
          {mode === 'search' && (
            <div>
              <div className="text-[11px] text-ink-800/60 mb-1">搜索 query</div>
              <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="用户喜欢什么？" />
            </div>
          )}
        </div>

        <div className="flex gap-2">
          {mode === 'list' && <button className="btn-primary" onClick={() => runList(1)}><Icon name="list" /> 列出</button>}
          {mode === 'search' && (
            <button className="btn-primary" disabled={!query} onClick={runSearch}><Icon name="search" /> 搜索</button>
          )}
          <button className="btn-ghost" onClick={clearAll}><Icon name="trash" /> 清空当前范围</button>
        </div>
      </div>

      {/* 结果：只有中间列表滚动，分页固定在底部 */}
      <div className="glass rounded-2xl p-5 flex-1 min-h-0 flex flex-col">
        <div className="flex items-center justify-between mb-3 shrink-0">
          <h3 className="font-bold text-ink-900">记忆条目</h3>
          {mode !== 'ping' && (
            <span className="text-xs text-ink-800/50">
              共 {total} 条{mode === 'list' && total > 0 && ` · 第 ${page}/${totalPages} 页`}
            </span>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto pr-1">
          {loading && <div className="text-center py-12 text-ink-800/50">加载中…</div>}
          {!loading && mode === 'ping' && (
            <div className="text-center py-12 text-ink-800/50">点「测试连通」按钮检查 Mem0 云端</div>
          )}
          {!loading && mode !== 'ping' && results.length === 0 && (
            <div className="text-center py-12 text-ink-800/50">
              还没有存储任何记忆<br />
              <span className="text-[11px]">等机器人被 @ 一次就会自动写入（如果已启用 Mem0）</span>
            </div>
          )}
          {!loading && results.length > 0 && (
            <div className="space-y-2">
              {results.map((m) => (
                <div key={m.id} className="rounded-2xl bg-white/60 border border-sakura-300/40 p-3">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    {m.user_id && <span className="chip bg-sky2-300/40 text-sky2-600 text-[10px]">user:{m.user_id.slice(0, 12)}</span>}
                    {m.agent_id && <span className="chip bg-sakura-300/40 text-sakura-500 text-[10px]">group:{m.agent_id.slice(0, 12)}</span>}
                    {m.score != null && <span className="chip bg-cream-200 text-ink-800/70 text-[10px]">相似度 {(m.score * 100).toFixed(0)}%</span>}
                    {m.categories?.slice(0, 2).map((c) => (
                      <span key={c} className="chip bg-cream-200 text-ink-800/70 text-[10px]">{c}</span>
                    ))}
                    {m.created_at && (
                      <span className="ml-auto text-[10px] text-ink-800/40">{new Date(m.created_at).toLocaleString()}</span>
                    )}
                  </div>
                  <div className="text-sm text-ink-900 pl-1">{m.memory}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 分页（固定） */}
        {mode === 'list' && total > 0 && (
          <div className="flex items-center justify-between gap-3 mt-3 pt-3 border-t border-sakura-300/40 flex-wrap shrink-0">
            <div className="flex items-center gap-2 text-xs text-ink-800/60">
              每页
              <select
                className="select w-auto py-1 text-xs"
                value={pageSize}
                onChange={(e) => void runList(1, Number(e.target.value))}
              >
                <option value={20}>20</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
              条
            </div>
            <div className="flex items-center gap-2">
              <button className="btn-ghost text-xs" disabled={page <= 1} onClick={() => runList(page - 1)}>‹ 上一页</button>
              <span className="text-xs text-ink-800/70">{page} / {totalPages}</span>
              <button className="btn-ghost text-xs" disabled={page >= totalPages} onClick={() => runList(page + 1)}>下一页 ›</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
