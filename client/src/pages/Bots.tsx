import { useCallback, useEffect, useState } from 'react';
import {
  BOT_SYNC_OPTIONS,
  createBot,
  deleteBot,
  fetchBots,
  startBot,
  stopBot,
  type BotInfo,
  type BotSyncKey,
  type BotsResponse,
} from '../api';
import { Icon } from '../components/NavIcon';

function urlOf(port: number): string {
  return `${location.protocol}//${location.hostname}:${port}/`;
}

export default function Bots() {
  const [data, setData] = useState<BotsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string>('');
  const [createOpen, setCreateOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<BotInfo | null>(null);

  const load = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      const r = await fetchBots();
      setData(r);
      setError('');
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = async (bot: BotInfo) => {
    setBusy(bot.id);
    try {
      if (bot.running) await stopBot(bot.id);
      else await startBot(bot.id);
      await load(false);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy('');
    }
  };

  const remove = async () => {
    if (!confirmDelete) return;
    setBusy(confirmDelete.id);
    try {
      await deleteBot(confirmDelete.id);
      setConfirmDelete(null);
      await load(false);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-ink-900 inline-flex items-center gap-2">
            <Icon name="robot" />
            机器人管理
          </h2>
          <p className="text-sm text-ink-800/60">
            一个服务托管多个机器人，每个机器人有独立的配置、数据和自己的控制台
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="btn-ghost !px-3 !py-2 text-xs"
            onClick={() => void load()}
            title="刷新"
          >
            <Icon name="refresh" size={16} />
            刷新
          </button>
          {data?.canManage && (
            <button
              type="button"
              className="px-4 py-2 rounded-2xl text-sm font-medium bg-gradient-to-r from-sakura-400 to-sky2-500 text-white shadow-soft"
              onClick={() => setCreateOpen(true)}
            >
              + 新增机器人
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="glass rounded-2xl p-4 text-sm text-red-600 bg-red-50/70 break-all">加载失败：{error}</div>
      )}

      {loading && !data && (
        <div className="glass rounded-2xl p-8 text-center text-sm text-ink-800/50">加载中…</div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {data?.bots.map((b) => (
          <div key={b.id} className="glass rounded-2xl p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-ink-900 truncate">{b.name}</span>
                  {b.isPrimary && (
                    <span className="chip bg-cream-300/70 text-ink-800">主机器人</span>
                  )}
                  {b.self && !b.isPrimary && (
                    <span className="chip bg-sky2-300/45 text-sky2-600">当前</span>
                  )}
                  <span
                    className={`chip ${
                      b.running ? 'bg-sky2-300/45 text-sky2-600' : 'bg-sakura-300/45 text-sakura-500'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${b.running ? 'bg-sky2-500' : 'bg-sakura-500'}`} />
                    {b.running ? '运行中' : '已停止'}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-ink-800/50 break-all">
                  {b.id} · 端口 {b.port} · AppID {b.appIdMasked || '未配置'}
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                className="px-3 py-1.5 rounded-xl text-xs font-medium bg-gradient-to-r from-sakura-400 to-sky2-500 text-white shadow-soft disabled:opacity-50"
                disabled={!b.running}
                onClick={() => window.open(urlOf(b.port), '_blank', 'noopener')}
              >
                打开管理界面
              </button>
              {data?.canManage && !b.isPrimary && (
                <>
                  <button
                    type="button"
                    className="px-3 py-1.5 rounded-xl text-xs bg-white/70 border border-sakura-300/50 text-ink-800 hover:bg-white disabled:opacity-50"
                    disabled={busy === b.id}
                    onClick={() => void toggle(b)}
                  >
                    {busy === b.id ? '处理中…' : b.running ? '停止' : '启动'}
                  </button>
                  <button
                    type="button"
                    className="px-3 py-1.5 rounded-xl text-xs bg-white/70 border border-sakura-300/50 text-sakura-500 hover:bg-white disabled:opacity-50"
                    disabled={busy === b.id}
                    onClick={() => setConfirmDelete(b)}
                  >
                    删除
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>

      {data && data.bots.length <= 1 && (
        <div className="glass rounded-2xl p-10 text-center">
          <div className="text-sakura-400 flex justify-center mb-3"><Icon name="robot" size={40} /></div>
          <div className="text-sm font-medium text-ink-900">目前只有主机器人</div>
          <p className="mt-1 text-xs text-ink-800/55">
            {data.canManage
              ? '点击右上角「新增机器人」，为第二个 QQ 机器人创建独立的管理界面。两个机器人的 AppID 和 AppSecret 不能相同。'
              : '请回到主机器人的控制台创建新的机器人。'}
          </p>
        </div>
      )}

      {createOpen && data && (
        <CreateBotModal
          bots={data.bots}
          onClose={() => setCreateOpen(false)}
          onCreated={async () => {
            setCreateOpen(false);
            await load(false);
          }}
        />
      )}

      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/30 backdrop-blur-sm px-6">
          <div className="glass rounded-3xl p-6 max-w-sm w-full shadow-soft">
            <h2 className="text-lg font-bold text-ink-900 mb-2">删除「{confirmDelete.name}」？</h2>
            <p className="text-sm text-ink-800/70 leading-relaxed mb-5">
              会停止这个机器人的进程，并删除它的配置与数据目录。此操作不可撤销。
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                className="px-4 py-2 rounded-2xl text-sm bg-white/70 border border-sakura-300/60 text-ink-800 hover:bg-white"
                onClick={() => setConfirmDelete(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="px-4 py-2 rounded-2xl text-sm font-medium bg-gradient-to-r from-sakura-400 to-sky2-500 text-white shadow-soft disabled:opacity-50"
                disabled={busy === confirmDelete.id}
                onClick={() => void remove()}
              >
                {busy === confirmDelete.id ? '删除中…' : '确认删除'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function CreateBotModal({
  bots,
  onClose,
  onCreated,
}: {
  bots: BotInfo[];
  onClose: () => void;
  onCreated: () => void | Promise<void>;
}) {
  const [name, setName] = useState('');
  const [appId, setAppId] = useState('');
  const [appSecret, setAppSecret] = useState('');
  const [sourceBotId, setSourceBotId] = useState(bots.find((b) => b.isPrimary)?.id ?? '');
  const [sync, setSync] = useState<BotSyncKey[]>(['providers', 'persona', 'interaction']);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<{ name: string; url: string } | null>(null);

  const toggleSync = (key: BotSyncKey) => {
    setSync((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const submit = async () => {
    setError('');
    if (!name.trim()) return setError('请填写机器人名称');
    if (!appId.trim()) return setError('请填写 AppID');
    if (!appSecret.trim()) return setError('请填写 AppSecret');
    setSubmitting(true);
    try {
      const r = await createBot({
        name: name.trim(),
        appId: appId.trim(),
        appSecret: appSecret.trim(),
        sourceBotId: sourceBotId || '',
        sync: sourceBotId ? sync : [],
      });
      if (!r.ok || !r.bot) {
        setError(r.error ?? '创建失败');
        return;
      }
      setCreated({ name: r.bot.name, url: `${location.protocol}//${location.hostname}:${r.bot.port}/` });
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/30 backdrop-blur-sm px-4 py-6">
      <div className="glass rounded-3xl p-6 max-w-2xl w-full shadow-soft max-h-[90vh] overflow-y-auto">
        {created ? (
          <div className="text-center py-4">
            <div className="text-sky2-500 flex justify-center mb-3"><Icon name="robot" size={44} /></div>
            <h2 className="text-lg font-bold text-ink-900 mb-2">「{created.name}」已创建并启动</h2>
            <p className="text-sm text-ink-800/65 mb-5 break-all">管理地址：{created.url}</p>
            <div className="flex justify-center gap-3">
              <button
                type="button"
                className="px-4 py-2 rounded-2xl text-sm bg-white/70 border border-sakura-300/60 text-ink-800 hover:bg-white"
                onClick={() => window.open(created.url, '_blank', 'noopener')}
              >
                打开管理界面
              </button>
              <button
                type="button"
                className="px-4 py-2 rounded-2xl text-sm font-medium bg-gradient-to-r from-sakura-400 to-sky2-500 text-white shadow-soft"
                onClick={() => void onCreated()}
              >
                完成
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h2 className="text-lg font-bold text-ink-900">新增机器人</h2>
                <p className="text-xs text-ink-800/55 mt-1">
                  AppID 与 AppSecret 必须与现有机器人不同，否则会被拒绝
                </p>
              </div>
              <button
                type="button"
                className="text-ink-800/50 hover:text-ink-900 text-lg leading-none px-1"
                onClick={onClose}
                aria-label="关闭"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-medium text-ink-800/70">机器人名称</span>
                <input
                  className="input mt-1"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如：小号 / 测试机器人"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-ink-800/70">AppID</span>
                <input
                  className="input mt-1"
                  value={appId}
                  onChange={(e) => setAppId(e.target.value)}
                  placeholder="QQ 开放平台的 AppID"
                />
              </label>
              <label className="block md:col-span-2">
                <span className="text-xs font-medium text-ink-800/70">AppSecret</span>
                <input
                  className="input mt-1"
                  type="password"
                  value={appSecret}
                  onChange={(e) => setAppSecret(e.target.value)}
                  placeholder="QQ 开放平台的 AppSecret"
                />
              </label>
            </div>

            <div className="mt-5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-semibold text-ink-900">从现有机器人同步</span>
                <select
                  className="input !py-1.5 text-xs max-w-[220px]"
                  value={sourceBotId}
                  onChange={(e) => setSourceBotId(e.target.value)}
                >
                  <option value="">空白配置（不同步）</option>
                  {bots.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <p className="mt-1 text-[11px] text-ink-800/50">
                只同步勾选的内容；AppID / AppSecret / 端口永远使用新机器人自己的。
              </p>

              <div className={`mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2 ${sourceBotId ? '' : 'opacity-40 pointer-events-none'}`}>
                {BOT_SYNC_OPTIONS.map((o) => (
                  <label
                    key={o.key}
                    className="flex items-start gap-2 rounded-xl bg-white/55 border border-white/70 px-3 py-2 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={sync.includes(o.key)}
                      onChange={() => toggleSync(o.key)}
                    />
                    <span className="min-w-0">
                      <span className="block text-xs font-medium text-ink-900">{o.label}</span>
                      <span className="block text-[11px] text-ink-800/55">{o.desc}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>

            {error && (
              <div className="mt-4 rounded-xl bg-red-50/80 border border-red-200 px-3 py-2 text-xs text-red-600 break-all">
                {error}
              </div>
            )}

            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                className="px-4 py-2 rounded-2xl text-sm bg-white/70 border border-sakura-300/60 text-ink-800 hover:bg-white"
                onClick={onClose}
              >
                取消
              </button>
              <button
                type="button"
                className="px-4 py-2 rounded-2xl text-sm font-medium bg-gradient-to-r from-sakura-400 to-sky2-500 text-white shadow-soft disabled:opacity-50"
                disabled={submitting}
                onClick={() => void submit()}
              >
                {submitting ? '创建中…' : '创建并启动'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
