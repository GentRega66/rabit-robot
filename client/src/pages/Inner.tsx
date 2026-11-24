import { useEffect, useState } from 'react';
import { api, type EvolutionNote, type CoreMemory } from '../api';
import { Icon, type IconName } from '../components/NavIcon';

type Tab = 'evolution' | 'memory';

const TABS: { id: Tab; label: string; icon: IconName; hint: string }[] = [
  { id: 'evolution', label: '自我进化', icon: 'sparkles', hint: '草稿箱，需要你批准才生效' },
  { id: 'memory', label: '核心记忆', icon: 'memories', hint: '一句话钩子，细节去翻日记' },
];

const fmt = (ts: number) =>
  new Date(ts).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

export default function Inner() {
  const [tab, setTab] = useState<Tab>('evolution');
  const [evolution, setEvolution] = useState<EvolutionNote[]>([]);
  const [memories, setMemories] = useState<CoreMemory[]>([]);
  const [draft, setDraft] = useState('');
  const [err, setErr] = useState('');
  const [pendingDelete, setPendingDelete] = useState('');

  const load = async () => {
    setErr('');
    try {
      if (tab === 'evolution') {
        setEvolution(await api<EvolutionNote[]>('/api/inner/evolution'));
      } else {
        setMemories(await api<CoreMemory[]>('/api/inner/memories'));
      }
    } catch (e: any) {
      setErr(e?.message ?? '加载失败');
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const decide = async (id: string, status: 'accepted' | 'rejected') => {
    try {
      await api(`/api/inner/evolution/${id}/decide`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      void load();
    } catch (e: any) {
      setErr(e?.message ?? '操作失败');
    }
  };

  const removeMemory = async (id: string) => {
    await api(`/api/inner/memories/${id}`, { method: 'DELETE' });
    setPendingDelete('');
    void load();
  };

  const addMemory = async () => {
    const text = draft.trim();
    if (!text) return;
    try {
      await api('/api/inner/memories', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, emotion: 3 }),
      });
      setDraft('');
      void load();
    } catch (e: any) {
      setErr(e?.message ?? '添加失败');
    }
  };

  const pendingCount = evolution.filter((n) => n.status === 'pending').length;

  return (
    <div>
      <div className="flex items-center justify-between mb-5">
        <div>
          <h2 className="text-lg font-bold text-ink-900">内心</h2>
          <p className="text-xs text-ink-800/60 mt-1">
            进化草稿和核心记忆都保存在本地，机器人只会自然使用，不会在聊天里暴露。
          </p>
        </div>
        <div className="flex gap-2">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              title={t.hint}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-sm transition ${
                tab === t.id
                  ? 'bg-gradient-to-r from-sakura-400 to-sky2-500 text-white shadow-soft'
                  : 'bg-white/70 text-ink-800/70 hover:bg-white'
              }`}
            >
              <Icon name={t.icon} /> {t.label}
              {t.id === 'evolution' && pendingCount > 0 && (
                <span className="ml-1 text-[11px] bg-sakura-400 text-white rounded-full px-1.5 py-0.5">{pendingCount}</span>
              )}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-4 rounded-2xl bg-cream-100/60 border border-sakura-300/40 p-3 text-xs text-ink-800/60">
        <span className="inline-flex items-center gap-1 align-middle">
          <Icon name="inner" /> 日记是带锁的，控制台不展示内容。想看时在聊天里发
        </span>
        <code className="bg-white/70 px-1 rounded mx-1">/read note</code>
        或 <code className="bg-white/70 px-1 rounded">/read note 关键词</code>。
      </div>

      {err && <div className="mb-4 text-xs text-red-500">⚠ {err}</div>}

      {tab === 'evolution' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-cream-100/60 border border-sakura-300/40 p-4 text-xs text-ink-800/70 leading-relaxed">
            她自己提的性格调整会先进这里；只有你点「同意」的条目，才会注入她之后的人设。点「驳回」就永久丢弃。
          </div>
          {evolution.length === 0 && <Empty text="还没有进化草稿。等她学到新说法、发现自己说错话，才会写一条。" />}
          {evolution.map((n) => (
            <div key={n.id} className="rounded-3xl bg-white/70 border border-sakura-300/40 p-5">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2 text-xs text-ink-800/50">
                  <span>{fmt(n.at)}</span>
                  <span className="chip bg-white/70 border border-sakura-300/40">{n.trait}</span>
                  <StatusBadge status={n.status} />
                </div>
              </div>
              <div className="text-sm text-ink-800/80 space-y-1.5 leading-relaxed">
                {n.from && <p className="text-ink-800/50">原来：{n.from}</p>}
                <p>改成：<b className="text-ink-900">{n.to}</b></p>
                {n.reason && <p className="text-ink-800/60">原因：{n.reason}</p>}
              </div>
              {n.status === 'pending' && (
                <div className="flex justify-end gap-2 mt-3">
                  <button type="button" onClick={() => void decide(n.id, 'rejected')} className="px-3 py-1.5 rounded-xl text-xs bg-white border border-sakura-300/50 text-ink-800/70 hover:bg-white">驳回</button>
                  <button type="button" onClick={() => void decide(n.id, 'accepted')} className="px-3 py-1.5 rounded-xl text-xs bg-gradient-to-r from-sakura-400 to-sky2-500 text-white shadow-soft">同意</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === 'memory' && (
        <div className="space-y-4">
          <div className="flex gap-2">
            <input
              className="input flex-1"
              placeholder="手动补一条核心记忆（不超过 30 字）"
              value={draft}
              maxLength={30}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void addMemory(); }}
            />
            <button type="button" onClick={() => void addMemory()} className="px-4 py-2 rounded-2xl text-sm bg-white/80 border border-sakura-300/50 text-ink-800 hover:bg-white">添加</button>
          </div>

          {memories.length === 0 && <Empty text="还没有核心记忆。只有强烈情绪或关于你的重要决定，才会被记下来。" />}

          <div className="grid md:grid-cols-2 gap-3">
            {memories.map((m) => (
              <div key={m.id} className="rounded-2xl bg-white/70 border border-sakura-300/40 p-4">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm text-ink-900 leading-relaxed">{m.text}</p>
                  {pendingDelete === m.id ? (
                    <div className="flex gap-1 shrink-0">
                      <button type="button" onClick={() => void removeMemory(m.id)} className="text-[11px] px-2 py-1 rounded-lg bg-red-400/90 text-white">确认</button>
                      <button type="button" onClick={() => setPendingDelete('')} className="text-[11px] px-2 py-1 rounded-lg bg-white border border-sakura-300/50">取消</button>
                    </div>
                  ) : (
                    <button type="button" onClick={() => setPendingDelete(m.id)} className="text-xs text-ink-800/30 hover:text-red-500 shrink-0">✕</button>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-2 text-[11px] text-ink-800/45">
                  <span>{'❤'.repeat(m.emotion)}{'♡'.repeat(Math.max(0, 5 - m.emotion))}</span>
                  <span>{fmt(m.at)}</span>
                  {m.source === 'subconscious' && <span className="chip bg-sky2-300/30 text-sky2-600">潜意识</span>}
                  {m.source === 'manual' && <span className="chip bg-cream-200/70">手动</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="rounded-3xl border border-dashed border-sakura-300/50 bg-white/40 p-10 text-center text-sm text-ink-800/50">
      {text}
    </div>
  );
}

function StatusBadge({ status }: { status: EvolutionNote['status'] }) {
  if (status === 'accepted') return <span className="chip bg-sky2-300/40 text-sky2-600">已生效</span>;
  if (status === 'rejected') return <span className="chip bg-ink-100 text-ink-800/50">已驳回</span>;
  return <span className="chip bg-sakura-300/40 text-sakura-500">待你确认</span>;
}
