import { Link, Routes, Route, useLocation } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import {
  Avatar,
  Badge,
  Button,
  Layout,
  Menu,
  Modal,
  Result,
  Space,
  Spin,
  Typography,
} from 'antd';
import type { MenuProps } from 'antd';
import {
  ApiOutlined,
  ArrowLeftOutlined,
  BarChartOutlined,
  BookOutlined,
  ClockCircleOutlined,
  DashboardOutlined,
  DatabaseOutlined,
  FileTextOutlined,
  GlobalOutlined,
  HeartFilled,
  HeartOutlined,
  PictureOutlined,
  PoweroffOutlined,
  RobotOutlined,
  SettingOutlined,
  TeamOutlined,
} from '@ant-design/icons';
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
import { SAKURA_ACCENT } from './theme';

type MenuItem = Required<MenuProps>['items'][number];

const NAV_KEYS = [
  'dashboard',
  'bots',
  'groups',
  'memories',
  'knowledge',
  'reminders',
  'media',
  'inner',
  'config',
  'plugins',
  'logs',
  'usage',
] as const;

type NavKey = (typeof NAV_KEYS)[number];

const GROUP_KEYS = ['group-overview', 'group-bots', 'group-chat', 'group-growth', 'group-system'];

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
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
          background: '#F6F7FB',
        }}
      >
        <Result
          status="info"
          title="Rabbit Robot 已停止运行"
          subTitle="现在可以关闭这个页面了。下次想启动时，双击桌面上的「Rabbit Robot」，或在开始菜单里找到「启动 Rabbit Robot」。"
        />
      </div>
    );
  }

  if (canManage === null) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          background: '#F6F7FB',
        }}
      >
        <Spin size="small" />
        <Typography.Text type="secondary">连接中…</Typography.Text>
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
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);

  // 导航项拼接前缀（保持双态路由逻辑不变）
  const navTo = (p: NavKey) => (shellPrefix ? `${shellPrefix}/${p}` : `/${p}`);

  const menuItems: MenuItem[] = [
    {
      type: 'group',
      key: 'group-overview',
      label: '概览',
      children: [
        {
          key: 'dashboard',
          icon: <DashboardOutlined />,
          label: <Link to={navTo('dashboard')}>仪表盘</Link>,
        },
      ],
    },
    {
      type: 'group',
      key: 'group-bots',
      label: '机器人',
      children: [
        {
          key: 'bots',
          icon: <RobotOutlined />,
          label: <Link to={navTo('bots')}>机器人管理</Link>,
        },
      ],
    },
    {
      type: 'group',
      key: 'group-chat',
      label: '对话与记忆',
      children: [
        {
          key: 'groups',
          icon: <TeamOutlined />,
          label: <Link to={navTo('groups')}>聊天管理</Link>,
        },
        {
          key: 'memories',
          icon: <DatabaseOutlined />,
          label: <Link to={navTo('memories')}>记忆管理</Link>,
        },
        {
          key: 'knowledge',
          icon: <BookOutlined />,
          label: <Link to={navTo('knowledge')}>知识库</Link>,
        },
        {
          key: 'reminders',
          icon: <ClockCircleOutlined />,
          label: <Link to={navTo('reminders')}>定时任务</Link>,
        },
        {
          key: 'media',
          icon: <PictureOutlined />,
          label: <Link to={navTo('media')}>表情包库</Link>,
        },
      ],
    },
    {
      type: 'group',
      key: 'group-growth',
      label: '人格与成长',
      children: [
        {
          key: 'inner',
          icon: <HeartOutlined />,
          label: <Link to={navTo('inner')}>内心</Link>,
        },
      ],
    },
    {
      type: 'group',
      key: 'group-system',
      label: '系统',
      children: [
        {
          key: 'config',
          icon: <SettingOutlined />,
          label: <Link to={navTo('config')}>配置</Link>,
        },
        {
          key: 'plugins',
          icon: <ApiOutlined />,
          label: <Link to={navTo('plugins')}>插件</Link>,
        },
        {
          key: 'logs',
          icon: <FileTextOutlined />,
          label: <Link to={navTo('logs')}>日志</Link>,
        },
        {
          key: 'usage',
          icon: <BarChartOutlined />,
          label: <Link to={navTo('usage')}>用量</Link>,
        },
      ],
    },
  ];

  const selectedKey: NavKey =
    NAV_KEYS.find((key) => {
      const full = navTo(key);
      return location.pathname === full || location.pathname.startsWith(`${full}/`);
    }) ?? 'dashboard';

  return (
    <Layout style={{ height: '100vh' }}>
      <Layout.Sider
        collapsible
        collapsed={collapsed}
        onCollapse={setCollapsed}
        width={224}
        theme="light"
        style={{
          borderRight: '1px solid #E7E9F2',
          overflow: 'auto',
        }}
      >
        <Menu
          mode="inline"
          items={menuItems}
          selectedKeys={[selectedKey]}
          defaultOpenKeys={GROUP_KEYS}
          style={{ borderInlineEnd: 0, paddingBottom: 56, paddingTop: 8 }}
        />
      </Layout.Sider>

      <Layout>
        <Layout.Header
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            height: 64,
            padding: '0 24px',
            lineHeight: 'normal',
            background: '#FFFFFF',
            borderBottom: '1px solid #E7E9F2',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            {rootPath && (
              <Link to={rootPath} title="返回启动页">
                <Button type="text" icon={<ArrowLeftOutlined />}>
                  返回启动页
                </Button>
              </Link>
            )}
            <Avatar
              src="/home-hero.jpg"
              alt="Rabbit Robot 吉祥物"
              size={36}
              shape="square"
              style={{ borderRadius: 10, flexShrink: 0 }}
            />
            <Typography.Text strong style={{ fontSize: 16, whiteSpace: 'nowrap' }}>
              Rabbit Robot
            </Typography.Text>
          </div>

          <Space size={8} align="center">
            <Badge status={online ? 'success' : 'default'} text={online ? '在线' : '离线'} />
            <Button
              type="text"
              danger
              icon={<PoweroffOutlined />}
              title="停止后台服务"
              onClick={() => setQuitOpen(true)}
            >
              停止服务
            </Button>
            <Button
              type="text"
              icon={<GlobalOutlined />}
              href="https://gitee.com/gentrega/rabbit-robot"
              target="_blank"
              rel="noreferrer"
              title="https://gitee.com/gentrega/rabbit-robot"
            >
              Gitee
            </Button>
          </Space>
        </Layout.Header>

        <Layout.Content
          style={{
            flex: 1,
            minHeight: 0,
            overflow: 'auto',
            padding: 24,
          }}
        >
          <div key={location.pathname} className="fade-in-up">
            <DashboardRoutes wsRef={wsRef} shellPrefix={shellPrefix} />
          </div>
        </Layout.Content>

        <Layout.Footer
          style={{
            textAlign: 'center',
            padding: '10px 24px',
            background: 'transparent',
            flexShrink: 0,
          }}
        >
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Made with <HeartFilled style={{ color: SAKURA_ACCENT }} /> · Rabbit Robot · ©{' '}
            {new Date().getFullYear()}
          </Typography.Text>
        </Layout.Footer>
      </Layout>

      <Modal
        open={quitOpen}
        title="确认停止 Rabbit Robot？"
        okText="确认停止"
        cancelText="取消"
        okButtonProps={{ danger: true }}
        onOk={quitService}
        onCancel={() => setQuitOpen(false)}
      >
        <Typography.Paragraph style={{ marginBottom: 0 }}>
          服务会立即退出，QQ 机器人将不再回复消息。之后可以从桌面图标或开始菜单重新启动。
        </Typography.Paragraph>
      </Modal>
    </Layout>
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
