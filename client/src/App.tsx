import { Routes, Route, NavLink } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import Dashboard from './pages/Dashboard';
import Config from './pages/Config';
import MediaLibrary from './pages/MediaLibrary';
import Plugins from './pages/Plugins';
import Logs from './pages/Logs';
import Groups from './pages/Groups';
import Memories from './pages/Memories';
import Knowledge from './pages/Knowledge';
import Reminders from './pages/Reminders';
import Inner from './pages/Inner';
import Usage from './pages/Usage';
import Bots from './pages/Bots';
import Launcher from './pages/Launcher';
import { wsURL, api, fetchBots } from './api';
import { NavIcon, Icon } from './components/NavIcon';
import type { IconName } from './components/NavIcon';

type NavItem = { to: string; label: string; icon: IconName };

const NAV_BASE: NavItem[] = [
  { to: 'dashboard', label: '仪表盘',    icon: 'home' },
  { to: 'bots',      label: '机器人',    icon: 'robot' },
  { to: 'usage',     label: '用量',      icon: 'chart' },
  { to: 'media',     label: '表情包库',  icon: 'eye' },
  { to: 'groups',    label: '聊天管理',  icon: 'groups' },
  { to: 'memories',  label: '记忆管理',  icon: 'memories' },
  { to: 'knowledge', label: '知识库',    icon: 'kb' },
  { to: 'reminders', label: '定时任务',  icon: 'clock' },
  { to: 'inner',     label: '内心',      icon: 'inner' },
  { to: 'config',    label: '配置',      icon: 'config' },
  { to: 'plugins',   label: '插件',      icon: 'plugins' },
  { to: 'logs',      label: '日志',      icon: 'logs' },
];

export default function App() {
  const [online, setOnline] = useState(false);
  const [quitOpen, setQuitOpen] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [canManage, setCanManage] = useState<boolean | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  // 探测是不是 manager 进程（决定根路径显示 Launcher 还是直接 Dashboard）
  useEffect(() => {
    fetchBots()
      .then((r) => setCanManage(r.canManage))
      .catch(() => setCanManage(false));
  }, []);

  useEffect(() => {
    const ws = new WebSocket(wsURL());
    wsRef.current = ws;
    ws.onopen = () => setOnline(true);
    ws.onclose = () => setOnline(false);
    ws.onerror = () => setOnline(false);
    const hb = setInterval(() => {
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'ping' }));
    }, 30000);
    return () => { clearInterval(hb); ws.close(); };
  }, []);

  const quitService = async () => {
    setQuitOpen(false);
    try { await api('/api/shutdown', { method: 'POST' }); } catch { /* 忽略 */ }
    setStopped(true);
  };

  if (stopped) {
    return (
      <div className="min-h-screen flex items-center justify-center px-6">
        <div className="glass rounded-3xl p-10 max-w-md text-center">
          <Icon name="robot" size={48} className="text-sakura-400 mx-auto mb-4" />
          <h1 className="text-xl font-bold text-ink-900 mb-2">Rabbit Robot 已停止运行</h1>
          <p className="text-sm text-ink-800/70 leading-relaxed">
            现在可以关闭这个页面了。下次想启动时，双击桌面上的「Rabbit Robot」，或在开始菜单里找到「启动 Rabbit Robot」。
          </p>
        </div>
      </div>
    );
  }

  if (canManage === null) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-sm text-ink-800/50">连接中…</div>
      </div>
    );
  }

  // =========== Manager 进程：根路径 Launcher；/app/* 管理界面 ===========
  if (canManage) {
    return (
      <Routes>
        <Route path="/" element={<Launcher />} />
        <Route path="/app" element={
          <AppShell
            online={online}
            wsRef={wsRef}
            quitOpen={quitOpen}
            setQuitOpen={setQuitOpen}
            quitService={quitService}
            shellPrefix="/app"
            rootPath="/"
          />
        } />
        <Route path="/app/*" element={
          <AppShell
            online={online}
            wsRef={wsRef}
            quitOpen={quitOpen}
            setQuitOpen={setQuitOpen}
            quitService={quitService}
            shellPrefix="/app"
            rootPath="/"
          />
        } />
        <Route path="*" element={<Launcher />} />
      </Routes>
    );
  }

  // =========== 子机器人进程：根路径直接管理界面 ===========
  return (
    <AppShell
      online={online}
      wsRef={wsRef}
      quitOpen={quitOpen}
      setQuitOpen={setQuitOpen}
      quitService={quitService}
      shellPrefix=""
      rootPath=""
    />
  );
}

