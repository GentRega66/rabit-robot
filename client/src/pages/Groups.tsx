import { useEffect, useState } from 'react';
import {
  api, confirmPendingAlias, ignorePendingAlias, fetchGroupState,
  type GroupProfile, type GroupState,
} from '../api';
import { Icon } from '../components/NavIcon';

export default function Groups() {
  const [groups, setGroups] = useState<GroupProfile[]>([]);
  const [selected, setSelected] = useState<GroupProfile | null>(null);
  const [tab, setTab] = useState<'group' | 'dm'>('group');
  const [saving, setSaving] = useState(false);
  const [digesting, setDigesting] = useState(false);
  const [pendingBind, setPendingBind] = useState<Record<string, string>>({});
  const [gstate, setGstate] = useState<{ loading: boolean; data?: GroupState; error?: string }>({ loading: false });
  const [aliasDraft, setAliasDraft] = useState<Record<string, string>>({});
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

  // 选中群变化时拉一次实时状态（全量消息开关 / 角色 / 主动推送授权）
  const loadState = async (gid: string) => {
    setGstate({ loading: true });
    try {
      const r = await fetchGroupState(gid);
      setGstate({ loading: false, data: r.data, error: r.ok ? undefined : r.error });
    } catch (e: any) {
      setGstate({ loading: false, error: String(e?.message ?? e) });
    }
    // 群名/群资料是后端异步从 QQ 拉取的，刷新状态时顺带把这两项同步到界面
    const list = await api<GroupProfile[]>('/api/groups').catch(() => [] as GroupProfile[]);
    const fresh = list.find((g) => g.guildId === gid);
    if (fresh) {
      setSelected((prev) => prev && prev.guildId === gid
        ? { ...prev, name: fresh.name, groupInfo: fresh.groupInfo }
        : prev);
    }
  };
  useEffect(() => {
    if (selected) void loadState(selected.guildId);
    else setGstate({ loading: false });
  }, [selected?.guildId]);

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
      message: `确定删除「${target.name}」的全部配置？印象、称呼、别名都会一起清掉，无法恢复。`,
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

  // 别名编辑
  const addAlias = (uid: string, name: string) => {
    if (!selected) return;
    const n = name.trim();
    if (!n) return;
    const list = selected.aliases?.[uid] ?? [];
    if (list.includes(n)) return;
    setSelected({ ...selected, aliases: { ...(selected.aliases ?? {}), [uid]: [n, ...list] } });
    setAliasDraft({ ...aliasDraft, [uid]: '' });
  };
  const removeAlias = (uid: string, name: string) => {
    if (!selected) return;
    const list = (selected.aliases?.[uid] ?? []).filter((a) => a !== name);
    setSelected({ ...selected, aliases: { ...(selected.aliases ?? {}), [uid]: list } });
  };
  const toggleLock = (uid: string) => {
    if (!selected) return;
    const locked = { ...(selected.nicknameLocked ?? {}) };
    if (locked[uid]) delete locked[uid]; else locked[uid] = true;
    setSelected({ ...selected, nicknameLocked: locked });
  };
  // 称呼「仅本群」：勾选后不跨群同步，也不会被其他群的称呼覆盖
  const toggleLocalOnly = (uid: string) => {
    if (!selected) return;
    const m = { ...(selected.addressLocalOnly ?? {}) };
    if (m[uid]) delete m[uid]; else m[uid] = true;
    setSelected({ ...selected, addressLocalOnly: m });
  };

  // 待确认别名建议
  // 下拉框显示 chosen = pendingBind[a.name] ?? suggestedUid ?? ''
  // confirmPending 必须用同样的取值链，否则用户没手动改过下拉时 pendingBind 里没 key，uid 为空 → 直接 return
  const confirmPending = async (name: string, suggestedUid?: string) => {
    if (!selected) return;
    const uid = pendingBind[name] ?? suggestedUid;
    if (!uid) { flash('请先从下拉里选择要绑定到谁'); return; }
    const r = await confirmPendingAlias(selected.guildId, name, uid);
    if (r.data) setSelected(r.data);
    await reload();
    flash(`已把「${name}」加入该成员的别名`);
  };
  const ignorePending = async (name: string) => {
    if (!selected) return;
    const r = await ignorePendingAlias(selected.guildId, name);
    if (r.data) setSelected(r.data);
    await reload();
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
    setSelected({
      ...selected,
      nicknames: { ...selected.nicknames, [uid]: nick },
      nicknameLocked: { ...(selected.nicknameLocked ?? {}), [uid]: true },
    });
    setNickDraft(null);
  };
  // 手填主昵称即锁定，之后不再被 QQ 改名自动覆盖
  const setNickname = (uid: string, nick: string) =>
    setSelected({
      ...selected!,
      nicknames: { ...selected!.nicknames, [uid]: nick },
      nicknameLocked: { ...(selected!.nicknameLocked ?? {}), [uid]: true },
    });
  const setAddress = (uid: string, addr: string) =>
    setSelected({ ...selected!, addresses: { ...(selected!.addresses ?? {}), [uid]: addr } });
  const removeNickname = (k: string) => {
    if (!selected) return;
    const nickRest = { ...selected.nicknames };
    const addrRest = { ...(selected.addresses ?? {}) };
    const lockRest = { ...(selected.nicknameLocked ?? {}) };
    const aliasRest = { ...(selected.aliases ?? {}) };
    const localRest = { ...(selected.addressLocalOnly ?? {}) };
    delete nickRest[k]; delete addrRest[k]; delete lockRest[k]; delete aliasRest[k]; delete localRest[k];
    setSelected({ ...selected, nicknames: nickRest, addresses: addrRest, nicknameLocked: lockRest, aliases: aliasRest, addressLocalOnly: localRest });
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

  // 群聊和私聊分成两个 Tab
  const groupList = groups.filter((g) => g.kind !== 'dm');
  const dmList = groups.filter((g) => g.kind === 'dm');
  const shown = tab === 'dm' ? dmList : groupList;

  return (
    <div className="flex gap-6 -mx-6 p-6 h-full min-h-0">
      {/* 会话列表 */}
      <aside className="w-64 shrink-0 h-full min-h-0">
        <div className="glass rounded-3xl p-3 h-full flex flex-col min-h-0">
          <div className="flex items-center justify-between mb-2 px-1 shrink-0">
            <div className="flex gap-0.5 p-0.5 rounded-full bg-white/70">
              {([
                ['group', '群聊', groupList.length],
                ['dm', '人', dmList.length],
              ] as const).map(([id, label, n]) => (
                <button
                  key={id}
                  onClick={() => { setTab(id); setSelected(null); }}
                  className={`text-xs px-3 py-1 rounded-full transition ${
                    tab === id
                      ? 'bg-gradient-to-r from-sakura-400 to-sky2-500 text-white shadow-soft'
                      : 'text-ink-800/60 hover:text-ink-900'
                  }`}
                >
                  {label}{n > 0 && <span className="ml-1 opacity-70">{n}</span>}
                </button>
              ))}
            </div>
            <button className="text-xs text-sky2-600 hover:text-sky2-500 inline-flex items-center" onClick={reload}><Icon name="refresh" /></button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto pr-1">
            {shown.length === 0 && (
              <div className="text-xs text-ink-800/50 px-2 py-4 text-center">
                {tab === 'dm' ? (
                  <>还没有私聊记录<br />有人私聊机器人一次就会自动出现</>
                ) : (
                  <>暂无群配置<br />等机器人被某个群 <b>@</b> 一次，就会自动创建</>
                )}
              </div>
            )}
            {shown.map((g) => {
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
                  {g.kind === 'dm' && (
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full shrink-0 ${active ? 'bg-white/25 text-white' : 'bg-sky2-100 text-sky2-600'}`}>
                      私聊
                    </span>
                  )}
                  <button
                    className={`text-[11px] shrink-0 inline-flex items-center ${active ? 'text-white/80 hover:text-white' : 'text-ink-800/40 hover:text-sakura-500'}`}
                    title="修改群聊名称"
                    onClick={(e) => { e.stopPropagation(); openRename(g); }}
                  ><Icon name="pencil" /></button>
                </div>
                <div className={`text-[10px] font-mono break-all ${active ? 'text-white/70' : 'text-ink-800/45'}`}>
                  {g.kind === 'dm' ? '会话ID' : '群ID'}：{g.guildId}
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
            <h3 className="font-bold text-ink-900 mb-2">
              {tab === 'dm' ? '选择一个人开始配置' : '选择一个群开始配置'}
            </h3>
            <p className="text-sm text-ink-800/60">
              {tab === 'dm'
                ? '左侧点一个私聊对象，就能设私下称呼、别名和关系印象'
                : '左侧列表里点一个群，就能改它的印象、黑话、昵称映射'}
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
                <div className="font-bold text-sm text-ink-900 inline-flex items-center gap-1.5">
                  <Icon name="mute" /> {selected.kind === 'dm' ? '暂停和这个人的所有回复' : '暂停在这个群里的所有回复'}
                </div>
                <div className="text-[11px] text-ink-800/50">
                  {selected.kind === 'dm'
                    ? '机器人不会再回复这个人的私聊消息（全局配置不受影响）'
                    : '机器人不会再主动回复这个群里的 @ 消息（全局配置不受影响）'}
                </div>
              </div>
            </label>

            {/* 群状态诊断（来自 QQ /bot_state）：私聊没有群状态，跳过 */}
            {selected.kind !== 'dm' && (
            <div className="glass rounded-2xl p-5">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-bold text-ink-900 inline-flex items-center gap-1.5"><Icon name="robot" /> 群状态诊断</h3>
                <button
                  className="btn-ghost !py-1 !px-3 text-xs"
                  disabled={gstate.loading}
                  onClick={() => selected && loadState(selected.guildId)}
                >{gstate.loading ? '读取中…' : <><Icon name="refresh" /> 刷新</>}</button>
              </div>
              <p className="text-xs text-ink-800/60 mb-3">
                机器人收不到非 @ 消息、或主动搭话失败时，先看这里。
              </p>
              {gstate.error ? (
                <div className="text-xs text-sakura-500">读取失败：{gstate.error}</div>
              ) : !gstate.data ? (
                <div className="text-xs text-ink-800/50 py-2">{gstate.loading ? '正在读取…' : '暂无数据'}</div>
              ) : (
                <div className="grid sm:grid-cols-3 gap-2">
                  <div className="rounded-2xl bg-white/60 border border-sky2-400/30 p-3">
                    <div className="text-[11px] text-ink-800/50 mb-1">全量消息</div>
                    <div className={`text-sm font-bold ${gstate.data.recvMsgSetting === 'all' ? 'text-emerald-600' : 'text-amber-600'}`}>
                      {gstate.data.recvMsgSetting === 'all' ? '已开启' : gstate.data.recvMsgSetting || '未知'}
                    </div>
                    <div className="text-[10px] text-ink-800/40 mt-1">
                      {gstate.data.recvMsgSetting === 'all' ? '能听到群里所有聊天' : '只收 @ 消息'}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-white/60 border border-sky2-400/30 p-3">
                    <div className="text-[11px] text-ink-800/50 mb-1">机器人角色</div>
                    <div className="text-sm font-bold text-ink-900">
                      {gstate.data.role === 'owner' ? '群主' : gstate.data.role === 'admin' ? '管理员' : '普通成员'}
                    </div>
                    <div className="text-[10px] text-ink-800/40 mt-1">
                      {gstate.data.role === 'member' ? '非管理员，无法禁言/审批' : '拥有群管理权限'}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-white/60 border border-sky2-400/30 p-3">
                    <div className="text-[11px] text-ink-800/50 mb-1">群接收主动消息</div>
                    <div className={`text-sm font-bold ${gstate.data.allowProactiveMsg ? 'text-emerald-600' : 'text-amber-600'}`}>
                      {gstate.data.allowProactiveMsg ? '允许' : '未开启'}
                    </div>
                    <div className="text-[10px] text-ink-800/40 mt-1">
                      平台返回的群维度状态，与手机 QQ 个人开关不同步；不影响 @ 回复
                    </div>
                  </div>
                </div>
              )}
              {gstate.data?.joinedAt && (
                <div className="text-[10px] text-ink-800/40 mt-2">
                  入群时间：{new Date(gstate.data.joinedAt).toLocaleString()}
                </div>
              )}
            </div>
            )}

            {/* 群印象 */}
            <div className="glass rounded-2xl p-5">
              <h3 className="font-bold text-ink-900 mb-2 inline-flex items-center gap-1.5">
                <Icon name="sparkles" /> {selected.kind === 'dm' ? '关系印象' : '群印象'}
              </h3>
              <p className="text-xs text-ink-800/60 mb-3">
                {selected.kind === 'dm' ? (
                  <>一句话让模型知道你们是什么关系：<br />
                    例子：「他是我最信任的人，说话随意，喜欢被叫老爸」</>
                ) : (
                  <>一句话让模型知道这个群是什么样的：<br />
                    例子：「这是一个二次元同好群，大家都是程序员，说话喜欢混中日英」</>
                )}
              </p>
              <textarea
                className="textarea"
                rows={3}
                value={selected.impression}
                onChange={(e) => setImpression(e.target.value)}
                placeholder={selected.kind === 'dm' ? '你们的关系是…' : '这个群的氛围是…'}
              />
              {selected.groupInfo && (
                <div className="mt-2 text-[11px] text-ink-800/50">
                  官方资料：{selected.groupInfo.name}
                  {selected.groupInfo.memberNum ? ` · ${selected.groupInfo.memberNum} 人` : ''}
                  {selected.groupInfo.classText ? ` · ${selected.groupInfo.classText}` : ''}
                  {selected.groupInfo.tags?.length ? ` · ${selected.groupInfo.tags.join('、')}` : ''}
                </div>
              )}
            </div>

            {/* 以下三块是群专属：私聊没有话题 / 黑话 / 群消息整理 */}
            {selected.kind !== 'dm' && (<>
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

            </>)}

            {/* 自动整理（群聊整理印象+黑话；私聊整理关系印象） */}
            <div className="glass rounded-2xl p-5">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-bold text-ink-900 inline-flex items-center gap-1.5"><Icon name="robot" /> 自动整理</h3>
                <button className="btn-ghost !py-1 !px-3 text-xs" disabled={digesting} onClick={digestNow}>
                  {digesting ? '整理中…' : <><Icon name="sparkles" /> 立即整理</>}
                </button>
              </div>
              <p className="text-xs text-ink-800/60 mb-3">
                {selected.kind === 'dm'
                  ? '每累计 30 条消息，机器人会自动总结你们的关系印象并归档。上面手填的关系印象优先级更高，自动结果只做补充。'
                  : '每累计 30 条群消息，机器人会用当前模型自动总结群印象、提取群黑话并归档。下面手填的群印象和黑话优先级更高，自动结果只做补充。'}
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
              <div className="flex items-center justify-between mb-2 gap-2">
                <h3 className="font-bold text-ink-900 inline-flex items-center gap-1.5"><Icon name="users" /> 昵称映射</h3>
                <button className="btn-ghost !py-1 !px-3 text-xs" onClick={addNickname}>+ 加一条</button>
              </div>
              <p className="text-xs text-ink-800/60 mb-3">
                {selected.kind === 'dm'
                  ? <>机器人会自动登记对方并<b>自动跟随 QQ 改名</b>。<b>称呼</b>是你希望机器人怎么叫他，<b>优先于昵称</b>；称呼默认与群聊<b>统一</b>，勾选「仅本群」则只在当前会话生效。</>
                  : <>机器人会自动登记群成员并<b>自动跟随 QQ 改名</b>。<b>主昵称</b>用于认人，手填后会<b>锁定</b>（不再被自动覆盖，可点锁标解锁）；
                    <b>别名</b>收集了大家 @ 他时显示的名字，让模型能把"老王 / 小王"对上同一个人；<b>称呼</b>是你希望机器人怎么叫他，<b>优先于主昵称</b>。
                    称呼默认<b>跨群统一</b>（在 A 群设了，B 群自动沿用）；勾选「仅本群」则只在本群生效。</>}
              </p>
              {Object.keys(selected.nicknames).length === 0 && (
                <div className="text-xs text-ink-800/50 text-center py-6">
                  {selected.kind === 'dm'
                    ? '还没有记录，等对方发一条私聊就会自动登记，也可以点右上角「+ 加一条」手动添加'
                    : '还没有昵称条目，等群里有人发言会自动登记，也可以点右上角「+ 加一条」手动添加'}
                </div>
              )}
              <div className="grid md:grid-cols-2 gap-2">
                {Object.entries(selected.nicknames).map(([uid, nick]) => {
                  const aliases = (selected.aliases?.[uid] ?? []).filter((a) => a !== nick);
                  const locked = !!selected.nicknameLocked?.[uid];
                  return (
                    <div key={uid} className="rounded-2xl bg-white/60 border border-sky2-400/40 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="chip bg-sakura-300/40 text-sakura-500 shrink-0" title={uid}>{uid.slice(0, 10)}</span>
                        <div className="flex items-center gap-2">
                          <button
                            className={`text-[10px] px-1.5 py-0.5 rounded-lg ${locked ? 'bg-amber-300/50 text-amber-700' : 'bg-ink-900/5 text-ink-800/40'}`}
                            title={locked ? '已锁定：不会被 QQ 改名覆盖，点此解锁' : '未锁定：会自动跟随 QQ 改名，点此锁定'}
                            onClick={() => toggleLock(uid)}
                          >{locked ? '🔒 已锁定' : '🔓 未锁定'}</button>
                          <button className="text-xs text-sakura-500 hover:text-sakura-500/70" onClick={() => removeNickname(uid)}>×</button>
                        </div>
                      </div>
                      <input
                        className="input !py-1 !text-sm"
                        value={nick}
                        onChange={(e) => setNickname(uid, e.target.value)}
                        placeholder="主昵称（用于认人）"
                      />
                      {aliases.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {aliases.map((a) => (
                            <span key={a} className="chip bg-cream-200/60 text-ink-800/70 inline-flex items-center gap-1 !text-[10px] !py-0.5">
                              {a}
                              <button className="text-ink-800/40 hover:text-sakura-500" onClick={() => removeAlias(uid, a)}>×</button>
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="flex gap-1.5">
                        <input
                          className="input !py-1 !text-xs flex-1"
                          value={aliasDraft[uid] ?? ''}
                          onChange={(e) => setAliasDraft({ ...aliasDraft, [uid]: e.target.value })}
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addAlias(uid, aliasDraft[uid] ?? ''); } }}
                          placeholder="加别名，如 老王"
                        />
                        <button className="btn-ghost !py-1 !px-2 text-[11px]" disabled={!(aliasDraft[uid] ?? '').trim()} onClick={() => addAlias(uid, aliasDraft[uid] ?? '')}>加</button>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          className="input !py-1 !text-sm flex-1"
                          value={selected.addresses?.[uid] ?? ''}
                          onChange={(e) => setAddress(uid, e.target.value)}
                          placeholder="称呼（如 老爸，优先于主昵称）"
                        />
                        <label
                          className={`text-[10px] px-1.5 py-0.5 rounded-lg cursor-pointer shrink-0 ${selected.addressLocalOnly?.[uid] ? 'bg-amber-300/50 text-amber-700' : 'bg-ink-900/5 text-ink-800/40'}`}
                          title="勾选后这个称呼只在本群生效，不跨群同步，也不会被其他群覆盖"
                        >
                          <input
                            type="checkbox"
                            className="hidden"
                            checked={!!selected.addressLocalOnly?.[uid]}
                            onChange={() => toggleLocalOnly(uid)}
                          />
                          仅本群
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 待确认的别名建议 */}
            {selected.pendingAliases && selected.pendingAliases.length > 0 && (
              <div className="glass rounded-2xl p-5">
                <h3 className="font-bold text-ink-900 mb-2 inline-flex items-center gap-1.5"><Icon name="sparkles" /> 待确认的别名建议</h3>
                <p className="text-xs text-ink-800/60 mb-3">
                  整理群聊时模型发现有人被用不同于显示名的方式称呼（如「老王」）。请确认绑定到谁——<b>只有你确认后才会生效</b>，避免把外号认错人。
                </p>
                <div className="space-y-2">
                  {selected.pendingAliases.map((a) => {
                    const suggestedUid = a.likelyName
                      ? Object.entries(selected.nicknames).find(([, n]) => n === a.likelyName)?.[0]
                      : undefined;
                    const chosen = pendingBind[a.name] ?? suggestedUid ?? '';
                    return (
                      <div key={a.name} className="rounded-2xl bg-white/60 border border-amber-300/40 p-3 flex flex-wrap items-center gap-2">
                        <span className="chip bg-amber-300/40 text-amber-700">{a.name}</span>
                        {a.likelyName && <span className="text-[11px] text-ink-800/50">模型推测指的是「{a.likelyName}」</span>}
                        {a.evidence && <span className="text-[11px] text-ink-800/40 italic truncate max-w-xs" title={a.evidence}>证据：{a.evidence}</span>}
                        <div className="flex-1" />
                        <select
                          className="input !py-1 !text-xs w-auto"
                          value={chosen}
                          onChange={(e) => setPendingBind({ ...pendingBind, [a.name]: e.target.value })}
                        >
                          <option value="">— 绑定到谁？—</option>
                          {Object.entries(selected.nicknames).map(([uid, n]) => (
                            <option key={uid} value={uid}>{n}（{uid.slice(0, 8)}…）</option>
                          ))}
                        </select>
                        <button className="btn-ghost !py-1 !px-2 text-[11px] text-sky2-600" disabled={!chosen} onClick={() => confirmPending(a.name, suggestedUid)}>确认</button>
                        <button className="btn-ghost !py-1 !px-2 text-[11px] text-ink-800/40" onClick={() => ignorePending(a.name)}>忽略</button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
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
