import { useEffect, useState } from 'react';
import {
  App as AntdApp,
  Alert,
  Badge,
  Button,
  Card,
  Empty,
  Input,
  Popconfirm,
  Progress,
  Slider,
  Space,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import {
  BookOutlined,
  CheckOutlined,
  CloseOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  HeartOutlined,
  PlusOutlined,
  RocketOutlined,
  SearchOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import { api, type EvolutionNote, type CoreMemory, type MoodReport } from '../api';
import PageHeader from '../components/PageHeader';

const { Text } = Typography;

type Tab = 'mood' | 'evolution' | 'memory';

const fmt = (ts: number) =>
  new Date(ts).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)));

function Bar({
  label, value, color, onChange,
}: {
  label: string;
  value: number;
  color: string;
  onChange?: (v: number) => void;
}) {
  const liveValue = clamp(value);
  return (
    <div>
      <div className="flex items-center justify-between" style={{ marginBottom: 2 }}>
        <Text type="secondary" style={{ fontSize: 12 }}>{label}</Text>
        <Text className="tabular-nums" style={{ fontSize: 12 }}>{liveValue}</Text>
      </div>
      <Progress percent={liveValue} strokeColor={color} showInfo={false} size="small" />
      {onChange && (
        <Slider
          min={0}
          max={100}
          value={liveValue}
          onChange={(v) => onChange(v)}
          tooltip={{ formatter: (v) => `${v}` }}
        />
      )}
    </div>
  );
}

