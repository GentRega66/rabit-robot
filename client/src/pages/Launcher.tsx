import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
import { NavIcon, Icon } from '../components/NavIcon';

function urlOf(port: number): string {
  return `${location.protocol}//${location.hostname}:${port}/`;
}

export default function Launcher() {
  const navigate = useNavigate();
  const currentPort = Number(location.port) || (location.protocol === 'https:' ? 443 : 80);
  const [data, setData] = useState<BotsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string>('');
  const [createOpen, setCreateOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<BotInfo | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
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
      await load();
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
      await load();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="min-h-screen relative overflow-hidden">
      {/* 背景装饰（和主应用一致） */}
      <div className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute -top-24 -left-10 w-72 h-72 rounded-full bg-sakura-300/40 blur-3xl floaty" />
        <div className="absolute top-40 -right-16 w-80 h-80 rounded-full bg-sky2-300/40 blur-3xl floaty" style={{ animationDelay: '1.5s' }} />
        <div className="absolute bottom-0 left-1/3 w-96 h-96 rounded-full bg-cream-200/70 blur-3xl floaty" style={{ animationDelay: '3s' }} />
      </div>

      <div className="w-full mx-auto px-4 sm:px-6 lg:px-10 py-10 max-w-6xl">
        {/* 顶部：Logo + 标题 + 新增 */}
        <header className="flex items-center justify-between mb-10">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-3xl overflow-hidden shadow-soft ring-2 ring-white/70">
              <img
                src="/home-hero.jpg"
                alt="Rabbit Robot"
                className="w-full h-full object-cover object-[center_16%]"
              />
            </div>
            <div>
              <h1 className="text-3xl font-bold tracking-wide text-ink-900">Rabbit Robot</h1>
              <p className="text-sm text-ink-800/60 mt-1">选择一个机器人开始工作 · 奶油粉蓝控制台</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              className="chip bg-white/70 border border-sakura-400/70 text-ink-800 hover:bg-white"
              onClick={() => void load()}
              title="刷新"
            >
              <Icon name="refresh" />
              刷新
            </button>
            {data?.canManage && (
              <button
                type="button"
                className="px-5 py-2.5 rounded-2xl text-sm font-medium bg-gradient-to-r from-sakura-400 to-sky2-500 text-white shadow-soft hover:shadow-lg transition-all"
                onClick={() => setCreateOpen(true)}
              >
                <span className="inline-flex items-center gap-1">
                  <Icon name="robot" size={16} />
                  + 新增机器人
                </span>
              </button>
            )}
          </div>
        </header>

        {error && (
          <div className="glass rounded-2xl p-4 text-sm text-red-600 bg-red-50/70 break-all mb-5">
            加载失败：{error}
          </div>
        )}

        {loading && !data ? (
          <div className="glass rounded-3xl p-16 text-center text-sm text-ink-800/50">加载中…</div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {data?.bots.map((b) => (
              <BotCard
                key={b.id}
                bot={b}
                busy={busy === b.id}
                onToggle={toggle}
                isSelf={b.port === currentPort}
                onOpenSelf={() => navigate('/app')}
              />
            ))}

            {/* 新增卡片（占位引导，和 "+ 新增机器人" 按钮功能一致） */}
            {data?.canManage && (
              <button
                type="button"
                className="glass rounded-3xl p-6 text-center transition-all hover:shadow-soft hover:scale-[1.02] cursor-pointer border-2 border-dashed border-sakura-300/60 bg-white/30 hover:bg-white/55 group"
                onClick={() => setCreateOpen(true)}
              >
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-sakura-300/60 to-sky2-300/60 flex items-center justify-center mx-auto mb-3 group-hover:from-sakura-400 group-hover:to-sky2-500 transition-all">
                  <Icon name="robot" size={28} className="text-white" />
                </div>
                <div className="font-semibold text-ink-900">创建新机器人</div>
                <div className="text-xs text-ink-800/55 mt-1">第二个 QQ 号？新角色？点这里</div>
              </button>
            )}
          </div>
        )}

        <footer className="mt-12 text-center text-xs text-ink-800/50 flex items-center justify-center gap-1">
          Made with <Icon name="heart" size={12} className="text-sakura-500" /> · Rabbit Robot · © {new Date().getFullYear()}
        </footer>
      </div>

      {createOpen && data && (
        <CreateBotModal
          bots={data.bots}
          onClose={() => setCreateOpen(false)}
          onCreated={async () => {
            setCreateOpen(false);
            await load();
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

function BotCard({
  bot,
  busy,
  onToggle,
  isSelf,
  onOpenSelf,
}: {
  bot: BotInfo;
  busy: boolean;
  onToggle: (b: BotInfo) => void | Promise<void>;
  /** 是不是当前这个 manager 进程自己（点它的卡片应该 navigate('/app') 而不是 window.open 到自己） */
  isSelf: boolean;
  onOpenSelf: () => void;
}) {
  const handleOpen = () => {
    if (isSelf) onOpenSelf();
    else window.open(urlOf(bot.port), '_blank', 'noopener');
  };

  return (
    <div className="glass rounded-3xl p-6 relative overflow-hidden group hover:shadow-soft transition-all">
      {/* 装饰光 */}
      <div className="pointer-events-none absolute -top-8 -right-8 w-32 h-32 rounded-full bg-gradient-to-br from-sakura-300/40 to-sky2-300/40 blur-2xl opacity-60 group-hover:opacity-100 transition-opacity" />

      <div className="relative">
        {/* 顶部：名字 + 状态芯片 */}
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-lg text-ink-900 truncate">{bot.name}</span>
              {bot.isPrimary && (
                <span className="chip bg-cream-300/70 text-ink-800 text-[10px]">主机器人</span>
              )}
            </div>
            <div className="mt-1 text-[11px] text-ink-800/50 break-all">
              {bot.id} · 端口 {bot.port} · AppID {bot.appIdMasked || '未配置'}
            </div>
          </div>
          <div className="shrink-0">
            <span
              className={`chip ${
                bot.running ? 'bg-sky2-300/50 text-sky2-600' : 'bg-sakura-300/50 text-sakura-500'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${bot.running ? 'bg-sky2-500 pulse-dot' : 'bg-sakura-500'}`} />
              {bot.running ? '运行中' : '已停止'}
            </span>
          </div>
        </div>

        {/* 大打开按钮 */}
        <div className="space-y-2">
          <button
            type="button"
            className="w-full px-4 py-3 rounded-2xl text-sm font-semibold bg-gradient-to-r from-sakura-400 to-sky2-500 text-white shadow-soft hover:shadow-lg hover:scale-[1.01] transition-all disabled:opacity-50 disabled:hover:scale-100"
            disabled={!bot.running}
            onClick={handleOpen}
          >
            <span className="inline-flex items-center justify-center gap-2">
              <NavIcon name="home" className="w-4 h-4" />
              打开管理界面
            </span>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className="px-3 py-2 rounded-xl text-xs font-medium bg-white/70 border border-sakura-300/50 text-ink-800 hover:bg-white disabled:opacity-50"
              disabled={busy}
              onClick={() => void onToggle(bot)}
            >
              {busy ? '处理中…' : bot.running ? '停止' : '启动'}
            </button>
            <button
              type="button"
              className="px-3 py-2 rounded-xl text-xs font-medium bg-white/70 border border-sakura-300/50 text-ink-800 hover:bg-white"
              onClick={handleOpen}
              title="在新标签打开"
            >
              <Icon name="globe" size={14} className="inline -mt-0.5" /> {isSelf ? '进入' : '新标签'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ===================== CreateBotModal（从 Bots.tsx 搬过来） =====================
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
