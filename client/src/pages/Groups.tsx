import { useEffect, useState } from 'react';
import { api, type GroupProfile } from '../api';

export default function Groups() {
  const [groups, setGroups] = useState<GroupProfile[]>([]);
  const [selected, setSelected] = useState<GroupProfile | null>(null);
  const [saving, setSaving] = useState(false);

  const reload = async () => {
    const list = await api<GroupProfile[]>('/api/groups').catch(() => []);
    setGroups(list);
    if (selected) {
      const fresh = list.find((g) => g.guildId === selected.guildId);
      if (fresh) setSelected(fresh);
    }
  };

  useEffect(() => { reload(); }, []);

  const save = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      const r = await api<{ data: GroupProfile }>(`/api/groups/${selected.guildId}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(selected),
      });
      setSelected(r.data);
      await reload();
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!selected) return;
    if (!confirm(`确定删除「${selected.name}」的全部配置？`)) return;
    await api(`/api/groups/${selected.guildId}`, { method: 'DELETE' });
    setSelected(null);
    await reload();
  };

  const setImpression = (v: string) => setSelected({ ...selected!, impression: v });
  const setName = (v: string) => setSelected({ ...selected!, name: v });
  const setPaused = (v: boolean) => setSelected({ ...selected!, paused: v });

  // 黑话编辑器
  const addJargon = () => {
    const word = prompt('黑话词：');
    if (!word || !selected) return;
    const meaning = prompt(`「${word}」是什么意思？`);
    if (!meaning) return;
    setSelected({ ...selected, jargon: { ...selected.jargon, [word]: meaning } });
  };
  const removeJargon = (k: string) => {
    if (!selected) return;
    const { [k]: _, ...rest } = selected.jargon;
    setSelected({ ...selected, jargon: rest });
  };

  // 昵称编辑器
  const addNickname = () => {
    if (!selected) return;
    const uid = prompt('用户 ID（userId）：');
    if (!uid) return;
    const nick = prompt(`用户 ${uid} 的外号：`);
    if (!nick) return;
    setSelected({ ...selected, nicknames: { ...selected.nicknames, [uid]: nick } });
  };
  const removeNickname = (k: string) => {
    if (!selected) return;
    const { [k]: _, ...rest } = selected.nicknames;
    setSelected({ ...selected, nicknames: rest });
  };

  return (
    <div className="flex gap-6 -mx-6 p-6">
      {/* 群列表 */}
      <aside className="w-64 shrink-0 sticky top-6 h-[calc(100vh-180px)] overflow-y-auto">
        <div className="glass rounded-3xl p-3 h-full">
          <div className="flex items-center justify-between mb-2 px-2">
            <span className="text-sm font-bold text-ink-900">💬 群聊列表</span>
            <button className="text-xs text-sky2-600 hover:text-sky2-500" onClick={reload}>🔄</button>
          </div>
          {groups.length === 0 && (
            <div className="text-xs text-ink-800/50 px-2 py-4 text-center">
              暂无群配置<br />等机器人被某个群 <b>@</b> 一次，就会自动创建
            </div>
          )}
          {groups.map((g) => {
            const active = selected?.guildId === g.guildId;
            return (
              <button
                key={g.guildId}
                onClick={() => setSelected(g)}
                className={`w-full text-left px-3 py-2 rounded-2xl mb-1 transition-all ${
                  active
                    ? 'bg-gradient-to-r from-sakura-400 to-sky2-500 text-white shadow-soft'
                    : 'hover:bg-white/60 text-ink-800'
                }`}
              >
                <div className="flex items-center gap-1">
                  <span>{g.paused ? '🔕' : '💬'}</span>
                  <span className="font-medium text-sm truncate">{g.name}</span>
                </div>
                <div className={`text-[10px] ${active ? 'text-white/70' : 'text-ink-800/40'} truncate`}>
                  {g.guildId.slice(0, 14)} · {new Date(g.lastActiveAt).toLocaleString()}
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* 群详情 */}
      <section className="flex-1 min-w-0 space-y-4">
        {!selected ? (
          <div className="glass rounded-3xl p-12 text-center">
            <div className="text-5xl mb-4">💬</div>
            <h3 className="font-bold text-ink-900 mb-2">选择一个群开始配置</h3>
            <p className="text-sm text-ink-800/60">
              左侧列表里点一个群，就能改它的印象、黑话、昵称映射
            </p>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <div>
                <input
                  className="input !w-auto !p-0 !border-0 !bg-transparent font-bold text-xl text-ink-900 focus:ring-0"
                  value={selected.name}
                  onChange={(e) => setName(e.target.value)}
                />
                <div className="text-xs text-ink-800/50 font-mono">{selected.guildId}</div>
              </div>
              <div className="flex gap-2">
                <button className="btn-ghost text-xs" onClick={remove}>🗑️ 删除配置</button>
                <button className="btn-primary" disabled={saving} onClick={save}>
                  {saving ? '保存中…' : '💾 保存'}
                </button>
              </div>
            </div>

            {/* 暂停开关 */}
            <label className="glass rounded-2xl p-4 flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={!!selected.paused}
                onChange={(e) => setPaused(e.target.checked)}
                className="accent-sakura-500 w-4 h-4"
              />
              <div>
                <div className="font-bold text-sm text-ink-900">🔕 暂停在这个群里的所有回复</div>
                <div className="text-[11px] text-ink-800/50">
                  机器人不会再主动回复这个群里的 @ 消息（全局配置不受影响）
                </div>
              </div>
            </label>

            {/* 群印象 */}
            <div className="glass rounded-2xl p-5">
              <h3 className="font-bold text-ink-900 mb-2">🌸 群印象</h3>
              <p className="text-xs text-ink-800/60 mb-3">
                一句话让模型知道这个群是什么样的：<br />
                例子：「这是一个二次元同好群，大家都是程序员，说话喜欢混中日英」
              </p>
              <textarea
                className="textarea"
                rows={3}
                value={selected.impression}
                onChange={(e) => setImpression(e.target.value)}
                placeholder="这个群的氛围是…"
              />
            </div>

            {/* 黑话词典 */}
            <div className="glass rounded-2xl p-5">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-bold text-ink-900">🗣️ 黑话词典</h3>
                <button className="btn-ghost !py-1 !px-3 text-xs" onClick={addJargon}>+ 加一条</button>
              </div>
              <p className="text-xs text-ink-800/60 mb-3">
                模型看到这个群里有人说「草」，要知道是什么意思。这里的解释会直接进 prompt。
              </p>
              {Object.keys(selected.jargon).length === 0 && (
                <div className="text-xs text-ink-800/50 text-center py-6">还没有黑话条目</div>
              )}
              <div className="grid md:grid-cols-2 gap-2">
                {Object.entries(selected.jargon).map(([word, meaning]) => (
                  <div key={word} className="rounded-2xl bg-white/60 border border-sakura-300/40 p-3 flex items-start gap-2">
                    <span className="chip bg-sky2-300/40 text-sky2-600 shrink-0">{word}</span>
                    <span className="text-sm text-ink-900 flex-1">{meaning}</span>
                    <button className="text-xs text-sakura-500 hover:text-sakura-500/70" onClick={() => removeJargon(word)}>×</button>
                  </div>
                ))}
              </div>
            </div>

            {/* 昵称映射 */}
            <div className="glass rounded-2xl p-5">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-bold text-ink-900">👥 昵称映射</h3>
                <button className="btn-ghost !py-1 !px-3 text-xs" onClick={addNickname}>+ 加一条</button>
              </div>
              <p className="text-xs text-ink-800/60 mb-3">
                让模型记住这个群里某个用户的外号。只对这个群生效。
              </p>
              {Object.keys(selected.nicknames).length === 0 && (
                <div className="text-xs text-ink-800/50 text-center py-6">还没有昵称条目</div>
              )}
              <div className="grid md:grid-cols-2 gap-2">
                {Object.entries(selected.nicknames).map(([uid, nick]) => (
                  <div key={uid} className="rounded-2xl bg-white/60 border border-sky2-400/40 p-3 flex items-start gap-2">
                    <span className="chip bg-sakura-300/40 text-sakura-500 shrink-0">{uid.slice(0, 10)}</span>
                    <span className="text-sm text-ink-900 flex-1">→ {nick}</span>
                    <button className="text-xs text-sakura-500 hover:text-sakura-500/70" onClick={() => removeNickname(uid)}>×</button>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
