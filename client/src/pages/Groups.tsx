import { useEffect, useState } from 'react';
import { api, type GroupProfile } from '../api';
import { Icon } from '../components/NavIcon';

export default function Groups() {
  const [groups, setGroups] = useState<GroupProfile[]>([]);
  const [selected, setSelected] = useState<GroupProfile | null>(null);
  const [saving, setSaving] = useState(false);
  const [digesting, setDigesting] = useState(false);
  const [renameDraft, setRenameDraft] = useState<{ guildId: string; name: string } | null>(null);
  const [jargonDraft, setJargonDraft] = useState<{ word: string; meaning: string } | null>(null);
  const [topicDraft, setTopicDraft] = useState('');
  const [nickDraft, setNickDraft] = useState<{ uid: string; nick: string } | null>(null);
  const [confirmState, setConfirmState] = useState<{ title: string; message: string; onConfirm: () => void } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const flash = (text: string) => {
    setNotice(text);
    setTimeout(() => setNotice(null), 3500);
  };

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

  const remove = () => {
    if (!selected) return;
    const target = selected;
    setConfirmState({
      title: '删除群配置',
      message: `确定删除「${target.name}」的全部配置？印象、黑话、昵称映射都会一起清掉，无法恢复。`,
      onConfirm: async () => {
        setConfirmState(null);
        await api(`/api/groups/${target.guildId}`, { method: 'DELETE' });
        setSelected(null);
        await reload();
        flash('已删除群配置');
      },
    });
  };

  const digestNow = async () => {
    if (!selected) return;
    setDigesting(true);
    try {
      const r = await api<{ ok: boolean; data: GroupProfile }>(
        `/api/groups/${selected.guildId}/digest`,
        { method: 'POST' },
      );
      if (r.data) setSelected(r.data);
      await reload();
      if (r.ok) flash('已整理并归档');
      else flash('这次没整理成功：可能是最近消息太少，或模型暂时不可用');
    } finally {
      setDigesting(false);
    }
  };

  const setImpression = (v: string) => setSelected({ ...selected!, impression: v });
  const setName = (v: string) => setSelected({ ...selected!, name: v });
  const setPaused = (v: boolean) => setSelected({ ...selected!, paused: v });

  // 黑话编辑器
  const addJargon = () => {
    if (!selected) return;
    setJargonDraft({ word: '', meaning: '' });
  };
  const submitJargon = () => {
    if (!selected || !jargonDraft) return;
    const word = jargonDraft.word.trim();
    const meaning = jargonDraft.meaning.trim();
    if (!word || !meaning) return;
    setSelected({ ...selected, jargon: { ...selected.jargon, [word]: meaning } });
    setJargonDraft(null);
  };
  const removeJargon = (k: string) => {
    if (!selected) return;
    const { [k]: _, ...rest } = selected.jargon;
    setSelected({ ...selected, jargon: rest });
  };

  // 本群常聊话题（知识库标签）
  const addTopic = () => {
    if (!selected) return;
    const t = topicDraft.trim();
    if (!t) return;
    const topics = selected.topics ?? [];
    if (!topics.includes(t)) setSelected({ ...selected, topics: [...topics, t] });
    setTopicDraft('');
  };
  const removeTopic = (t: string) => {
    if (!selected) return;
    setSelected({ ...selected, topics: (selected.topics ?? []).filter((x) => x !== t) });
  };

  // 昵称编辑器
  const addNickname = () => {
    if (!selected) return;
    setNickDraft({ uid: '', nick: '' });
  };
  const submitNickname = () => {
    if (!selected || !nickDraft) return;
    const uid = nickDraft.uid.trim();
    const nick = nickDraft.nick.trim();
    if (!uid || !nick) return;
    setSelected({ ...selected, nicknames: { ...selected.nicknames, [uid]: nick } });
    setNickDraft(null);
  };
  const setNickname = (uid: string, nick: string) =>
    setSelected({ ...selected!, nicknames: { ...selected!.nicknames, [uid]: nick } });
  const setAddress = (uid: string, addr: string) =>
    setSelected({ ...selected!, addresses: { ...(selected!.addresses ?? {}), [uid]: addr } });
  const removeNickname = (k: string) => {
    if (!selected) return;
    const nickRest = { ...selected.nicknames };
    const addrRest = { ...(selected.addresses ?? {}) };
    delete nickRest[k];
    delete addrRest[k];
    setSelected({ ...selected, nicknames: nickRest, addresses: addrRest });
  };

  const openRename = (g: GroupProfile) => setRenameDraft({ guildId: g.guildId, name: g.name });

  const submitRename = async () => {
    if (!renameDraft) return;
    const name = renameDraft.name.trim();
    if (!name) return;
    const r = await api<{ data: GroupProfile }>(`/api/groups/${renameDraft.guildId}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    if (selected?.guildId === renameDraft.guildId && r.data) setSelected(r.data);
    setRenameDraft(null);
    await reload();
    flash('群聊名称已更新');
  };

  return (
    <div className="flex gap-6 -mx-6 p-6 h-full min-h-0">
      {/* 群列表 */}
      <aside className="w-64 shrink-0 h-full min-h-0">
        <div className="glass rounded-3xl p-3 h-full flex flex-col min-h-0">
          <div className="flex items-center justify-between mb-2 px-2 shrink-0">
            <span className="text-sm font-bold text-ink-900 inline-flex items-center gap-1.5">
              <Icon name="bubble" />
              群聊列表
            </span>
            <button className="text-xs text-sky2-600 hover:text-sky2-500 inline-flex items-center" onClick={reload}><Icon name="refresh" /></button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto pr-1">
            {groups.length === 0 && (
              <div className="text-xs text-ink-800/50 px-2 py-4 text-center">
                暂无群配置<br />等机器人被某个群 <b>@</b> 一次，就会自动创建
              </div>
            )}
            {groups.map((g) => {
            const active = selected?.guildId === g.guildId;
            return (
              <div
                key={g.guildId}
                onClick={() => setSelected(g)}
                className={`w-full text-left px-3 py-2 rounded-2xl mb-1 transition-all cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-sakura-400 to-sky2-500 text-white shadow-soft'
                    : 'hover:bg-white/60 text-ink-800'
                }`}
              >
                <div className="flex items-center gap-1">
                  <span>{g.paused ? <Icon name="mute" /> : <Icon name="bubble" />}</span>
                  <span className="font-medium text-sm truncate flex-1">{g.name}</span>
                  <button
                    className={`text-[11px] shrink-0 inline-flex items-center ${active ? 'text-white/80 hover:text-white' : 'text-ink-800/40 hover:text-sakura-500'}`}
                    title="修改群聊名称"
                    onClick={(e) => { e.stopPropagation(); openRename(g); }}
                  ><Icon name="pencil" /></button>
                </div>
                <div className={`text-[10px] font-mono break-all ${active ? 'text-white/70' : 'text-ink-800/45'}`}>
                  群ID：{g.guildId}
                </div>
                <div className={`text-[10px] ${active ? 'text-white/60' : 'text-ink-800/40'}`}>
                  最近活跃 {new Date(g.lastActiveAt).toLocaleString()}
                </div>
              </div>
            );
          })}
          </div>
        </div>
      </aside>

      {/* 群详情 */}
      <section className="flex-1 min-w-0 h-full min-h-0 overflow-y-auto space-y-4 pr-1">
        {notice && (
          <div className="glass rounded-2xl px-4 py-2.5 text-sm text-sky2-600 flex items-center gap-2">
            <Icon name="sparkles" /> {notice}
          </div>
        )}
        {!selected ? (
          <div className="glass rounded-3xl p-12 text-center">
            <Icon name="bubble" size={48} className="text-sakura-400 mx-auto mb-4" />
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
                <button className="btn-ghost text-xs" onClick={remove}><Icon name="trash" /> 删除配置</button>
                <button className="btn-primary" disabled={saving} onClick={save}>
                  {saving ? '保存中…' : <><Icon name="save" /> 保存</>}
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
                <div className="font-bold text-sm text-ink-900 inline-flex items-center gap-1.5"><Icon name="mute" /> 暂停在这个群里的所有回复</div>
                <div className="text-[11px] text-ink-800/50">
                  机器人不会再主动回复这个群里的 @ 消息（全局配置不受影响）
                </div>
              </div>
            </label>

            {/* 群印象 */}
            <div className="glass rounded-2xl p-5">
              <h3 className="font-bold text-ink-900 mb-2 inline-flex items-center gap-1.5"><Icon name="sparkles" /> 群印象</h3>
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

            {/* 本群常聊话题（知识库标签） */}
            <div className="glass rounded-2xl p-5">
              <h3 className="font-bold text-ink-900 mb-2 inline-flex items-center gap-1.5"><Icon name="kb" /> 本群常聊话题</h3>
              <p className="text-xs text-ink-800/60 mb-3">
                填知识库里的<b>标签</b>（如「边狱公司」）。群消息命中这些话题时，会优先检索对应的知识库设定。
              </p>
              <div className="flex flex-wrap gap-2 mb-2">
                {(selected.topics ?? []).length === 0 && (
                  <span className="text-xs text-ink-800/50">还没有话题，下面输入后点「添加」</span>
                )}
                {(selected.topics ?? []).map((t) => (
                  <span key={t} className="chip bg-sky2-300/40 text-sky2-600 inline-flex items-center gap-1">
                    {t}
                    <button className="text-sky2-600/70 hover:text-sakura-500" onClick={() => removeTopic(t)}>×</button>
                  </span>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  className="input !py-1 !text-sm flex-1"
                  value={topicDraft}
                  onChange={(e) => setTopicDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTopic(); } }}
                  placeholder="例如：边狱公司"
                />
                <button className="btn-ghost !py-1 !px-3 text-xs" disabled={!topicDraft.trim()} onClick={addTopic}>添加</button>
              </div>
            </div>

            {/* 黑话词典 */}
            <div className="glass rounded-2xl p-5">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-bold text-ink-900 inline-flex items-center gap-1.5"><Icon name="doc" /> 黑话词典</h3>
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

            {/* 自动整理 */}
            <div className="glass rounded-2xl p-5">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-bold text-ink-900 inline-flex items-center gap-1.5"><Icon name="robot" /> 自动整理</h3>
                <button className="btn-ghost !py-1 !px-3 text-xs" disabled={digesting} onClick={digestNow}>
                  {digesting ? '整理中…' : <><Icon name="sparkles" /> 立即整理</>}
                </button>
              </div>
              <p className="text-xs text-ink-800/60 mb-3">
                每累计 30 条群消息，机器人会用当前模型自动总结群印象、提取群黑话并归档。
                下面手填的群印象和黑话优先级更高，自动结果只做补充。
              </p>

              {selected.auto ? (
                <div className="space-y-3">
                  <div className="rounded-2xl bg-white/60 border border-sky2-400/30 p-3">
                    <div className="text-[11px] text-ink-800/50 mb-1">
                      自动整理于 {new Date(selected.auto.updatedAt).toLocaleString()}
                    </div>
                    <div className="text-sm text-ink-900 whitespace-pre-wrap">{selected.auto.impression}</div>
                  </div>
                  {Object.keys(selected.auto.jargon).length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {Object.entries(selected.auto.jargon).map(([word, meaning]) => (
                        <span key={word} className="chip bg-sky2-300/40 text-sky2-600" title={meaning}>
                          {word}：{meaning}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-xs text-ink-800/50 text-center py-6">
                  还没整理过（累计 30 条消息后自动整理，也可以点右上角立即整理）
                  {!!selected.digestPending && ` · 当前已累计 ${selected.digestPending} 条`}
                </div>
              )}

              {selected.archive && selected.archive.length > 0 && (
                <details className="mt-4 rounded-2xl border border-sakura-300/40 bg-cream-100/40">
                  <summary className="px-4 py-2 cursor-pointer text-xs text-ink-800/70 inline-flex items-center gap-1.5">
                    <Icon name="archive" /> 历史归档（{selected.archive.length} 份，最近 {selected.archive.length} 次整理）
                  </summary>
                  <div className="p-3 space-y-2 max-h-64 overflow-y-auto">
                    {[...selected.archive].reverse().map((a, i) => (
                      <div key={i} className="text-[11px] bg-white/60 rounded-xl p-2">
                        <div className="text-ink-800/50 mb-1">{new Date(a.at).toLocaleString()}</div>
                        <div className="text-ink-900 whitespace-pre-wrap">{a.impression}</div>
                        {Object.keys(a.jargon).length > 0 && (
                          <div className="text-ink-800/60 mt-1">
                            {Object.entries(a.jargon).map(([k, v]) => `${k}=${v}`).join('；')}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </div>

            {/* 昵称映射 */}
            <div className="glass rounded-2xl p-5">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-bold text-ink-900 inline-flex items-center gap-1.5"><Icon name="users" /> 昵称映射</h3>
                <button className="btn-ghost !py-1 !px-3 text-xs" onClick={addNickname}>+ 加一条</button>
              </div>
              <p className="text-xs text-ink-800/60 mb-3">
                机器人会自动登记群成员。<b>昵称</b>用于分辨"别人在说谁"；<b>称呼</b>是你希望机器人怎么叫他，
                <b>称呼优先于昵称</b>（例如填「老爸」）。留空则用昵称；改完保存即生效。
              </p>
              {Object.keys(selected.nicknames).length === 0 && (
                <div className="text-xs text-ink-800/50 text-center py-6">还没有昵称条目</div>
              )}
              <div className="grid md:grid-cols-2 gap-2">
                {Object.entries(selected.nicknames).map(([uid, nick]) => (
                  <div key={uid} className="rounded-2xl bg-white/60 border border-sky2-400/40 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="chip bg-sakura-300/40 text-sakura-500 shrink-0" title={uid}>{uid.slice(0, 10)}</span>
                      <button className="text-xs text-sakura-500 hover:text-sakura-500/70" onClick={() => removeNickname(uid)}>×</button>
                    </div>
                    <input
                      className="input !py-1 !text-sm"
                      value={nick}
                      onChange={(e) => setNickname(uid, e.target.value)}
                      placeholder="昵称（用于认人）"
                    />
                    <input
                      className="input !py-1 !text-sm"
                      value={selected.addresses?.[uid] ?? ''}
                      onChange={(e) => setAddress(uid, e.target.value)}
                      placeholder="称呼（如 老爸，优先于昵称）"
                    />
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </section>

      {renameDraft && (
        <Dialog
          title="修改群聊名称"
          onClose={() => setRenameDraft(null)}
          onConfirm={submitRename}
          confirmDisabled={!renameDraft.name.trim()}
          confirmText="保存"
        >
          <input
            autoFocus
            className="input"
            value={renameDraft.name}
            onChange={(e) => setRenameDraft({ ...renameDraft, name: e.target.value })}
            onKeyDown={(e) => { if (e.key === 'Enter') void submitRename(); }}
            placeholder="例如：家庭群"
          />
          <p className="text-xs text-ink-800/50">
            名称会显示在群列表和注入模型的小组资料里；群ID 保持单独展示。
          </p>
        </Dialog>
      )}

      {jargonDraft && (
        <Dialog
          title="添加群黑话"
          onClose={() => setJargonDraft(null)}
          onConfirm={submitJargon}
          confirmDisabled={!jargonDraft.word.trim() || !jargonDraft.meaning.trim()}
          confirmText="添加"
        >
          <div>
            <div className="text-xs text-ink-800/60 mb-1">黑话词</div>
            <input
              autoFocus
              className="input"
              value={jargonDraft.word}
              onChange={(e) => setJargonDraft({ ...jargonDraft, word: e.target.value })}
              placeholder="例如：派派"
            />
          </div>
          <div>
            <div className="text-xs text-ink-800/60 mb-1">在这个群里的意思</div>
            <input
              className="input"
              value={jargonDraft.meaning}
              onChange={(e) => setJargonDraft({ ...jargonDraft, meaning: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter') submitJargon(); }}
              placeholder="例如：Apex 游戏"
            />
          </div>
        </Dialog>
      )}

      {nickDraft && (
        <Dialog
          title="添加昵称映射"
          onClose={() => setNickDraft(null)}
          onConfirm={submitNickname}
          confirmDisabled={!nickDraft.uid.trim() || !nickDraft.nick.trim()}
          confirmText="添加"
        >
          <div>
            <div className="text-xs text-ink-800/60 mb-1">用户 ID（userId）</div>
            <input
              autoFocus
              className="input font-mono"
              value={nickDraft.uid}
              onChange={(e) => setNickDraft({ ...nickDraft, uid: e.target.value })}
              placeholder="QQ 用户 openid"
            />
          </div>
          <div>
            <div className="text-xs text-ink-800/60 mb-1">昵称（用于认人）</div>
            <input
              className="input"
              value={nickDraft.nick}
              onChange={(e) => setNickDraft({ ...nickDraft, nick: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter') submitNickname(); }}
              placeholder="群里大家都叫他什么"
            />
          </div>
        </Dialog>
      )}

      {confirmState && (
        <Dialog
          title={confirmState.title}
          onClose={() => setConfirmState(null)}
          onConfirm={confirmState.onConfirm}
          confirmText="删除"
          danger
        >
          <p className="text-sm text-ink-800/80 leading-relaxed">{confirmState.message}</p>
        </Dialog>
      )}
    </div>
  );
}

/* ---------- 通用弹窗 ---------- */

function Dialog({
  title, children, onClose, onConfirm, confirmText = '确定', confirmDisabled, danger,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  onConfirm: () => void;
  confirmText?: string;
  confirmDisabled?: boolean;
  danger?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-ink-900/40 backdrop-blur-sm" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        className="relative glass rounded-3xl p-6 w-full max-w-md shadow-2xl"
      >
        <h3 className="font-bold text-ink-900 text-lg mb-4">{title}</h3>
        <div className="space-y-3">{children}</div>
        <div className="mt-6 flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>取消</button>
          <button
            className={danger
              ? 'px-4 py-2 rounded-2xl text-sm font-medium text-white bg-red-500 hover:bg-red-600 disabled:opacity-50'
              : 'btn-primary'}
            disabled={confirmDisabled}
            onClick={onConfirm}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
