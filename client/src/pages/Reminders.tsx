import { useEffect, useMemo, useState } from 'react';
import {
  App as AntdApp,
  Button,
  Card,
  Empty,
  Input,
  List,
  Select,
  Space,
  Switch,
  Tag,
  Typography,
} from 'antd';
import {
  ClockCircleOutlined,
  DeleteOutlined,
  PlusOutlined,
  ReloadOutlined,
  SendOutlined,
} from '@ant-design/icons';
import { api } from '../api';
import type { GroupProfile, Reminder, ReminderRepeat } from '../api';
import PageHeader from '../components/PageHeader';

const { Text } = Typography;

const REPEAT_LABEL: Record<ReminderRepeat, string> = {
  once: '仅一次',
  daily: '每天',
  workdays: '每个工作日',
  weekends: '每周末',
};

function fmtTime(ts: number): string {
  if (!ts) return '—';
  const d = new Date(ts);
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function Reminders() {
  const { message, modal } = AntdApp.useApp();

  const [items, setItems] = useState<Reminder[]>([]);
  const [groups, setGroups] = useState<GroupProfile[]>([]);
  const [loading, setLoading] = useState(false);

  const [form, setForm] = useState({
    content: '',
    time: '18:28',
    repeat: 'workdays' as ReminderRepeat,
    date: '',
    target: '',
  });
  const [saving, setSaving] = useState(false);

  const reload = async () => {
    setLoading(true);
    const [r, g] = await Promise.all([
      api<Reminder[]>('/api/reminders').catch(() => []),
      api<GroupProfile[]>('/api/groups').catch(() => []),
    ]);
    setItems(r ?? []);
    setGroups(g ?? []);
    setLoading(false);
  };

  useEffect(() => {
    void reload();
  }, []);

  const targetOptions = useMemo(
    () => groups.filter((g) => g.guildId).map((g) => ({ value: g.guildId, label: g.name || g.guildId })),
    [groups],
  );

  const add = async () => {
    if (!form.content.trim()) return message.warning('先填要提醒的事');
    if (!form.target) return message.warning('请选择要发送到哪个群');
    setSaving(true);
    try {
      const r = await api<{ ok: boolean; error?: string }>('/api/reminders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          content: form.content,
          time: form.time,
          repeat: form.repeat,
          date: form.repeat === 'once' ? form.date || undefined : undefined,
          target: form.target,
          sessionKey: form.target,
          sessionName: targetOptions.find((t) => t.value === form.target)?.label ?? '',
          userName: '你',
        }),
      }).catch(() => ({ ok: false, error: '请求失败' }));
      if (!r.ok) return message.error(`创建失败：${r.error ?? '未知错误'}`);
      setForm({ ...form, content: '' });
      message.success('已创建定时提醒');
      await reload();
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (item: Reminder) => {
    await api(`/api/reminders/${item.id}/toggle`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: !item.enabled }),
    }).catch(() => null);
    await reload();
    message.success(item.enabled ? '已停用该提醒' : '已启用该提醒');
  };

  const remove = (item: Reminder) => {
    modal.confirm({
      title: '删除提醒',
      content: `删除提醒「${item.content}」？`,
      okText: '删除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        await api(`/api/reminders/${item.id}`, { method: 'DELETE' }).catch(() => null);
        message.success('已删除');
        await reload();
      },
    });
  };

  const test = async (item: Reminder) => {
    message.info('正在试发…');
    const r = await api<{ ok: boolean; text?: string; error?: string }>(
      `/api/reminders/${item.id}/test`,
      { method: 'POST' },
    ).catch((): { ok: boolean; text?: string; error?: string } => ({ ok: false, error: '请求失败' }));
    if (r.ok) message.success(`已发送：${r.text ?? ''}`);
    else message.error(`发送失败：${r.error ?? ''}`);
  };

  return (
    <div style={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <PageHeader
        title="定时任务"
        description="提醒列表"
        icon={<ClockCircleOutlined />}
      />

      <div className="flex items-center justify-end gap-2" style={{ marginTop: -8, marginBottom: 12 }}>
        <Tag color="blue" style={{ marginInlineEnd: 0 }}>{items.length} 条</Tag>
        <Button size="small" icon={<ReloadOutlined />} loading={loading} onClick={() => void reload()}>
          刷新
        </Button>
      </div>

      {/* 新建 */}
      <Card size="small" title="手动新建" style={{ marginBottom: 16 }}>
        <div className="grid md:grid-cols-4 gap-3">
          <div className="md:col-span-2">
            <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 4 }}>提醒内容</Text>
            <Input
              placeholder="例如：下班打卡"
              value={form.content}
              onChange={(e) => setForm({ ...form, content: e.target.value })}
              onPressEnter={() => void add()}
            />
          </div>
          <div>
            <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 4 }}>时间（HH:mm）</Text>
            <Input
              type="time"
              value={form.time}
              onChange={(e) => setForm({ ...form, time: e.target.value })}
            />
          </div>
          <div>
            <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 4 }}>重复</Text>
            <Select
              style={{ width: '100%' }}
              value={form.repeat}
              onChange={(v) => setForm({ ...form, repeat: v })}
              options={(Object.keys(REPEAT_LABEL) as ReminderRepeat[]).map((k) => ({
                value: k,
                label: REPEAT_LABEL[k],
              }))}
            />
          </div>
          {form.repeat === 'once' && (
            <div>
              <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 4 }}>日期</Text>
              <Input
                type="date"
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
              />
            </div>
          )}
          <div className={form.repeat === 'once' ? 'md:col-span-2' : 'md:col-span-3'}>
            <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 4 }}>发送到</Text>
            <Select
              style={{ width: '100%' }}
              value={form.target || undefined}
              onChange={(v) => setForm({ ...form, target: v })}
              placeholder="选择群聊…"
              options={targetOptions}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end' }}>
            <Button
              type="primary"
              block
              icon={<PlusOutlined />}
              loading={saving}
              onClick={() => void add()}
            >
              创建
            </Button>
          </div>
        </div>
        <Text type="secondary" style={{ fontSize: 11, display: 'block', marginTop: 8 }}>
          QQ 群定时提醒属于「主动消息」，需要该群在 QQ 开放平台开通主动消息权限；没有权限时连续失败 3 次会自动停用。
        </Text>
      </Card>

      {/* 列表 */}
      <Card
        size="small"
        title="全部任务"
        style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}
        styles={{ body: { flex: 1, minHeight: 0, overflowY: 'auto' } }}
      >
        <List
          split={false}
          loading={loading}
          dataSource={items}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="还没有定时任务。在群里 @ 机器人说「每晚 22:00 提醒我睡觉」试试。"
              />
            ),
          }}
          renderItem={(r) => (
            <List.Item
              style={{
                display: 'block',
                padding: 12,
                marginBottom: 8,
                border: '1px solid #E7E9F2',
                borderRadius: 10,
                background: r.enabled ? '#FFFFFF' : '#FAFAFC',
                opacity: r.enabled ? 1 : 0.7,
              }}
            >
              <div className="flex items-center gap-2 flex-wrap">
                <Text strong>{r.content}</Text>
                <Tag color="purple">{REPEAT_LABEL[r.repeat]} {r.time}</Tag>
                {!r.enabled && (
                  <Tag>{r.blocked ? '发送失败已停用' : '已停用'}</Tag>
                )}
                {r.sessionName && <Tag>{r.sessionName}</Tag>}
                <Text type="secondary" style={{ fontSize: 10 }}>
                  下次 {fmtTime(r.nextRunAt)} · 已发 {r.sentCount} 次
                </Text>
                <div style={{ marginLeft: 'auto' }}>
                  <Space size={4}>
                    <Switch
                      size="small"
                      checked={r.enabled}
                      onChange={() => void toggle(r)}
                      title={r.enabled ? '停用' : '启用'}
                    />
                    <Button size="small" icon={<SendOutlined />} onClick={() => void test(r)}>
                      试发
                    </Button>
                    <Button
                      size="small"
                      danger
                      icon={<DeleteOutlined />}
                      title="删除提醒"
                      onClick={() => remove(r)}
                    />
                  </Space>
                </div>
              </div>
              {r.repeat === 'once' && r.date && (
                <Text type="secondary" style={{ fontSize: 10, display: 'block', marginTop: 4 }}>
                  日期：{r.date}
                </Text>
              )}
            </List.Item>
          )}
        />
      </Card>
    </div>
  );
}