interface AppShellProps {
  online: boolean;
  wsRef: React.MutableRefObject<WebSocket | null>;
  quitOpen: boolean;
  setQuitOpen: (v: boolean) => void;
  quitService: () => void;
  /** 导航项 to 的前缀，manager 是 '/app'，子机器人是 '' */
  shellPrefix: string;
  /** 返回启动页的路径，manager 是 '/'，子机器人是 ''（无 Launcher） */
  rootPath: string;
}

function AppShell({ online, wsRef, quitOpen, setQuitOpen, quitService, shellPrefix, rootPath }: AppShellProps) {
  // 导航项拼接前缀
  const navItems: NavItem[] = NAV_BASE.map((n) => ({
    ...n,
    to: shellPrefix ? `${shellPrefix}/${n.to}` : `/${n.to}`,
  }));

  return (
    <div className="h-screen relative overflow-hidden flex flex-col">
      {/* 背景装饰 */}
      <div className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute -top-24 -left-10 w-72 h-72 rounded-full bg-sakura-300/40 blur-3xl floaty" />
        <div className="absolute top-40 -right-16 w-80 h-80 rounded-full bg-sky2-300/40 blur-3xl floaty" style={{ animationDelay: '1.5s' }} />
        <div className="absolute bottom-0 left-1/3 w-96 h-96 rounded-full bg-cream-200/70 blur-3xl floaty" style={{ animationDelay: '3s' }} />
      </div>

      <div className="w-full mx-auto px-4 sm:px-6 lg:px-10 py-5 flex-1 flex flex-col min-h-0">
        {/* 顶栏 */}
        <header className="flex items-center justify-between mb-4 shrink-0">
          <div className="flex items-center gap-3">
            {/* 返回启动页按钮（只有 manager 进程才有意义） */}
            {rootPath && (
              <NavLink
                to={rootPath}
                title="返回启动页"
                className="w-10 h-10 rounded-2xl bg-white/70 border border-sakura-300/60 flex items-center justify-center hover:bg-white hover:shadow-soft transition-all shrink-0"
              >
                <NavIcon name="robot" />
              </NavLink>
            )}
            <div className="w-12 h-12 rounded-2xl overflow-hidden shadow-soft ring-2 ring-white/70">
              <img
                src="/home-hero.jpg"
                alt="Rabbit Robot 吉祥物"
                className="w-full h-full object-cover object-[center_16%]"
              />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-wide text-ink-900">Rabbit Robot</h1>
              <p className="text-xs text-ink-800/60">QQ 官方协议 · 可扩展 · 奶油粉蓝控制台</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className={`chip ${online ? 'bg-sky2-300/60 text-sky2-600' : 'bg-sakura-300/60 text-sakura-500'}`}>
              <span className={`w-2 h-2 rounded-full ${online ? 'bg-sky2-500' : 'bg-sakura-500'} pulse-dot`} />
              {online ? '在线' : '离线'}
            </span>
            <button
              type="button"
              onClick={() => setQuitOpen(true)}
              title="停止后台服务"
              className="chip bg-white/70 border border-sakura-400/70 text-sakura-500 hover:bg-white"
            >
              <Icon name="mute" />
              停止服务
            </button>
            <a
              href="https://gitee.com/gentrega/rabbit-robot"
              target="_blank"
              rel="noreferrer"
              title="https://gitee.com/gentrega/rabbit-robot"
              className="chip bg-white/70 border border-sakura-300/60 text-ink-800 hover:bg-white"
            >
              <Icon name="globe" />
              Gitee
            </a>
          </div>
        </header>

        {/* 导航 */}
        <nav className="glass rounded-3xl p-2 mb-4 flex gap-2 shrink-0 overflow-x-auto">
          {navItems.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === (shellPrefix ? `${shellPrefix}/dashboard` : '/dashboard')}
              className={({ isActive }) =>
                `flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-2xl text-sm font-medium whitespace-nowrap transition-all duration-200 ${
                  isActive
                    ? 'bg-gradient-to-r from-sakura-400 to-sky2-500 text-white shadow-soft'
                    : 'text-ink-800/70 hover:text-ink-900 hover:bg-white/60'
                }`
              }
            >
              <NavIcon name={n.icon} className="shrink-0" />
              {n.label}
            </NavLink>
          ))}
        </nav>

        {/* 内容：固定区域内滚动，不撑高整页 */}
        <main className="glass rounded-3xl p-6 flex-1 min-h-0 overflow-y-auto">
          <DashboardRoutes wsRef={wsRef} shellPrefix={shellPrefix} />
        </main>

        <footer className="mt-3 text-center text-xs text-ink-800/50 shrink-0 flex items-center justify-center gap-1">
          Made with <Icon name="heart" size={12} className="text-sakura-500" /> · Rabbit Robot · © {new Date().getFullYear()}
        </footer>
      </div>

      {quitOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/30 backdrop-blur-sm px-6">
          <div className="glass rounded-3xl p-6 max-w-sm w-full shadow-soft">
            <h2 className="text-lg font-bold text-ink-900 mb-2">确认停止 Rabbit Robot？</h2>
            <p className="text-sm text-ink-800/70 leading-relaxed mb-5">
              服务会立即退出，QQ 机器人将不再回复消息。之后可以从桌面图标或开始菜单重新启动。
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setQuitOpen(false)}
                className="px-4 py-2 rounded-2xl text-sm bg-white/70 border border-sakura-300/60 text-ink-800 hover:bg-white"
              >
                取消
              </button>
              <button
                type="button"
                onClick={quitService}
                className="px-4 py-2 rounded-2xl text-sm font-medium bg-gradient-to-r from-sakura-400 to-sky2-500 text-white shadow-soft"
              >
                确认停止
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function DashboardRoutes({
  wsRef, shellPrefix,
}: {
  wsRef: React.MutableRefObject<WebSocket | null>;
  shellPrefix: string;
}) {
  // React Router v6 嵌套 <Routes> 的 path 会相对于外层 Route 的 parent path 解析，
  // 所以这里只返回子路径本身，不要再拼 shellPrefix，否则会变成 /app/app/xxx。
  const paths = (p: string) => p;
  return (
    <Routes>
      <Route path={paths('dashboard')} element={<Dashboard ws={wsRef.current} />} />
      <Route path={paths('bots')} element={<Bots />} />
      <Route path={paths('usage')} element={<Usage />} />
      <Route path={paths('media')} element={<MediaLibrary />} />
      <Route path={paths('groups')} element={<Groups />} />
      <Route path={paths('memories')} element={<Memories />} />
      <Route path={paths('knowledge')} element={<Knowledge />} />
      <Route path={paths('reminders')} element={<Reminders />} />
      <Route path={paths('inner')} element={<Inner />} />
      <Route path={paths('config')} element={<Config />} />
      <Route path={paths('plugins')} element={<Plugins />} />
      <Route path={paths('logs')} element={<Logs ws={wsRef.current} />} />
      {/* 子机器人根路径 → Dashboard */}
      {!shellPrefix && <Route path="*" element={<Dashboard ws={wsRef.current} />} />}
      {/* manager 的 /app 根 → Dashboard */}
      {shellPrefix && <Route path="" element={<Dashboard ws={wsRef.current} />} />}
    </Routes>
  );
}
