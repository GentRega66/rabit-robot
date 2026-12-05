import { useEffect, useState } from 'react';
import { api } from '../api';
import type { KbDoc, KbDocDetail, KbHit } from '../api';
import { Icon } from '../components/NavIcon';

function splitTags(raw: string): string[] {
  return [...new Set(raw.split(/[,，、\s]+/).map((s) => s.trim()).filter(Boolean))];
}

export default function Knowledge() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [mode, setMode] = useState<'vector' | 'keyword'>('keyword');
  const [embedder, setEmbedder] = useState<{ providerId: string; modelId: string; dimension: number } | null>(null);
  const [allTags, setAllTags] = useState<string[]>([]);
  const [aliases, setAliases] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);

  // 文档列表
  const [docs, setDocs] = useState<KbDoc[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [loading, setLoading] = useState(false);

  // 检索
  const [query, setQuery] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [hits, setHits] = useState<KbHit[] | null>(null);
  const [searching, setSearching] = useState(false);

  // 新增文档
  const [form, setForm] = useState({ title: '', tags: '', source: '', content: '' });
  const [saving, setSaving] = useState(false);

  // AI 生成弹窗（自然语言）
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiDraft, setAiDraft] = useState<{ title: string; content: string; tags: string[]; source: string } | null>(null);

  // 文件导入弹窗
  const [fileOpen, setFileOpen] = useState(false);
  const [fileLoading, setFileLoading] = useState(false);
  const [fileDrafts, setFileDrafts] = useState<{ title: string; content: string; tags: string[]; source: string }[] | null>(null);
  const [fileCursor, setFileCursor] = useState(0);

  // 知识库整体导出 / 导入（JSON，用于多机器人之间同步）
  const [importing, setImporting] = useState(false);

  // 别名
  const [aliasDraft, setAliasDraft] = useState({ from: '', to: '' });

  // 文档详情 / 编辑
  const [detail, setDetail] = useState<KbDocDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({ title: '', tags: '', source: '', content: '' });
  const [detailSaving, setDetailSaving] = useState(false);

  const flash = (text: string) => {
    setNotice(text);
    setTimeout(() => setNotice(null), 3500);
  };

  const reloadMeta = async () => {
    const r = await api<{
      enabled: boolean;
      mode: 'vector' | 'keyword';
      embedder: { providerId: string; modelId: string; dimension: number } | null;
      tags: string[];
      aliases: Record<string, string>;
    }>('/api/kb')
      .catch(() => ({ enabled: false, mode: 'keyword' as const, embedder: null, tags: [], aliases: {} }));
    setEnabled(r.enabled);
    setMode(r.mode ?? 'keyword');
    setEmbedder(r.embedder ?? null);
    setAllTags(r.tags ?? []);
    setAliases(r.aliases ?? {});
  };

  const reloadDocs = async (targetPage = 1, size = pageSize) => {
    setLoading(true);
    const r = await api<{ items: KbDoc[]; total: number; page: number; pageSize: number }>(
      `/api/kb/docs?page=${targetPage}&pageSize=${size}`,
    ).catch(() => ({ items: [], total: 0, page: 1, pageSize: size }));
    setDocs(r.items ?? []);
    setTotal(r.total ?? 0);
    setPage(r.page ?? targetPage);
    setPageSize(r.pageSize ?? size);
    setLoading(false);
  };

  useEffect(() => {
    void reloadMeta();
    void reloadDocs(1);
  }, []);

  const refresh = async () => {
    await Promise.all([reloadMeta(), reloadDocs(page)]);
  };

  const runSearch = async (override?: { query?: string; tags?: string[] }) => {
    const q = (override?.query ?? query).trim();
    const tags = override?.tags ?? splitTags(tagFilter);
    if (!q && tags.length === 0) return;
    setSearching(true);
    const r = await api<{ ok: boolean; results: KbHit[] }>('/api/kb/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: q, tags }),
    }).catch(() => ({ ok: false, results: [] }));
    setHits(r.results ?? []);
    setSearching(false);
  };

  const openDoc = async (id: number, startEditing = false) => {
    setDetailLoading(true);
    setEditing(false);
    setDetail(null);
    const r = await api<KbDocDetail>(`/api/kb/docs/${id}`).catch(() => null);
    setDetailLoading(false);
    if (!r) {
      flash('读取文档详情失败');
      return;
    }
    setDetail(r);
    setEditForm({ title: r.title, tags: r.tags.join(', '), source: r.source, content: r.content });
    if (startEditing) setEditing(true);
  };

  const closeDetail = () => {
    if (detailSaving) return;
    setDetail(null);
    setEditing(false);
  };

  const saveDetail = async () => {
    if (!detail) return;
    if (!editForm.title.trim() || !editForm.content.trim()) {
      flash('标题和正文不能为空');
      return;
    }
    setDetailSaving(true);
    try {
      const r = await api<{ ok: boolean; error?: string }>(`/api/kb/docs/${detail.id}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: editForm.title,
          tags: splitTags(editForm.tags),
          source: editForm.source,
          content: editForm.content,
        }),
      }).catch(() => ({ ok: false, error: '请求失败' }));
      if (!r.ok) {
        flash(`保存失败：${r.error ?? '未知错误'}`);
        return;
      }
      const fresh = await api<KbDocDetail>(`/api/kb/docs/${detail.id}`).catch(() => null);
      if (fresh) {
        setDetail(fresh);
        setEditForm({ title: fresh.title, tags: fresh.tags.join(', '), source: fresh.source, content: fresh.content });
      }
      setEditing(false);
      flash('文档已更新，切片与向量已重建');
      await Promise.all([reloadMeta(), reloadDocs(page)]);
    } finally {
      setDetailSaving(false);
    }
  };

  const addDoc = async () => {
    if (!form.title.trim() || !form.content.trim()) return;
    setSaving(true);
    try {
      const r = await api<{ ok: boolean; id?: number; error?: string }>('/api/kb/docs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: form.title,
          tags: splitTags(form.tags),
          source: form.source,
          content: form.content,
        }),
      }).catch(() => ({ ok: false, error: '请求失败' }));
      if (!r.ok) {
        flash(`保存失败：${r.error ?? '未知错误'}`);
        return;
      }
      setForm({ title: '', tags: '', source: '', content: '' });
      flash('已加入知识库并完成切片');
      await Promise.all([reloadMeta(), reloadDocs(1)]);
    } finally {
      setSaving(false);
    }
  };

  const removeDoc = async (doc: KbDoc) => {
    if (!confirm(`确定删除「${doc.title}」？切片和向量会一起删掉。`)) return;
    await api(`/api/kb/docs/${doc.id}`, { method: 'DELETE' }).catch(() => null);
    flash('已删除');
    await Promise.all([reloadMeta(), reloadDocs(page)]);
  };

  const saveAliases = async (next: Record<string, string>) => {
    const r = await api<{ ok: boolean; aliases: Record<string, string> }>('/api/kb/aliases', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ aliases: next }),
    }).catch(() => ({ ok: false, aliases }));
    setAliases(r.aliases ?? next);
  };

  const addAlias = async () => {
    const from = aliasDraft.from.trim();
    const to = aliasDraft.to.trim();
    if (!from || !to) return;
    await saveAliases({ ...aliases, [from]: to });
    setAliasDraft({ from: '', to: '' });
    flash('别名已保存');
  };

  const removeAlias = async (key: string) => {
    const next = { ...aliases };
    delete next[key];
    await saveAliases(next);
  };

  // -------- AI 生成知识库 --------
  const runAiGenerate = async () => {
    if (!aiPrompt.trim()) return;
    setAiLoading(true);
    try {
      const r = await fetch('/api/kb/ai-generate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ description: aiPrompt }),
      }).then((res) => res.json());
      if (!r?.ok) { flash(`AI 生成失败：${r?.message ?? '未知错误'}`); return; }
      setAiDraft(r.doc);
    } catch (e) {
      flash(`AI 生成失败：${(e as Error).message}`);
    } finally {
      setAiLoading(false);
    }
  };

  const confirmAiDoc = async (draft: typeof aiDraft) => {
    if (!draft) return;
    const r = await api<{ ok: boolean; id?: number; error?: string }>('/api/kb/docs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: draft.title, tags: draft.tags, source: draft.source, content: draft.content }),
    }).catch(() => ({ ok: false, error: '请求失败' }));
    if (!r.ok) { flash(`入库失败：${r.error ?? '未知错误'}`); return; }
    setAiOpen(false);
    setAiDraft(null);
    setAiPrompt('');
    flash('AI 草稿已入库并完成切片');
    await Promise.all([reloadMeta(), reloadDocs(1)]);
  };

  // -------- 文件导入 --------
  const runFileImport = async (file: File) => {
    if (!file) return;
    setFileLoading(true);
    setFileDrafts(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await fetch('/api/kb/import-file', { method: 'POST', body: fd }).then((res) => res.json());
      if (!r?.ok) { flash(`文件解析失败：${r?.message ?? '未知错误'}`); return; }
      if (!Array.isArray(r.docs) || r.docs.length === 0) { flash('未能从文件中整理出任何知识库条目'); return; }
      setFileDrafts(r.docs);
      setFileCursor(0);
    } catch (e) {
      flash(`文件导入失败：${(e as Error).message}`);
    } finally {
      setFileLoading(false);
    }
  };

  const confirmFileDoc = async (draft: NonNullable<typeof fileDrafts>[number]) => {
    const r = await api<{ ok: boolean; error?: string }>('/api/kb/docs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: draft.title, tags: draft.tags, source: draft.source, content: draft.content }),
    }).catch(() => ({ ok: false, error: '请求失败' }));
    if (!r.ok) { flash(`入库失败：${r.error ?? '未知错误'}`); return false; }
    flash(`已入库：${draft.title}`);
    await Promise.all([reloadMeta(), reloadDocs(1)]);
    return true;
  };

  // -------- 整体导出 / 导入（多机器人同步） --------
  const exportKb = async () => {
    try {
      const r = await fetch('/api/kb/export');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kb-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      flash('知识库已导出为 JSON');
    } catch (e) {
      flash(`导出失败：${(e as Error).message}`);
    }
  };

  const runKbImport = async (file: File) => {
    if (!file) return;
    if (!confirm(`确定导入「${file.name}」？\n\n同名文档会被跳过，只新增缺失的条目。`)) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await fetch('/api/kb/import', { method: 'POST', body: fd }).then((res) => res.json());
      if (!r?.ok) { flash(`导入失败：${r?.message ?? '未知错误'}`); return; }
      const failMsg = r.failed?.length ? `，失败 ${r.failed.length} 篇` : '';
      flash(`导入完成：新增 ${r.added} 篇，跳过重复 ${r.skipped} 篇${failMsg}，当前共 ${r.total} 篇`);
      await Promise.all([reloadMeta(), reloadDocs(1)]);
    } catch (e) {
      flash(`导入失败：${(e as Error).message}`);
    } finally {
      setImporting(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="flex flex-col gap-4 h-full min-h-0">
      {/* 标题 */}
      <div className="flex items-center justify-between flex-wrap gap-3 shrink-0">
        <div>
          <h2 className="text-xl font-bold text-ink-900 inline-flex items-center gap-2">
            <Icon name="kb" />
            知识库
          </h2>
          <p className="text-sm text-ink-800/60">
            存原文设定（游戏、番剧、群内共识…），聊到相关内容时自动检索并注入回复，和 Mem0 的情节记忆分开。
          </p>
          {enabled && mode === 'keyword' && (
            <p className="text-[11px] text-amber-700/90 mt-1">
              当前未配置 Embedding 模型，已自动降级为关键词检索（支持别名，但语义召回较弱）。到「配置 → Embedding」配置后会自动升级为向量检索。
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className={`chip ${
            !enabled
              ? 'bg-sakura-300/60 text-sakura-500'
              : mode === 'vector'
                ? 'bg-sky2-300/60 text-sky2-600'
                : 'bg-amber-100 text-amber-700'
          }`}>
            {!enabled
              ? '未启用'
              : mode === 'vector'
                ? `✓ 向量检索${embedder ? ` · ${embedder.dimension} 维` : ''}`
                : '关键词降级'}
          </span>
          <button className="btn-ghost text-xs" onClick={() => void exportKb()} title="导出整个知识库为 JSON，可导入到别的机器人">
            <Icon name="doc" /> 导出
          </button>
          <label
            className={`btn-ghost text-xs cursor-pointer ${importing ? 'opacity-50 pointer-events-none' : ''}`}
            title="导入另一台机器人导出的知识库 JSON（同名跳过）"
          >
            <Icon name="plus" /> {importing ? '导入中…' : '导入'}
            <input
              type="file"
              className="hidden"
              accept=".json,application/json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void runKbImport(f);
                e.target.value = '';
              }}
            />
          </label>
          <button className="btn-ghost text-xs" onClick={() => void refresh()}><Icon name="refresh" /> 刷新</button>
        </div>
      </div>

      {notice && (
        <div className="glass rounded-2xl px-4 py-2.5 text-sm text-sky2-600 flex items-center gap-2 shrink-0">
          <Icon name="sparkles" /> {notice}
        </div>
      )}

      {/* 检索 */}
      <div className="glass rounded-2xl p-5 space-y-3 shrink-0">
        <div className="flex flex-wrap gap-2 items-end">
          <div className="flex-1 min-w-[220px]">
            <div className="text-[11px] text-ink-800/60 mb-1">检索内容</div>
            <input
              className="input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void runSearch(); }}
              placeholder="例如：边狱公司是什么游戏？"
            />
          </div>
          <div className="min-w-[180px]">
            <div className="text-[11px] text-ink-800/60 mb-1">标签过滤（可选，只在这些标签内检索）</div>
            <input
              className="input"
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void runSearch(); }}
              placeholder="如：明日方舟"
            />
          </div>
          <button
            className="btn-primary"
            disabled={(!query.trim() && !tagFilter.trim()) || searching}
            onClick={() => void runSearch()}
          >            <Icon name="search" /> {searching ? '检索中…' : '检索'}
          </button>
          {hits !== null && (
            <button className="btn-ghost" onClick={() => setHits(null)}><Icon name="trash" /> 清除结果</button>
          )}
        </div>

        {allTags.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap text-xs text-ink-800/60">
            已有标签：
            {allTags.map((t) => (
              <button
                key={t}
                type="button"
                className="chip bg-sky2-300/40 text-sky2-600 hover:bg-sky2-300/60"
                onClick={() => {
                  setTagFilter(t);
                  void runSearch({ query: '', tags: [t] });
                }}
              >
                {t}
              </button>
            ))}
          </div>
        )}

        {hits !== null && (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {hits.length === 0 && (
              <div className="text-xs text-ink-800/50 text-center py-4">
                没有命中（相似度低于阈值，或知识库还是空的）
              </div>
            )}
            {hits.map((h, i) => (
              <div
                key={`${h.docId}-${i}`}
                className="rounded-2xl bg-white/60 border border-sakura-300/40 p-3 cursor-pointer hover:border-sakura-400/70 transition"
                onClick={() => void openDoc(h.docId)}
                title="点击查看文档全文"
              >
                <div className="flex items-center gap-2 mb-1 flex-wrap">
                  <span className="font-medium text-sm text-ink-900">{h.title}</span>
                  <span className="chip bg-cream-200 text-ink-800/70 text-[10px]">
                    {h.mode === 'keyword' ? '匹配度' : '相似度'} {(h.score * 100).toFixed(0)}%
                  </span>
                  {h.tags.map((t) => (
                    <span key={t} className="chip bg-sky2-300/40 text-sky2-600 text-[10px]">{t}</span>
                  ))}
                  {h.source && <span className="text-[10px] text-ink-800/40">来源：{h.source}</span>}
                </div>
                <div className="text-sm text-ink-900/85 whitespace-pre-wrap line-clamp-4">{h.text}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 主体：文档列表 + 侧栏 */}
      <div className="flex gap-4 flex-1 min-h-0">
        <div className="glass rounded-2xl p-5 flex-1 min-w-0 flex flex-col min-h-0">
          <div className="flex items-center justify-between mb-3 shrink-0">
            <h3 className="font-bold text-ink-900">文档（{total}）</h3>
            <span className="text-xs text-ink-800/50">第 {page}/{totalPages} 页</span>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto pr-1">
            {loading && <div className="text-center py-12 text-ink-800/50">加载中…</div>}
            {!loading && docs.length === 0 && (
              <div className="text-center py-12 text-ink-800/50">
                知识库还是空的<br />
                <span className="text-[11px]">从右侧「新增文档」贴入设定原文即可</span>
              </div>
            )}
            {!loading && docs.length > 0 && (
              <div className="space-y-2">
                {docs.map((d) => (
                  <div
                    key={d.id}
                    className="rounded-2xl bg-white/60 border border-sakura-300/40 p-3 cursor-pointer hover:border-sakura-400/70 transition"
                    onClick={() => void openDoc(d.id)}
                    title="点击查看全文"
                  >
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span className="font-medium text-sm text-ink-900">{d.title}</span>
                      {d.tags.map((t) => (
                        <span key={t} className="chip bg-sky2-300/40 text-sky2-600 text-[10px]">{t}</span>
                      ))}
                      <span className="text-[10px] text-ink-800/40">
                        {d.chunks} 段 · {d.chars} 字{d.source ? ` · 来源：${d.source}` : ''}
                      </span>
                      <span className="ml-auto text-[10px] text-ink-800/40">{new Date(d.updatedAt).toLocaleString()}</span>
                      <button
                        className="text-ink-800/40 hover:text-sky2-600"
                        title="编辑"
                        onClick={(e) => { e.stopPropagation(); void openDoc(d.id, true); }}
                      ><Icon name="pencil" /></button>
                      <button
                        className="text-ink-800/40 hover:text-sakura-500"
                        title="删除"
                        onClick={(e) => { e.stopPropagation(); void removeDoc(d); }}
                      ><Icon name="trash" /></button>
                    </div>
                    <div className="text-xs text-ink-800/60 line-clamp-2">{d.preview}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {total > 0 && (
            <div className="flex items-center justify-between gap-3 mt-3 pt-3 border-t border-sakura-300/40 flex-wrap shrink-0">
              <div className="flex items-center gap-2 text-xs text-ink-800/60">
                每页
                <select
                  className="select w-auto py-1 text-xs"
                  value={pageSize}
                  onChange={(e) => void reloadDocs(1, Number(e.target.value))}
                >
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                </select>
                条
              </div>
              <div className="flex items-center gap-2">
                <button className="btn-ghost text-xs" disabled={page <= 1} onClick={() => void reloadDocs(page - 1)}>‹ 上一页</button>
                <span className="text-xs text-ink-800/70">{page} / {totalPages}</span>
                <button className="btn-ghost text-xs" disabled={page >= totalPages} onClick={() => void reloadDocs(page + 1)}>下一页 ›</button>
              </div>
            </div>
          )}
        </div>

        <aside className="w-80 shrink-0 overflow-y-auto space-y-4 pr-1">
          {/* 新增文档 */}
          <div className="glass rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-bold text-ink-900 inline-flex items-center gap-1.5"><Icon name="plus" /> 新增文档</h3>
              <div className="flex items-center gap-1.5">
                <button
                  className="btn-ghost !py-1 !px-2 text-[11px] text-sky2-600"
                  onClick={() => { setAiOpen(true); setAiDraft(null); setAiPrompt(''); }}
                  title="让 AI 根据你的描述生成一条知识库草稿"
                >✦ AI 帮我写</button>
                <label
                  className="btn-ghost !py-1 !px-2 text-[11px] text-sakura-500 cursor-pointer"
                  title="导入 Excel / Word / txt / md 文件，AI 解析后生成草稿"
                >
                  ⬆ 导入文件
                  <input
                    type="file"
                    className="hidden"
                    accept=".xlsx,.xls,.docx,.doc,.md,.markdown,.txt,.csv"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) { setFileOpen(true); void runFileImport(f); }
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>
            <div>
              <div className="text-[11px] text-ink-800/60 mb-1">标题</div>
              <input
                className="input"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="例如：边狱公司"
              />
            </div>
            <div>
              <div className="text-[11px] text-ink-800/60 mb-1">标签（逗号分隔）</div>
              <input
                className="input"
                value={form.tags}
                onChange={(e) => setForm({ ...form, tags: e.target.value })}
                placeholder="边狱公司, 游戏"
              />
            </div>
            <div>
              <div className="text-[11px] text-ink-800/60 mb-1">来源（可选）</div>
              <input
                className="input"
                value={form.source}
                onChange={(e) => setForm({ ...form, source: e.target.value })}
                placeholder="官网 / 萌娘百科 / 群文件"
              />
            </div>
            <div>
              <div className="text-[11px] text-ink-800/60 mb-1">正文</div>
              <textarea
                className="textarea"
                rows={8}
                value={form.content}
                onChange={(e) => setForm({ ...form, content: e.target.value })}
                placeholder="贴设定原文，空行分段；每段建议 400~600 字"
              />
            </div>
            <button
              className="btn-primary w-full justify-center"
              disabled={saving || !form.title.trim() || !form.content.trim()}
              onClick={() => void addDoc()}
            >
              <Icon name="save" /> {saving ? '切片并向量化…' : '加入知识库'}
            </button>
          </div>

          {/* 别名映射 */}
          <div className="glass rounded-2xl p-4 space-y-3">
            <h3 className="font-bold text-ink-900 inline-flex items-center gap-1.5"><Icon name="bulb" /> 黑话 → 标签</h3>
            <p className="text-[11px] text-ink-800/60 leading-relaxed">
              群里说「边狱」时，自动把「边狱公司」这个标签也算进检索，避免叫法不一样就找不到。
            </p>
            {Object.entries(aliases).length === 0 && (
              <div className="text-xs text-ink-800/50 text-center py-3">还没有别名</div>
            )}
            <div className="space-y-2">
              {Object.entries(aliases).map(([from, to]) => (
                <div key={from} className="flex items-center gap-2 rounded-xl bg-white/60 border border-sakura-300/40 px-3 py-2">
                  <span className="chip bg-sakura-300/40 text-sakura-500 text-[10px]">{from}</span>
                  <span className="text-xs text-ink-800/50">→</span>
                  <span className="text-xs text-ink-900 flex-1 truncate">{to}</span>
                  <button className="text-sakura-500 hover:text-sakura-500/70 text-xs" onClick={() => void removeAlias(from)}>×</button>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                className="input !py-1 !text-sm"
                value={aliasDraft.from}
                onChange={(e) => setAliasDraft({ ...aliasDraft, from: e.target.value })}
                placeholder="黑话"
              />
              <input
                className="input !py-1 !text-sm"
                value={aliasDraft.to}
                onChange={(e) => setAliasDraft({ ...aliasDraft, to: e.target.value })}
                onKeyDown={(e) => { if (e.key === 'Enter') void addAlias(); }}
                placeholder="标签"
              />
            </div>
            <button
              className="btn-ghost w-full justify-center text-xs"
              disabled={!aliasDraft.from.trim() || !aliasDraft.to.trim()}
              onClick={() => void addAlias()}
            >
              <Icon name="plus" /> 添加别名
            </button>
          </div>
        </aside>
      </div>

      {/* 文档详情 / 编辑 */}
      {(detailLoading || detail) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-8 bg-ink-900/40 backdrop-blur-sm"
          onClick={closeDetail}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-3xl max-h-[72vh] flex flex-col p-5 border border-sakura-300/60 shadow-soft"
            onClick={(e) => e.stopPropagation()}
          >
            {detailLoading && !detail ? (
              <div className="py-16 text-center text-ink-800/50">加载中…</div>
            ) : detail ? (
              <>
                <div className="flex items-start gap-3 shrink-0">
                  <div className="min-w-0 flex-1">
                    {editing ? (
                      <input
                        className="input"
                        value={editForm.title}
                        onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                        placeholder="标题"
                      />
                    ) : (
                      <h3 className="text-lg font-bold text-ink-900 break-words">{detail.title}</h3>
                    )}
                    <div className="flex items-center gap-2 flex-wrap mt-1 text-[11px] text-ink-800/50">
                      {!editing && detail.tags.map((t) => (
                        <span key={t} className="chip bg-sky2-300/40 text-sky2-600 text-[10px]">{t}</span>
                      ))}
                      <span>{detail.content.length} 字 · 更新于 {new Date(detail.updatedAt).toLocaleString()}</span>
                    </div>
                  </div>
                  <button className="btn-ghost text-xs" onClick={closeDetail}>关闭</button>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto mt-3 pr-1 space-y-3">
                  {editing ? (
                    <>
                      <div>
                        <div className="text-[11px] text-ink-800/60 mb-1">标签（逗号分隔）</div>
                        <input
                          className="input"
                          value={editForm.tags}
                          onChange={(e) => setEditForm({ ...editForm, tags: e.target.value })}
                          placeholder="明日方舟, 角色"
                        />
                      </div>
                      <div>
                        <div className="text-[11px] text-ink-800/60 mb-1">来源（可选）</div>
                        <input
                          className="input"
                          value={editForm.source}
                          onChange={(e) => setEditForm({ ...editForm, source: e.target.value })}
                          placeholder="官网 / 萌娘百科 / 群文件"
                        />
                      </div>
                      <div>
                        <div className="text-[11px] text-ink-800/60 mb-1">正文</div>
                        <textarea
                          className="textarea"
                          rows={16}
                          value={editForm.content}
                          onChange={(e) => setEditForm({ ...editForm, content: e.target.value })}
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      {detail.source && (
                        <div className="text-[11px] text-ink-800/50">来源：{detail.source}</div>
                      )}
                      <div className="text-sm text-ink-900/85 whitespace-pre-wrap leading-relaxed">
                        {detail.content}
                      </div>
                    </>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 mt-3 border-t border-sakura-300/40 shrink-0">
                  {editing ? (
                    <>
                      <button
                        className="btn-ghost"
                        disabled={detailSaving}
                        onClick={() => {
                          setEditing(false);
                          setEditForm({
                            title: detail.title,
                            tags: detail.tags.join(', '),
                            source: detail.source,
                            content: detail.content,
                          });
                        }}
                      >取消</button>
                      <button className="btn-primary" disabled={detailSaving} onClick={() => void saveDetail()}>
                        <Icon name="save" /> {detailSaving ? '保存中…' : '保存修改'}
                      </button>
                    </>
                  ) : (
                    <>
                      <button className="btn-ghost" onClick={closeDetail}>关闭</button>
                      <button className="btn-primary" onClick={() => setEditing(true)}>
                        <Icon name="pencil" /> 编辑
                      </button>
                    </>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* AI 生成草稿弹窗 */}
      {aiOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-8 bg-ink-900/40 backdrop-blur-sm"
          onClick={() => !aiLoading && setAiOpen(false)}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-3xl max-h-[78vh] flex flex-col p-5 border border-sakura-300/60 shadow-soft"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3 shrink-0">
              <div className="min-w-0 flex-1">
                <h3 className="text-lg font-bold text-ink-900 inline-flex items-center gap-1.5">
                  <Icon name="sparkles" /> AI 帮我写知识库
                </h3>
                <p className="text-[11px] text-ink-800/50 mt-1">
                  用自然语言描述你想放进知识库的内容，模型会整理成结构化草稿（标题 / 标签 / 正文），你确认后才会入库。
                </p>
              </div>
              <button className="btn-ghost text-xs" disabled={aiLoading} onClick={() => setAiOpen(false)}>关闭</button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto mt-3 pr-1 space-y-3">
              {!aiDraft ? (
                <>
                  <div>
                    <div className="text-[11px] text-ink-800/60 mb-1">描述</div>
                    <textarea
                      className="textarea"
                      rows={8}
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      placeholder="例如：整理一份明日方舟干员「W」的百科条目，包括角色定位、核心技能、著名梗、阵营、剧情上的关键事件…"
                    />
                  </div>
                  <button
                    className="btn-primary w-full justify-center"
                    disabled={aiLoading || !aiPrompt.trim()}
                    onClick={() => void runAiGenerate()}
                  >
                    <Icon name="sparkles" /> {aiLoading ? '整理中…（调用模型）' : '让 AI 整理成草稿'}
                  </button>
                </>
              ) : (
                <AiDraftEditor draft={aiDraft} onChange={setAiDraft} />
              )}
            </div>

            {aiDraft && (
              <div className="flex items-center justify-end gap-2 pt-3 mt-3 border-t border-sakura-300/40 shrink-0">
                <button className="btn-ghost" onClick={() => { setAiDraft(null); }}>重新生成</button>
                <button className="btn-primary" onClick={() => void confirmAiDoc(aiDraft)}>
                  <Icon name="save" /> 确认入库
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 文件导入草稿弹窗 */}
      {fileOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-8 bg-ink-900/40 backdrop-blur-sm"
          onClick={() => !fileLoading && setFileOpen(false)}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-3xl max-h-[82vh] flex flex-col p-5 border border-sakura-300/60 shadow-soft"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3 shrink-0">
              <div className="min-w-0 flex-1">
                <h3 className="text-lg font-bold text-ink-900 inline-flex items-center gap-1.5">
                  <Icon name="doc" /> 从文件导入知识库
                </h3>
                <p className="text-[11px] text-ink-800/50 mt-1">
                  支持 Excel (.xlsx) / Word (.docx) / Markdown (.md) / txt / csv。模型会把内容整理成一个或多个草稿，你逐条确认入库。
                </p>
              </div>
              <button className="btn-ghost text-xs" disabled={fileLoading} onClick={() => setFileOpen(false)}>关闭</button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto mt-3 pr-1 space-y-3">
              {fileLoading && (
                <div className="text-center py-10 text-ink-800/50">
                  <Icon name="sparkles" /> 解析文件 + 模型整理中…
                </div>
              )}
              {!fileLoading && fileDrafts && fileDrafts.length > 0 && (
                <>
                  <div className="flex items-center gap-2 text-xs text-ink-800/60 shrink-0">
                    共整理出 <b>{fileDrafts.length}</b> 条草稿，当前 {fileCursor + 1} / {fileDrafts.length}
                  </div>
                  <DraftEditor
                    draft={fileDrafts[fileCursor]}
                    onChange={(d) => {
                      const next = [...fileDrafts];
                      next[fileCursor] = d;
                      setFileDrafts(next);
                    }}
                  />
                </>
              )}
            </div>

            {!fileLoading && fileDrafts && fileDrafts.length > 0 && (
              <div className="flex items-center justify-between gap-2 pt-3 mt-3 border-t border-sakura-300/40 shrink-0">
                <div className="flex items-center gap-1.5">
                  <button
                    className="btn-ghost !py-1 !px-2 text-xs"
                    disabled={fileCursor <= 0}
                    onClick={() => setFileCursor(fileCursor - 1)}
                  >‹ 上一条</button>
                  <button
                    className="btn-ghost !py-1 !px-2 text-xs text-sakura-500"
                    onClick={() => {
                      // 跳过 = 直接移动光标，不入库
                      if (fileCursor < fileDrafts.length - 1) setFileCursor(fileCursor + 1);
                      else { setFileOpen(false); setFileDrafts(null); }
                    }}
                  >跳过</button>
                  <button
                    className="btn-ghost !py-1 !px-2 text-xs"
                    disabled={fileCursor >= fileDrafts.length - 1}
                    onClick={() => setFileCursor(fileCursor + 1)}
                  >下一条 ›</button>
                </div>
                <button
                  className="btn-primary !py-1 !px-3 text-xs"
                  onClick={async () => {
                    const ok = await confirmFileDoc(fileDrafts[fileCursor]);
                    if (!ok) return;
                    if (fileCursor < fileDrafts.length - 1) setFileCursor(fileCursor + 1);
                    else { setFileOpen(false); setFileDrafts(null); setFileCursor(0); }
                  }}
                >
                  <Icon name="save" /> 确认入库
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// -------- 草稿编辑器（共用组件） --------
type DraftInput = { title: string; content: string; tags: string[]; source: string };

function DraftEditor({ draft, onChange }: { draft: DraftInput; onChange: (d: DraftInput) => void }) {
  const tagsStr = draft.tags.join(', ');
  return (
    <div className="space-y-3">
      <div>
        <div className="text-[11px] text-ink-800/60 mb-1">标题</div>
        <input
          className="input"
          value={draft.title}
          onChange={(e) => onChange({ ...draft, title: e.target.value })}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <div className="text-[11px] text-ink-800/60 mb-1">标签（逗号分隔）</div>
          <input
            className="input"
            value={tagsStr}
            onChange={(e) => onChange({ ...draft, tags: splitTags(e.target.value) })}
          />
        </div>
        <div>
          <div className="text-[11px] text-ink-800/60 mb-1">来源</div>
          <input
            className="input"
            value={draft.source}
            onChange={(e) => onChange({ ...draft, source: e.target.value })}
          />
        </div>
      </div>
      <div>
        <div className="text-[11px] text-ink-800/60 mb-1">正文（{draft.content.length} 字）</div>
        <textarea
          className="textarea"
          rows={14}
          value={draft.content}
          onChange={(e) => onChange({ ...draft, content: e.target.value })}
        />
      </div>
    </div>
  );
}

// 为 TS 规避 "AiDraftEditor 和 DraftEditor 都需要" — 用别名
const AiDraftEditor = DraftEditor;
