import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import type { GroupProfile, Reminder, ReminderRepeat } from '../api';
import { Icon } from '../components/NavIcon';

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
  const [items, setItems] = useState<Reminder[]>([]);
  const [groups, setGroups] = useState<GroupProfile[]>([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [form, setForm] = useState({
    content: '',
    time: '18:28',
    repeat: 'workdays' as ReminderRepeat,
    date: '',
    target: '',
  });
  const [saving, setSaving] = useState(false);

  const flash = (text: string) => {
    setNotice(text);
    setTimeout(() => setNotice(null), 4000);
  };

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
    if (!form.content.trim()) return flash('先填要提醒的事');
    if (!form.target) return flash('请选择要发送到哪个群');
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
      if (!r.ok) return flash(`创建失败：${r.error ?? '未知错误'}`);
      setForm({ ...form, content: '' });
      flash('已创建定时提醒');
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
  };

  const remove = async (item: Reminder) => {
    if (!confirm(`删除提醒「${item.content}」？`)) return;
    await api(`/api/reminders/${item.id}`, { method: 'DELETE' }).catch(() => null);
    flash('已删除');
    await reload();
  };

  const test = async (item: Reminder) => {
    flash('正在试发…');
    const r = await api<{ ok: boolean; text?: string; error?: string }>(
      `/api/reminders/${item.id}/test`,
      { method: 'POST' },
    ).catch((): { ok: boolean; text?: string; error?: string } => ({ ok: false, error: '请求失败' }));
    flash(r.ok ? `已发送：${r.text ?? ''}` : `发送失败：${r.error ?? ''}`);
  };

  return (
    <div className="flex flex-col gap-4 h-full min-h-0">
      <div className="flex items-center justify-between flex-wrap gap-3 shrink-0">
        <div>
          <h2 className="text-xl font-bold text-ink-900 inline-flex items-center gap-2">
            <Icon name="clock" />
            定时任务
          </h2>
          <p className="text-sm text-ink-800/60">
            在群里说「工作日 18:28 提醒我下班打卡」，机器人会自动建任务；到点用大模型生成提醒并主动发送。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="chip bg-sky2-300/60 text-sky2-600">{items.length} 条</span>
          <button className="btn-ghost text-xs" onClick={() => void reload()}>
            <Icon name="refresh" /> 刷新
          </button>
        </div>
      </div>

      {notice && (
        <div className="glass rounded-2xl px-4 py-2.5 text-sm text-sky2-600 flex items-center gap-2 shrink-0">
          <Icon name="sparkles" /> {notice}
        </div>
      )}

      {/* 新建 */}
      <div className="glass rounded-2xl p-5 space-y-3 shrink-0">
        <div className="text-sm font-bold text-ink-900">手动新建</div>
        <div className="grid md:grid-cols-4 gap-3">
          <div className="md:col-span-2">
            <div className="text-[11px] text-ink-800/60 mb-1">提醒内容</div>
            <input
              className="input"
              placeholder="例如：下班打卡"
              value={form.content}
              onChange={(e) => setForm({ ...form, content: e.target.value })}
            />
          </div>
          <div>
            <div className="text-[11px] text-ink-800/60 mb-1">时间（HH:mm）</div>
            <input
              className="input"
              type="time"
              value={form.time}
              onChange={(e) => setForm({ ...form, time: e.target.value })}
            />
          </div>
          <div>
            <div className="text-[11px] text-ink-800/60 mb-1">重复</div>
            <select
              className="input"
              value={form.repeat}
              onChange={(e) => setForm({ ...form, repeat: e.target.value as ReminderRepeat })}
            >
              {(Object.keys(REPEAT_LABEL) as ReminderRepeat[]).map((k) => (
                <option key={k} value={k}>{REPEAT_LABEL[k]}</option>
              ))}
            </select>
          </div>
          {form.repeat === 'once' && (
            <div>
              <div className="text-[11px] text-ink-800/60 mb-1">日期</div>
              <input
                className="input"
                type="date"
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
              />
            </div>
          )}
          <div className={form.repeat === 'once' ? 'md:col-span-2' : 'md:col-span-3'}>
            <div className="text-[11px] text-ink-800/60 mb-1">发送到</div>
            <select
              className="input"
              value={form.target}
              onChange={(e) => setForm({ ...form, target: e.target.value })}
            >
              <option value="">选择群聊…</option>
              {targetOptions.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <button className="btn-primary w-full" disabled={saving} onClick={() => void add()}>
              <Icon name="plus" /> {saving ? '保存中…' : '创建'}
            </button>
          </div>
        </div>
        <p className="text-[11px] text-ink-800/50">
          QQ 群定时提醒属于「主动消息」，需要该群在 QQ 开放平台开通主动消息权限；没有权限时连续失败 3 次会自动停用。
        </p>
      </div>

      {/* 列表 */}
      <div className="glass rounded-2xl p-5 flex-1 min-h-0 flex flex-col">
        <h3 className="font-bold text-ink-900 mb-3 shrink-0">全部任务</h3>
        <div className="space-y-2 overflow-y-auto pr-1 min-h-0">
          {loading && <div className="text-xs text-ink-800/50 text-center py-6">加载中…</div>}
          {!loading && items.length === 0 && (
            <div className="text-xs text-ink-800/50 text-center py-8">
              还没有定时任务。在群里 @ 机器人说「每晚 22:00 提醒我睡觉」试试。
            </div>
          )}
          {items.map((r) => (
            <div
              key={r.id}
              className={`rounded-2xl border p-3 ${
                r.enabled ? 'bg-white/70 border-sakura-300/40' : 'bg-white/40 border-ink-800/10 opacity-70'
              }`}
            >
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-medium text-sm text-ink-900">{r.content}</span>
                <span className="chip bg-sky2-300/40 text-sky2-600 text-[10px]">
                  {REPEAT_LABEL[r.repeat]} {r.time}
                </span>
                {!r.enabled && (
                  <span className="chip bg-cream-200 text-ink-800/60 text-[10px]">
                    {r.blocked ? '发送失败已停用' : '已停用'}
                  </span>
                )}
                {r.sessionName && (
                  <span className="chip bg-cream-200 text-ink-800/70 text-[10px]">{r.sessionName}</span>
                )}
                <span className="text-[10px] text-ink-800/40">
                  下次 {fmtTime(r.nextRunAt)} · 已发 {r.sentCount} 次
                </span>
                <div className="ml-auto flex items-center gap-1.5">
                  <button className="btn-ghost text-[11px]" onClick={() => void test(r)}>试发</button>
                  <button className="btn-ghost text-[11px]" onClick={() => void toggle(r)}>
                    {r.enabled ? '停用' : '启用'}
                  </button>
                  <button className="btn-ghost text-[11px] text-sakura-500" onClick={() => void remove(r)}>
                    <Icon name="trash" size={12} />
                  </button>
                </div>
              </div>
              {r.repeat === 'once' && r.date && (
                <div className="text-[10px] text-ink-800/40 mt-1">日期：{r.date}</div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
