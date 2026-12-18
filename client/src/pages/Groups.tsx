import { useEffect, useState } from 'react';
import {
  App as AntdApp,
  Button,
  Card,
  Collapse,
  Descriptions,
  Empty,
  Input,
  List,
  Modal,
  Segmented,
  Select,
  Space,
  Switch,
  Tag,
  Typography,
} from 'antd';
import {
  BookOutlined,
  BulbOutlined,
  CloseOutlined,
  DeleteOutlined,
  EditOutlined,
  HistoryOutlined,
  MessageOutlined,
  MutedOutlined,
  PlusOutlined,
  ReloadOutlined,
  RobotOutlined,
  SaveOutlined,
  SyncOutlined,
  TagsOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons';
import {
  api, confirmPendingAlias, ignorePendingAlias, fetchGroupState,
  type GroupProfile, type GroupState,
} from '../api';
import PageHeader from '../components/PageHeader';

const { Text, Title } = Typography;

export default function Groups() {
  const { message, modal } = AntdApp.useApp();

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
  const [nickDraft, setNickDraft] = useState<{ uid: string; nick: string } | null>(null);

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
      message.success('配置已保存');
    } finally {
      setSaving(false);
    }
  };

  const remove = () => {
    if (!selected) return;
    const target = selected;
    modal.confirm({
      title: '删除群配置',
      content: `确定删除「${target.name}」的全部配置？印象、称呼、别名都会一起清掉，无法恢复。`,
      okText: '删除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        await api(`/api/groups/${target.guildId}`, { method: 'DELETE' });
        setSelected(null);
        await reload();
        message.success('已删除群配置');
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
      if (r.ok) message.success('已整理并归档');
      else message.warning('这次没整理成功：可能是最近消息太少，或模型暂时不可用');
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
    if (!uid) { message.warning('请先从下拉里选择要绑定到谁'); return; }
    const r = await confirmPendingAlias(selected.guildId, name, uid);
    if (r.data) setSelected(r.data);
    await reload();
    message.success(`已把「${name}」加入该成员的别名`);
  };
  const ignorePending = async (name: string) => {
    if (!selected) return;
    const r = await ignorePendingAlias(selected.guildId, name);
    if (r.data) setSelected(r.data);
    await reload();
    message.info(`已忽略「${name}」`);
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
  const setTopics = (topics: string[]) => {
    if (!selected) return;
    setSelected({ ...selected, topics });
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
    message.success('群聊名称已更新');
  };

  // 群聊和私聊分成两个 Tab
  const groupList = groups.filter((g) => g.kind !== 'dm');
  const dmList = groups.filter((g) => g.kind === 'dm');
  const shown = tab === 'dm' ? dmList : groupList;

  return (
    <div style={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <PageHeader
        title="聊天管理"
        description="群印象、称呼与黑话"
        icon={<TeamOutlined />}
      />

      <div className="flex gap-4" style={{ flex: 1, minHeight: 0 }}>
        {/* 会话列表 */}
        <Card
          size="small"
          style={{ width: 280, flexShrink: 0, height: '100%', display: 'flex', flexDirection: 'column' }}
          styles={{ body: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } }}
        >
          <div className="flex items-center justify-between" style={{ marginBottom: 8 }}>
            <SegmentedTabs
              value={tab}
              groupCount={groupList.length}
              dmCount={dmList.length}
              onChange={(v) => { setTab(v); setSelected(null); }}
            />
            <Button
              type="text"
              size="small"
              icon={<ReloadOutlined />}
              title="刷新列表"
              onClick={() => void reload()}
            />
          </div>

          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
            {shown.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={(
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {tab === 'dm'
                      ? '还没有私聊记录，有人私聊机器人一次就会自动出现'
                      : '暂无群配置，等机器人被某个群 @ 一次，就会自动创建'}
                  </Text>
                )}
              />
            ) : (
              <List
                size="small"
                split={false}
                dataSource={shown}
                renderItem={(g) => {
                  const active = selected?.guildId === g.guildId;
                  return (
                    <List.Item
                      onClick={() => setSelected(g)}
                      style={{
                        display: 'block',
                        padding: '8px 10px',
                        marginBottom: 6,
                        borderRadius: 10,
                        cursor: 'pointer',
                        border: `1px solid ${active ? '#6E62B8' : 'transparent'}`,
                        background: active ? 'rgba(110, 98, 184, 0.08)' : 'transparent',
                        transition: 'all .2s',
                      }}
                    >
                      <div className="flex items-center gap-1">
                        <Text type={g.paused ? 'secondary' : undefined}>
                          {g.paused ? <MutedOutlined /> : <MessageOutlined />}
                        </Text>
                        <Text strong ellipsis style={{ flex: 1, fontSize: 13 }}>{g.name}</Text>
                        {g.kind === 'dm' && <Tag color="blue" style={{ marginInlineEnd: 0 }}>私聊</Tag>}
                        <Button
                          type="text"
                          size="small"
                          icon={<EditOutlined />}
                          title="修改群聊名称"
                          onClick={(e) => { e.stopPropagation(); openRename(g); }}
                        />
                      </div>
                      <Text type="secondary" className="font-mono" style={{ fontSize: 10, display: 'block', wordBreak: 'break-all' }}>
                        {g.kind === 'dm' ? '会话ID' : '群ID'}：{g.guildId}
                      </Text>
                      <Text type="secondary" style={{ fontSize: 10, display: 'block' }}>
                        最近活跃 {new Date(g.lastActiveAt).toLocaleString()}
                      </Text>
                    </List.Item>
                  );
                }}
              />
            )}
          </div>
        </Card>

        {/* 群详情 */}
        <section style={{ flex: 1, minWidth: 0, height: '100%', minHeight: 0, overflowY: 'auto', paddingRight: 4 }}>
          {!selected ? (
            <Card>
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={(
                  <div>
                    <Title level={5} style={{ marginBottom: 4 }}>
                      {tab === 'dm' ? '选择一个人开始配置' : '选择一个群开始配置'}
                    </Title>
                    <Text type="secondary" style={{ fontSize: 13 }}>
                      {tab === 'dm'
                        ? '左侧点一个私聊对象，就能设私下称呼、别名和关系印象'
                        : '左侧列表里点一个群，就能改它的印象、黑话、昵称映射'}
                    </Text>
                  </div>
                )}
              />
            </Card>
          ) : (
            <div className="space-y-4">
              <Card size="small">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div style={{ flex: 1, minWidth: 200 }}>
                    <Input
                      variant="borderless"
                      value={selected.name}
                      onChange={(e) => setName(e.target.value)}
                      style={{ fontSize: 18, fontWeight: 600, paddingInline: 0 }}
                    />
                    <Text type="secondary" className="font-mono" style={{ fontSize: 12 }}>
                      {selected.guildId}
                    </Text>
                  </div>
                  <Space>
                    <Button danger icon={<DeleteOutlined />} onClick={remove}>删除配置</Button>
                    <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={() => void save()}>
                      保存
                    </Button>
                  </Space>
                </div>
              </Card>

              {/* 暂停开关 */}
              <Card size="small">
                <div className="flex items-center gap-3">
                  <Switch checked={!!selected.paused} onChange={setPaused} />
                  <div>
                    <Text strong style={{ display: 'block' }}>
                      <MutedOutlined /> {selected.kind === 'dm' ? '暂停和这个人的所有回复' : '暂停在这个群里的所有回复'}
                    </Text>
                    <Text type="secondary" style={{ fontSize: 11 }}>
                      {selected.kind === 'dm'
                        ? '机器人不会再回复这个人的私聊消息（全局配置不受影响）'
                        : '机器人不会再主动回复这个群里的 @ 消息（全局配置不受影响）'}
                    </Text>
                  </div>
                </div>
              </Card>

              {/* 群状态诊断（来自 QQ /bot_state）：私聊没有群状态，跳过 */}
              {selected.kind !== 'dm' && (
                <Card
                  size="small"
                  title={<Space><RobotOutlined /><span>群状态诊断</span></Space>}
                  extra={(
                    <Button
                      size="small"
                      icon={<ReloadOutlined />}
                      loading={gstate.loading}
                      onClick={() => selected && void loadState(selected.guildId)}
                    >
                      刷新
                    </Button>
                  )}
                >
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    机器人收不到非 @ 消息、或主动搭话失败时，先看这里。
                  </Text>
                  {gstate.error ? (
                    <div style={{ marginTop: 8 }}>
                      <Text type="danger" style={{ fontSize: 12 }}>读取失败：{gstate.error}</Text>
                    </div>
                  ) : !gstate.data ? (
                    <div style={{ marginTop: 8 }}>
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        {gstate.loading ? '正在读取…' : '暂无数据'}
                      </Text>
                    </div>
                  ) : (
                    <>
                      <Descriptions
                        size="small"
                        column={{ xs: 1, sm: 3 }}
                        style={{ marginTop: 12 }}
                        items={[
                          {
                            key: 'recv',
                            label: '全量消息',
                            children: (
                              <div>
                                <Text strong style={{ color: gstate.data.recvMsgSetting === 'all' ? '#52c41a' : '#faad14' }}>
                                  {gstate.data.recvMsgSetting === 'all' ? '已开启' : gstate.data.recvMsgSetting || '未知'}
                                </Text>
                                <div>
                                  <Text type="secondary" style={{ fontSize: 11 }}>
                                    {gstate.data.recvMsgSetting === 'all' ? '能听到群里所有聊天' : '只收 @ 消息'}
                                  </Text>
                                </div>
                              </div>
                            ),
                          },
                          {
                            key: 'role',
                            label: '机器人角色',
                            children: (
                              <div>
                                <Text strong>
                                  {gstate.data.role === 'owner' ? '群主' : gstate.data.role === 'admin' ? '管理员' : '普通成员'}
                                </Text>
                                <div>
                                  <Text type="secondary" style={{ fontSize: 11 }}>
                                    {gstate.data.role === 'member' ? '非管理员，无法禁言/审批' : '拥有群管理权限'}
                                  </Text>
                                </div>
                              </div>
                            ),
                          },
                          {
                            key: 'proactive',
                            label: '群接收主动消息',
                            children: (
                              <div>
                                <Text strong style={{ color: gstate.data.allowProactiveMsg ? '#52c41a' : '#faad14' }}>
                                  {gstate.data.allowProactiveMsg ? '允许' : '未开启'}
                                </Text>
                                <div>
                                  <Text type="secondary" style={{ fontSize: 11 }}>
                                    平台返回的群维度状态，与手机 QQ 个人开关不同步；不影响 @ 回复
                                  </Text>
                                </div>
                              </div>
                            ),
                          },
                        ]}
                      />
                      {gstate.data.joinedAt && (
                        <Text type="secondary" style={{ fontSize: 11, display: 'block', marginTop: 8 }}>
                          入群时间：{new Date(gstate.data.joinedAt).toLocaleString()}
                        </Text>
                      )}
                    </>
                  )}
                </Card>
              )}

              {/* 群印象 */}
              <Card
                size="small"
                title={<Space><BulbOutlined /><span>{selected.kind === 'dm' ? '关系印象' : '群印象'}</span></Space>}
              >
                <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 8 }}>
                  {selected.kind === 'dm'
                    ? '一句话让模型知道你们是什么关系，例如：「他是我最信任的人，说话随意，喜欢被叫老爸」'
                    : '一句话让模型知道这个群是什么样的，例如：「这是一个二次元同好群，大家都是程序员，说话喜欢混中日英」'}
                </Text>
                <Input.TextArea
                  rows={3}
                  value={selected.impression}
                  onChange={(e) => setImpression(e.target.value)}
                  placeholder={selected.kind === 'dm' ? '你们的关系是…' : '这个群的氛围是…'}
                />
                {selected.groupInfo && (
                  <Text type="secondary" style={{ fontSize: 11, display: 'block', marginTop: 8 }}>
                    官方资料：{selected.groupInfo.name}
                    {selected.groupInfo.memberNum ? ` · ${selected.groupInfo.memberNum} 人` : ''}
                    {selected.groupInfo.classText ? ` · ${selected.groupInfo.classText}` : ''}
                    {selected.groupInfo.tags?.length ? ` · ${selected.groupInfo.tags.join('、')}` : ''}
                  </Text>
                )}
              </Card>

              {/* 以下三块是群专属：私聊没有话题 / 黑话 / 群消息整理 */}
              {selected.kind !== 'dm' && (<>
                {/* 本群常聊话题（知识库标签） */}
                <Card
                  size="small"
                  title={<Space><TagsOutlined /><span>本群常聊话题</span></Space>}
                >
                  <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 8 }}>
                    填知识库里的标签（如「边狱公司」）。群消息命中这些话题时，会优先检索对应的知识库设定。
                  </Text>
                  <Select
                    mode="tags"
                    style={{ width: '100%' }}
                    value={selected.topics ?? []}
                    onChange={(vals) => setTopics(vals)}
                    placeholder="输入后回车添加，例如：边狱公司"
                    tokenSeparators={[',', '，']}
                  />
                </Card>

                {/* 黑话词典 */}
                <Card
                  size="small"
                  title={<Space><BookOutlined /><span>黑话词典</span></Space>}
                  extra={<Button size="small" icon={<PlusOutlined />} onClick={addJargon}>加一条</Button>}
                >
                  <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 8 }}>
                    模型看到这个群里有人说「草」，要知道是什么意思。这里的解释会直接进 prompt。
                  </Text>
                  {Object.keys(selected.jargon).length === 0 ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有黑话条目" />
                  ) : (
                    <div className="grid md:grid-cols-2 gap-2">
                      {Object.entries(selected.jargon).map(([word, meaning]) => (
                        <div
                          key={word}
                          style={{
                            border: '1px solid #E7E9F2', borderRadius: 10, padding: 10,
                            display: 'flex', alignItems: 'flex-start', gap: 8,
                          }}
                        >
                          <Tag color="purple" style={{ marginInlineEnd: 0, flexShrink: 0 }}>{word}</Tag>
                          <Text style={{ flex: 1 }}>{meaning}</Text>
                          <Button
                            type="text"
                            size="small"
                            danger
                            icon={<CloseOutlined />}
                            onClick={() => removeJargon(word)}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </>)}

              {/* 自动整理（群聊整理印象+黑话；私聊整理关系印象） */}
              <Card
                size="small"
                title={<Space><RobotOutlined /><span>自动整理</span></Space>}
                extra={(
                  <Button
                    size="small"
                    icon={<SyncOutlined />}
                    loading={digesting}
                    onClick={() => void digestNow()}
                  >
                    立即整理
                  </Button>
                )}
              >
                <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 8 }}>
                  {selected.kind === 'dm'
                    ? '每累计 30 条消息，机器人会自动总结你们的关系印象并归档。上面手填的关系印象优先级更高，自动结果只做补充。'
                    : '每累计 30 条群消息，机器人会用当前模型自动总结群印象、提取群黑话并归档。下面手填的群印象和黑话优先级更高，自动结果只做补充。'}
                </Text>

                {selected.auto ? (
                  <div className="space-y-3">
                    <div style={{ background: '#FAFAFC', border: '1px solid #E7E9F2', borderRadius: 10, padding: 10 }}>
                      <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 4 }}>
                        自动整理于 {new Date(selected.auto.updatedAt).toLocaleString()}
                      </Text>
                      <Text style={{ whiteSpace: 'pre-wrap' }}>{selected.auto.impression}</Text>
                    </div>
                    {Object.keys(selected.auto.jargon).length > 0 && (
                      <Space wrap size={[4, 4]}>
                        {Object.entries(selected.auto.jargon).map(([word, meaning]) => (
                          <Tag key={word} color="purple" title={meaning}>
                            {word}：{meaning}
                          </Tag>
                        ))}
                      </Space>
                    )}
                  </div>
                ) : (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={(
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        还没整理过（累计 30 条消息后自动整理，也可以点右上角立即整理）
                        {!!selected.digestPending && ` · 当前已累计 ${selected.digestPending} 条`}
                      </Text>
                    )}
                  />
                )}

                {selected.archive && selected.archive.length > 0 && (
                  <Collapse
                    ghost
                    style={{ marginTop: 12 }}
                    items={[{
                      key: 'archive',
                      label: (
                        <Space>
                          <HistoryOutlined />
                          历史归档（{selected.archive.length} 份，最近 {selected.archive.length} 次整理）
                        </Space>
                      ),
                      children: (
                        <div className="space-y-2" style={{ maxHeight: 256, overflowY: 'auto' }}>
                          {[...selected.archive].reverse().map((a, i) => (
                            <div key={i} style={{ background: '#FAFAFC', borderRadius: 8, padding: 8 }}>
                              <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 4 }}>
                                {new Date(a.at).toLocaleString()}
                              </Text>
                              <Text style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>{a.impression}</Text>
                              {Object.keys(a.jargon).length > 0 && (
                                <Text type="secondary" style={{ fontSize: 11, display: 'block', marginTop: 4 }}>
                                  {Object.entries(a.jargon).map(([k, v]) => `${k}=${v}`).join('；')}
                                </Text>
                              )}
                            </div>
                          ))}
                        </div>
                      ),
                    }]}
                  />
                )}
              </Card>

              {/* 昵称映射 */}
              <Card
                size="small"
                title={<Space><UserOutlined /><span>昵称映射</span></Space>}
                extra={<Button size="small" icon={<PlusOutlined />} onClick={addNickname}>加一条</Button>}
              >
                <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 8 }}>
                  {selected.kind === 'dm'
                    ? '机器人会自动登记对方并自动跟随 QQ 改名。称呼是你希望机器人怎么叫他，优先于昵称；称呼默认与群聊统一，打开「仅本群」则只在当前会话生效。'
                    : '机器人会自动登记群成员并自动跟随 QQ 改名。主昵称用于认人，手填后会锁定（不再被自动覆盖，可切换开关解锁）；别名收集了大家 @ 他时显示的名字，让模型能把「老王 / 小王」对上同一个人；称呼是你希望机器人怎么叫他，优先于主昵称。称呼默认跨群统一，打开「仅本群」则只在本群生效。'}
                </Text>
                {Object.keys(selected.nicknames).length === 0 ? (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={(
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        {selected.kind === 'dm'
                          ? '还没有记录，等对方发一条私聊就会自动登记，也可以点右上角「加一条」手动添加'
                          : '还没有昵称条目，等群里有人发言会自动登记，也可以点右上角「加一条」手动添加'}
                      </Text>
                    )}
                  />
                ) : (
                  <div className="grid md:grid-cols-2 gap-2">
                    {Object.entries(selected.nicknames).map(([uid, nick]) => {
                      const aliases = (selected.aliases?.[uid] ?? []).filter((a) => a !== nick);
                      const locked = !!selected.nicknameLocked?.[uid];
                      return (
                        <div key={uid} style={{ border: '1px solid #E7E9F2', borderRadius: 10, padding: 10 }}>
                          <div className="flex items-center justify-between gap-2">
                            <Tag color="magenta" style={{ marginInlineEnd: 0 }} title={uid}>{uid.slice(0, 10)}</Tag>
                            <Space size={4}>
                              <Switch
                                size="small"
                                checked={locked}
                                onChange={() => toggleLock(uid)}
                                checkedChildren="锁定"
                                unCheckedChildren="跟随"
                                title={locked ? '已锁定：不会被 QQ 改名覆盖' : '未锁定：会自动跟随 QQ 改名'}
                              />
                              <Button
                                type="text"
                                size="small"
                                danger
                                icon={<CloseOutlined />}
                                title="移除该成员的全部记录"
                                onClick={() => removeNickname(uid)}
                              />
                            </Space>
                          </div>
                          <Input
                            size="small"
                            style={{ marginTop: 8 }}
                            value={nick}
                            onChange={(e) => setNickname(uid, e.target.value)}
                            placeholder="主昵称（用于认人）"
                          />
                          {aliases.length > 0 && (
                            <div style={{ marginTop: 6 }}>
                              {aliases.map((a) => (
                                <Tag key={a} closable onClose={() => removeAlias(uid, a)} style={{ marginBottom: 4 }}>
                                  {a}
                                </Tag>
                              ))}
                            </div>
                          )}
                          <Space.Compact style={{ width: '100%', marginTop: 6 }}>
                            <Input
                              size="small"
                              value={aliasDraft[uid] ?? ''}
                              onChange={(e) => setAliasDraft({ ...aliasDraft, [uid]: e.target.value })}
                              onPressEnter={() => addAlias(uid, aliasDraft[uid] ?? '')}
                              placeholder="加别名，如 老王"
                            />
                            <Button
                              size="small"
                              disabled={!(aliasDraft[uid] ?? '').trim()}
                              onClick={() => addAlias(uid, aliasDraft[uid] ?? '')}
                            >
                              加
                            </Button>
                          </Space.Compact>
                          <div className="flex items-center gap-2" style={{ marginTop: 6 }}>
                            <Input
                              size="small"
                              style={{ flex: 1 }}
                              value={selected.addresses?.[uid] ?? ''}
                              onChange={(e) => setAddress(uid, e.target.value)}
                              placeholder="称呼（如 老爸，优先于主昵称）"
                            />
                            <Switch
                              size="small"
                              checked={!!selected.addressLocalOnly?.[uid]}
                              onChange={() => toggleLocalOnly(uid)}
                              checkedChildren="仅本群"
                              unCheckedChildren="跨群"
                              title="打开后这个称呼只在本群生效，不跨群同步，也不会被其他群覆盖"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>

              {/* 待确认的别名建议 */}
              {selected.pendingAliases && selected.pendingAliases.length > 0 && (
                <Card size="small" title={<Space><BulbOutlined /><span>待确认的别名建议</span></Space>}>
                  <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 8 }}>
                    整理群聊时模型发现有人被用不同于显示名的方式称呼（如「老王」）。请确认绑定到谁——只有你确认后才会生效，避免把外号认错人。
                  </Text>
                  {selected.pendingAliases.map((a) => {
                    const suggestedUid = a.likelyName
                      ? Object.entries(selected.nicknames).find(([, n]) => n === a.likelyName)?.[0]
                      : undefined;
                    const chosen = pendingBind[a.name] ?? suggestedUid ?? '';
                    return (
                      <div
                        key={a.name}
                        className="flex items-center gap-2 flex-wrap"
                        style={{
                          border: '1px solid #FAE3B0', borderRadius: 10, padding: 10, marginBottom: 8,
                        }}
                      >
                        <Tag color="gold" style={{ marginInlineEnd: 0 }}>{a.name}</Tag>
                        {a.likelyName && (
                          <Text type="secondary" style={{ fontSize: 11 }}>模型推测指的是「{a.likelyName}」</Text>
                        )}
                        {a.evidence && (
                          <Text
                            type="secondary"
                            italic
                            ellipsis
                            style={{ fontSize: 11, maxWidth: 240 }}
                            title={a.evidence}
                          >
                            证据：{a.evidence}
                          </Text>
                        )}
                        <div style={{ flex: 1 }} />
                        <Select
                          size="small"
                          style={{ minWidth: 180 }}
                          value={chosen || undefined}
                          placeholder="— 绑定到谁？—"
                          onChange={(v) => setPendingBind({ ...pendingBind, [a.name]: v })}
                          options={Object.entries(selected.nicknames).map(([uid, n]) => ({
                            value: uid,
                            label: `${n}（${uid.slice(0, 8)}…）`,
                          }))}
                        />
                        <Button
                          size="small"
                          type="primary"
                          disabled={!chosen}
                          onClick={() => void confirmPending(a.name, suggestedUid)}
                        >
                          确认
                        </Button>
                        <Button size="small" onClick={() => void ignorePending(a.name)}>忽略</Button>
                      </div>
                    );
                  })}
                </Card>
              )}
            </div>
          )}
        </section>
      </div>

      {/* 修改群聊名称 */}
      <Modal
        open={!!renameDraft}
        title="修改群聊名称"
        okText="保存"
        cancelText="取消"
        onOk={() => void submitRename()}
        onCancel={() => setRenameDraft(null)}
        okButtonProps={{ disabled: !renameDraft?.name.trim() }}
      >
        <Input
          autoFocus
          value={renameDraft?.name ?? ''}
          onChange={(e) => renameDraft && setRenameDraft({ ...renameDraft, name: e.target.value })}
          onPressEnter={() => void submitRename()}
          placeholder="例如：家庭群"
        />
        <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 8 }}>
          名称会显示在群列表和注入模型的小组资料里；群ID 保持单独展示。
        </Text>
      </Modal>

      {/* 添加群黑话 */}
      <Modal
        open={!!jargonDraft}
        title="添加群黑话"
        okText="添加"
        cancelText="取消"
        onOk={submitJargon}
        onCancel={() => setJargonDraft(null)}
        okButtonProps={{ disabled: !jargonDraft?.word.trim() || !jargonDraft?.meaning.trim() }}
      >
        <Text type="secondary" style={{ fontSize: 12 }}>黑话词</Text>
        <Input
          autoFocus
          style={{ marginTop: 4, marginBottom: 12 }}
          value={jargonDraft?.word ?? ''}
          onChange={(e) => jargonDraft && setJargonDraft({ ...jargonDraft, word: e.target.value })}
          placeholder="例如：派派"
        />
        <Text type="secondary" style={{ fontSize: 12 }}>在这个群里的意思</Text>
        <Input
          style={{ marginTop: 4 }}
          value={jargonDraft?.meaning ?? ''}
          onChange={(e) => jargonDraft && setJargonDraft({ ...jargonDraft, meaning: e.target.value })}
          onPressEnter={submitJargon}
          placeholder="例如：Apex 游戏"
        />
      </Modal>

      {/* 添加昵称映射 */}
      <Modal
        open={!!nickDraft}
        title="添加昵称映射"
        okText="添加"
        cancelText="取消"
        onOk={submitNickname}
        onCancel={() => setNickDraft(null)}
        okButtonProps={{ disabled: !nickDraft?.uid.trim() || !nickDraft?.nick.trim() }}
      >
        <Text type="secondary" style={{ fontSize: 12 }}>用户 ID（userId）</Text>
        <Input
          autoFocus
          className="font-mono"
          style={{ marginTop: 4, marginBottom: 12 }}
          value={nickDraft?.uid ?? ''}
          onChange={(e) => nickDraft && setNickDraft({ ...nickDraft, uid: e.target.value })}
          placeholder="QQ 用户 openid"
        />
        <Text type="secondary" style={{ fontSize: 12 }}>昵称（用于认人）</Text>
        <Input
          style={{ marginTop: 4 }}
          value={nickDraft?.nick ?? ''}
          onChange={(e) => nickDraft && setNickDraft({ ...nickDraft, nick: e.target.value })}
          onPressEnter={submitNickname}
          placeholder="群里大家都叫他什么"
        />
      </Modal>
    </div>
  );
}

/* 群聊 / 私聊切换（AntD Segmented 封装，带数量） */
function SegmentedTabs({
  value, groupCount, dmCount, onChange,
}: {
  value: 'group' | 'dm';
  groupCount: number;
  dmCount: number;
  onChange: (v: 'group' | 'dm') => void;
}) {
  return (
    <Segmented
      size="small"
      value={value}
      onChange={(v) => onChange(v as 'group' | 'dm')}
      options={[
        { value: 'group', label: `群聊 ${groupCount}` },
        { value: 'dm', label: `私聊 ${dmCount}` },
      ]}
    />
  );
}
