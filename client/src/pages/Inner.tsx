import { useEffect, useState } from 'react';
import { api, type EvolutionNote, type CoreMemory, type MoodReport } from '../api';
import { Icon, type IconName } from '../components/NavIcon';

type Tab = 'mood' | 'evolution' | 'memory';

const TABS: { id: Tab; label: string; icon: IconName; hint: string }[] = [
  { id: 'mood', label: '情绪状态', icon: 'heart', hint: '心情 / 压力 / 疲惫 / 对人的好感' },
  { id: 'evolution', label: '自我进化', icon: 'sparkles', hint: '草稿箱，需要你批准才生效' },
  { id: 'memory', label: '核心记忆', icon: 'memories', hint: '一句话钩子，细节去翻日记' },
];

const fmt = (ts: number) =>
  new Date(ts).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

function Bar({
  label, value, color, onChange,
}: {
  label: string;
  value: number;
  color: string;
  onChange?: (v: number) => void;
}) {
  const liveValue = Math.round(value);
  return (
    <div>
      <div className="flex items-center justify-between text-xs text-ink-800/60 mb-1">
        <span>{label}</span>
        <span className="tabular-nums">{liveValue}</span>
      </div>
      <div className="h-2 rounded-full bg-white/70 overflow-hidden">
        <div className={`h-full rounded-full transition-all ${color}`} style={{ width: `${Math.max(0, Math.min(100, liveValue))}%` }} />
      </div>
      {onChange && (
        <input
          type="range"
          min={0}
          max={100}
          value={liveValue}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-full mt-1 accent-sakura-500 cursor-pointer"
        />
      )}
    </div>
  );
}

function moodModeColor(kind: MoodReport['sessions'][number]['mode']['kind']): string {
  switch (kind) {
    case '生气': return 'bg-red-400/90 text-white';
    case '低落': return 'bg-slate-400/90 text-white';
    case '困倦': return 'bg-indigo-300/90 text-white';
    case '撒娇': return 'bg-pink-400/90 text-white';
    default: return 'bg-sky2-400/80 text-white';
  }
}