function moodModeColor(kind: MoodReport['sessions'][number]['mode']['kind']): string {
  switch (kind) {
    case '生气': return 'red';
    case '低落': return 'default';
    case '困倦': return 'geekblue';
    case '撒娇': return 'magenta';
    default: return 'blue';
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
    <Card
      size="small"
      hoverable
      onClick={onSelect}
      style={{
        cursor: 'pointer',
        borderColor: active ? '#6E62B8' : undefined,
        background: active ? 'rgba(110, 98, 184, 0.06)' : undefined,
      }}
      styles={{ body: { padding: 10 } }}
    >
      <div className="flex items-center justify-between gap-2">
        <Text strong ellipsis style={{ flex: 1, fontSize: 13 }}>{s.sessionName}</Text>
        <Tag color={active ? 'purple' : moodModeColor(s.mode.kind)} style={{ marginInlineEnd: 0 }}>
          {s.mode.kind}
        </Tag>
      </div>
      <div className="flex items-center gap-2" style={{ marginTop: 4 }}>
        <Text type="secondary" style={{ fontSize: 10, flexShrink: 0 }}>{tip}</Text>
        <Text type="secondary" ellipsis style={{ fontSize: 10, flex: 1 }}>· {lastSeen}</Text>
        <Text type="secondary" style={{ fontSize: 10, flexShrink: 0 }}>❤{affinityCount}</Text>
      </div>
      <Progress
        percent={clamp(s.state.joy)}
        showInfo={false}
        size="small"
        strokeColor="#EFAFC6"
        style={{ margin: '4px 0 0' }}
      />
    </Card>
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
    <Card>
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <Space size={8} align="center">
            <Tag style={{ marginInlineEnd: 0 }}>{s.sessionType === 'dm' ? '私聊' : '群聊'}</Tag>
            <Text strong style={{ fontSize: 16 }}>{s.sessionName}</Text>
            {saving && (
              <Text type="secondary" style={{ fontSize: 10 }}>
                <SyncOutlined spin /> 保存中…
              </Text>
            )}
          </Space>
          <div style={{ marginTop: 6 }}>
            <Text type="secondary" style={{ fontSize: 11 }}>
              key <Text code style={{ fontSize: 11 }}>{s.key.slice(0, 16)}…</Text>
              {' · '}最后更新 {lastSeen}
            </Text>
          </div>
        </div>
        <Space>
          <Button size="small" onClick={onReset}>重置到基线</Button>
          <Tag color={moodModeColor(s.mode.kind)} style={{ marginInlineEnd: 0 }}>{s.mode.kind}</Tag>
        </Space>
      </div>

      <div className="grid grid-cols-3 gap-4" style={{ marginTop: 16 }}>
        <Bar label="心情" value={local.joy} color="#6E62B8" onChange={(v) => setField('joy', v)} />
        <Bar label="压力" value={local.stress} color="#FA8C16" onChange={(v) => setField('stress', v)} />
        <Bar label="疲惫" value={local.fatigue} color="#597EF7" onChange={(v) => setField('fatigue', v)} />
      </div>

      {s.mode.hint && (
        <Alert type="info" style={{ marginTop: 16 }} message={`💭 ${s.mode.hint}`} />
      )}

      {affinityCount > 0 && (
        <div style={{ marginTop: 16 }}>
          <Text type="secondary" style={{ fontSize: 12 }}>对人好感 ({affinityCount})</Text>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2" style={{ marginTop: 8 }}>
            {affinityEntries.map((e) => (
              <div key={e.uid} className="flex items-center gap-2">
                <Text ellipsis title={e.uid} style={{ fontSize: 12, width: 96, flexShrink: 0 }}>
                  {e.nickname}
                </Text>
                <Progress
                  percent={clamp(e.value)}
                  showInfo={false}
                  size="small"
                  strokeColor="#EFAFC6"
                  style={{ flex: 1, margin: 0, minWidth: 0 }}
                />
                <Text type="secondary" style={{ fontSize: 10, width: 28, textAlign: 'right', flexShrink: 0 }}>
                  {Math.round(e.value)}
                </Text>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

export default function Inner() {
  const { message } = AntdApp.useApp();

  const [tab, setTab] = useState<Tab>('mood');
  const [evolution, setEvolution] = useState<EvolutionNote[]>([]);
  const [memories, setMemories] = useState<CoreMemory[]>([]);
  const [mood, setMood] = useState<MoodReport | null>(null);
  const [draft, setDraft] = useState('');
  const [err, setErr] = useState('');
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
      message.success(status === 'accepted' ? '已同意，之后会注入人设' : '已驳回并丢弃');
      void load();
    } catch (e: any) {
      setErr(e?.message ?? '操作失败');
    }
  };

  const removeMemory = async (id: string) => {
    await api(`/api/inner/memories/${id}`, { method: 'DELETE' });
    message.success('已删除该条核心记忆');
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
      message.success('已添加核心记忆');
      void load();
    } catch (e: any) {
      setErr(e?.message ?? '添加失败');
    }
  };

  const pendingCount = evolution.filter((n) => n.status === 'pending').length;

  const moodPane = (
    <div className="space-y-4">
      {!mood?.enabled && (
        <Alert
          type="warning"
          showIcon
          message={(
            <span>
              情绪状态机未启用。在 Config → 人格 Tab 或 engine 配置里把 <Text code>mood.enabled</Text> 设为 true。
            </span>
          )}
        />
      )}
      {mood?.enabled && mood.sessions.length === 0 && (
        <Empty description="还没有会话状态。跟她多聊两句就会自动生成～" />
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
              <Input
                allowClear
                prefix={<SearchOutlined />}
                placeholder="搜索群名 / 情绪档位…"
                value={moodQuery}
                onChange={(e) => setMoodQuery(e.target.value)}
              />
              <Text type="secondary" style={{ fontSize: 11, display: 'block', paddingLeft: 4 }}>
                共 {filtered.length} / {mood.sessions.length} 个会话
              </Text>
              <div className="space-y-2" style={{ maxHeight: 512, overflow: 'auto', paddingRight: 4 }}>
                {filtered.length === 0 && (
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有匹配的会话" />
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
                    message.success('已重置到基线');
                    await load();
                  } catch {}
                }}
              />
            ) : (
              <Card>
                <Empty description="从左边选一个会话看详情～" />
              </Card>
            )}
          </div>
        );
      })()}
    </div>
  );

  const evolutionPane = (
    <div className="space-y-4">
      <Alert
        type="info"
        showIcon
        message="她自己提的性格调整会先进这里；只有你点「同意」的条目，才会注入她之后的人设。点「驳回」就永久丢弃。"
      />
      {evolution.length === 0 && (
        <Empty description="还没有进化草稿。等她学到新说法、发现自己说错话，才会写一条。" />
      )}
      {evolution.map((n) => (
        <Card key={n.id} size="small">
          <Space size={8} wrap>
            <Text type="secondary" style={{ fontSize: 12 }}>{fmt(n.at)}</Text>
            <Tag color="purple">{n.trait}</Tag>
            <StatusBadge status={n.status} />
          </Space>
          <Space direction="vertical" size={4} style={{ width: '100%', marginTop: 8 }}>
            {n.from && <Text type="secondary">原来：{n.from}</Text>}
            <Text>改成：<Text strong>{n.to}</Text></Text>
            {n.reason && <Text type="secondary">原因：{n.reason}</Text>}
          </Space>
          {n.status === 'pending' && (
            <div className="flex justify-end gap-2" style={{ marginTop: 12 }}>
              <Button icon={<CloseOutlined />} onClick={() => void decide(n.id, 'rejected')}>驳回</Button>
              <Button type="primary" icon={<CheckOutlined />} onClick={() => void decide(n.id, 'accepted')}>
                同意
              </Button>
            </div>
          )}
        </Card>
      ))}
    </div>
  );

  const memoryPane = (
    <div className="space-y-4">
      <Space.Compact style={{ width: '100%' }}>
        <Input
          placeholder="手动补一条核心记忆（不超过 30 字）"
          value={draft}
          maxLength={30}
          onChange={(e) => setDraft(e.target.value)}
          onPressEnter={() => void addMemory()}
        />
        <Button type="primary" icon={<PlusOutlined />} onClick={() => void addMemory()}>添加</Button>
      </Space.Compact>

      {memories.length === 0 && (
        <Empty description="还没有核心记忆。只有强烈情绪或关于你的重要决定，才会被记下来。" />
      )}

      <div className="grid md:grid-cols-2 gap-3">
        {memories.map((m) => (
          <Card key={m.id} size="small">
            <div className="flex items-start justify-between gap-3">
              <Text style={{ lineHeight: 1.7 }}>{m.text}</Text>
              <Popconfirm
                title="删除这条核心记忆？"
                okText="删除"
                cancelText="取消"
                okButtonProps={{ danger: true }}
                onConfirm={() => void removeMemory(m.id)}
              >
                <Button type="text" size="small" danger icon={<DeleteOutlined />} title="删除" />
              </Popconfirm>
            </div>
            <Space size={8} style={{ marginTop: 8 }}>
              <Text type="secondary" style={{ fontSize: 11 }}>
                {'❤'.repeat(m.emotion)}{'♡'.repeat(Math.max(0, 5 - m.emotion))}
              </Text>
              <Text type="secondary" style={{ fontSize: 11 }}>{fmt(m.at)}</Text>
              {m.source === 'subconscious' && <Tag color="blue">潜意识</Tag>}
              {m.source === 'manual' && <Tag>手动</Tag>}
            </Space>
          </Card>
        ))}
      </div>
    </div>
  );

  return (
    <div>
      <PageHeader
        title="内心"
        description="日记、进化与情绪状态"
        icon={<HeartOutlined />}
      />

      <Alert
        type="info"
        showIcon
        icon={<BookOutlined />}
        style={{ marginBottom: 16 }}
        message={(
          <span>
            日记是带锁的，控制台不展示内容。想看时在聊天里发 <Text code>/read note</Text>
            {' '}或 <Text code>/read note 关键词</Text>。
          </span>
        )}
      />

      {err && (
        <Alert
          type="error"
          showIcon
          closable
          message={err}
          onClose={() => setErr('')}
          style={{ marginBottom: 16 }}
        />
      )}

      <Tabs
        activeKey={tab}
        onChange={(k) => setTab(k as Tab)}
        items={[
          {
            key: 'mood',
            label: (
              <span title="心情 / 压力 / 疲惫 / 对人的好感">
                <HeartOutlined /> 情绪状态
              </span>
            ),
            children: moodPane,
          },
          {
            key: 'evolution',
            label: (
              <span title="草稿箱，需要你批准才生效">
                <RocketOutlined /> 自我进化
                {pendingCount > 0 && <Badge count={pendingCount} size="small" style={{ marginLeft: 6 }} />}
              </span>
            ),
            children: evolutionPane,
          },
          {
            key: 'memory',
            label: (
              <span title="一句话钩子，细节去翻日记">
                <DatabaseOutlined /> 核心记忆
              </span>
            ),
            children: memoryPane,
          },
        ]}
      />
    </div>
  );
}

function StatusBadge({ status }: { status: EvolutionNote['status'] }) {
  if (status === 'accepted') return <Tag color="green">已生效</Tag>;
  if (status === 'rejected') return <Tag>已驳回</Tag>;
  return <Tag color="magenta">待你确认</Tag>;
}