function SessionListItem({
  s, active, onSelect,
}: {
  s: MoodReport['sessions'][number];
  active: boolean;
  onSelect: () => void;
}) {
  const lastSeen = new Date(s.state.updatedAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const tip = s.sessionType === 'dm' ? '私聊' : '群聊';
  const affinityCount = s.affinity?.length ?? Object.keys(s.state.affinity).length;
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full text-left rounded-2xl px-3 py-2.5 border transition ${
        active
          ? 'bg-gradient-to-r from-sakura-100 to-sky2-100 border-sakura-400/60 shadow-soft'
          : 'bg-white/60 border-sakura-300/30 hover:bg-white hover:border-sakura-300/60'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-ink-900 truncate flex-1">{s.sessionName}</span>
        <span className={`text-[10px] shrink-0 px-2 py-0.5 rounded-full font-medium ${active ? 'bg-white/80' : moodModeColor(s.mode.kind)}`}>
          {s.mode.kind}
        </span>
      </div>
      <div className="flex items-center gap-2 mt-1 text-[10px] text-ink-800/45">
        <span className="shrink-0">{tip}</span>
        <span className="flex-1 truncate text-ink-800/35">· {lastSeen}</span>
        <span className="shrink-0">❤{affinityCount}</span>
      </div>
      <div className="mt-2 h-1 rounded-full bg-white/70 overflow-hidden">
        <div
          className="h-full rounded-full bg-gradient-to-r from-sakura-400 to-sky2-400 transition-all"
          style={{ width: `${Math.max(0, Math.min(100, s.state.joy))}%` }}
        />
      </div>
    </button>
  );
}

function SessionDetail({
  s, onChange, onReset,
}: {
  s: MoodReport['sessions'][number];
  onChange: (patch: Partial<{ joy: number; stress: number; fatigue: number }>) => void;
  onReset: () => void;
}) {
  const lastSeen = new Date(s.state.updatedAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const affinityEntries = s.affinity ?? Object.entries(s.state.affinity).map(([uid, value]) => ({
    uid, nickname: uid.slice(-8), value,
  }));
  const affinityCount = affinityEntries.length;
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [local, setLocal] = useState({
    joy: Math.round(s.state.joy),
    stress: Math.round(s.state.stress),
    fatigue: Math.round(s.state.fatigue),
  });

  useEffect(() => {
    setLocal({
      joy: Math.round(s.state.joy),
      stress: Math.round(s.state.stress),
      fatigue: Math.round(s.state.fatigue),
    });
    setDirty(false);
  }, [s.key]);

  useEffect(() => {
    if (!dirty) return;
    setSaving(true);
    const t = setTimeout(() => {
      onChange(local);
      setSaving(false);
      setDirty(false);
    }, 300);
    return () => clearTimeout(t);
  }, [local, dirty]);

  const setField = (field: keyof typeof local, v: number) => {
    setLocal((prev) => ({ ...prev, [field]: v }));
    setDirty(true);
  };

  return (
    <div className="rounded-3xl bg-white/70 border border-sakura-300/40 p-6 space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-cream-200 text-ink-800/60">{s.sessionType === 'dm' ? '私聊' : '群聊'}</span>
            <div className="text-base font-bold text-ink-900">{s.sessionName}</div>
            {saving && <span className="text-[10px] text-sky2-500 animate-pulse">保存中…</span>}
          </div>
          <div className="text-[11px] text-ink-800/40 mt-1.5">
            key <code className="bg-white/70 px-1 rounded font-mono">{s.key.slice(0, 16)}…</code>
            · 最后更新 {lastSeen}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={onReset} className="text-[11px] px-3 py-1.5 rounded-full bg-cream-100 hover:bg-cream-200 border border-sakura-300/30 text-ink-800/70 transition">
            重置到基线
          </button>
          <span className={`px-4 py-1.5 rounded-full text-xs font-medium ${moodModeColor(s.mode.kind)}`}>
            {s.mode.kind}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <Bar label="心情" value={local.joy} color="bg-gradient-to-r from-sakura-400 to-sky2-400" onChange={(v) => setField('joy', v)} />
        <Bar label="压力" value={local.stress} color="bg-gradient-to-r from-amber-300 to-orange-400" onChange={(v) => setField('stress', v)} />
        <Bar label="疲惫" value={local.fatigue} color="bg-gradient-to-r from-indigo-300 to-indigo-500" onChange={(v) => setField('fatigue', v)} />
      </div>

      {s.mode.hint && (
        <div className="text-xs text-ink-800/60 italic bg-cream-100/60 rounded-xl px-3 py-2 border border-sakura-300/30">
          💭 {s.mode.hint}
        </div>
      )}

      {affinityCount > 0 && (
        <div className="space-y-2">
          <div className="text-xs text-ink-800/50 font-medium">对人好感 ({affinityCount})</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {affinityEntries.map((e) => (
              <div key={e.uid} className="flex items-center gap-2 bg-white/50 rounded-xl px-2 py-1.5">
                <span className="text-[11px] text-ink-900 font-medium shrink-0 max-w-[7rem] truncate" title={e.uid}>{e.nickname}</span>
                <div className="flex-1 h-1.5 rounded-full bg-cream-200 overflow-hidden">
                  <div className="h-full rounded-full bg-gradient-to-r from-sakura-300 to-sakura-500" style={{ width: `${Math.max(0, Math.min(100, e.value))}%` }} />
                </div>
                <span className="text-[10px] text-ink-800/50 tabular-nums shrink-0">{Math.round(e.value)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function Inner() {
  const [tab, setTab] = useState<Tab>('mood');
  const [evolution, setEvolution] = useState<EvolutionNote[]>([]);
  const [memories, setMemories] = useState<CoreMemory[]>([]);
  const [mood, setMood] = useState<MoodReport | null>(null);
  const [draft, setDraft] = useState('');
  const [err, setErr] = useState('');
  const [pendingDelete, setPendingDelete] = useState('');
  const [moodSelected, setMoodSelected] = useState<string>('');
  const [moodQuery, setMoodQuery] = useState('');

  const load = async () => {
    setErr('');
    try {
      if (tab === 'evolution') {
        setEvolution(await api<EvolutionNote[]>('/api/inner/evolution'));
      } else if (tab === 'memory') {
        setMemories(await api<CoreMemory[]>('/api/inner/memories'));
      } else {
        setMood(await api<MoodReport>('/api/inner/mood'));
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

      {tab === 'mood' && (
        <div className="space-y-4">
          {!mood?.enabled && (
            <div className="rounded-2xl bg-cream-100/60 border border-sakura-300/40 p-5 text-center text-sm text-ink-800/60">
              情绪状态机未启用。在 Config → 人格 Tab 或 engine 配置里把 <code className="bg-white/70 px-1 rounded">mood.enabled</code> 设为 true。
            </div>
          )}
          {mood?.enabled && mood.sessions.length === 0 && (
            <Empty text="还没有会话状态。跟她多聊两句就会自动生成～" />
          )}
          {mood?.enabled && mood.sessions.length > 0 && (() => {
            const filtered = mood.sessions.filter((s) => {
              if (!moodQuery.trim()) return true;
              const q = moodQuery.trim().toLowerCase();
              if (s.sessionName.toLowerCase().includes(q)) return true;
              if (s.mode.kind.includes(q)) return true;
              return false;
            });
            const selected = moodSelected
              ? mood.sessions.find((s) => s.key === moodSelected) ?? filtered[0]
              : filtered[0];
            return (
              <div className="grid gap-4 md:grid-cols-[18rem_1fr]">
                <div className="space-y-2">
                  <input
                    className="input w-full"
                    placeholder="搜索群名 / 情绪档位…"
                    value={moodQuery}
                    onChange={(e) => setMoodQuery(e.target.value)}
                  />
                  <div className="flex items-center justify-between text-[11px] text-ink-800/40 px-1">
                    <span>共 {filtered.length} / {mood.sessions.length} 个会话</span>
                  </div>
                  <div className="max-h-[32rem] overflow-auto pr-1 space-y-2">
                    {filtered.length === 0 && (
                      <div className="text-center text-xs text-ink-800/40 py-6">没有匹配的会话</div>
                    )}
                    {filtered.map((s) => (
                      <SessionListItem
                        key={s.key}
                        s={s}
                        active={selected?.key === s.key}
                        onSelect={() => setMoodSelected(s.key)}
                      />
                    ))}
                  </div>
                </div>
                {selected ? (
                  <SessionDetail
                    s={selected}
                    onChange={async (patch) => {
                      try {
                        await api(`/api/inner/mood`, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ key: selected.key, ...patch }),
                        });
                      } catch {}
                    }}
                    onReset={async () => {
                      try {
                        await api('/api/inner/mood/reset', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ key: selected.key }),
                        });
                        await load();
                      } catch {}
                    }}
                  />
                ) : (
                  <div className="rounded-3xl border border-dashed border-sakura-300/50 bg-white/40 p-10 text-center text-sm text-ink-800/50">
                    从左边选一个会话看详情～
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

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
