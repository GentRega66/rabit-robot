import { useEffect, useState } from 'react';
import {
  Alert, App, Button, Card, Col, Empty, Input, Row, Space, Switch, Tag, Typography,
} from 'antd';
import {
  ApiOutlined, AppstoreOutlined, BookOutlined, PlusOutlined, ToolOutlined, WarningOutlined,
} from '@ant-design/icons';
import { api } from '../api';
import PageHeader from '../components/PageHeader';

const { Title, Text, Paragraph, Link } = Typography;

interface PluginsInfo {
  enable: string[];
  dir: string;
  builtin: string[];
  external: string[];
  dsh: { enabled: boolean; loaded: string[]; errors: Record<string, string>; tools: string[] };
}

const BUILTIN_META: Record<string, { name: string; description: string }> = {
  echo: { name: 'Echo', description: '调试用：echo <文字> 原样返回' },
  help: { name: '帮助菜单', description: 'help / 菜单 列出当前插件' },
  weather: { name: '天气查询（示例）', description: 'weather <城市> — 占位示例，需自行接入 API' },
};

export default function Plugins() {
  const { message } = App.useApp();

  const [info, setInfo] = useState<PluginsInfo | null>(null);
  const [dshPackages, setDshPackages] = useState<string[]>([]);
  const [newId, setNewId] = useState('');
  const [dshPkg, setDshPkg] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const [p, cfg] = await Promise.all([
        api<PluginsInfo>('/api/plugins'),
        api<{ dshPlugins?: { packages?: string[] } }>('/api/config'),
      ]);
      setInfo(p);
      setDshPackages(cfg.dshPlugins?.packages ?? []);
    } catch {
      message.error('读取插件列表失败，后端可能未启动');
    }
  };

  useEffect(() => { void load(); }, []);

  const toggle = async (id: string, enabled: boolean) => {
    setBusy(true);
    try {
      await api('/api/plugins/toggle', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, enabled }),
      });
      await load();
      message.success(enabled ? `已启用 ${id}` : `已停用 ${id}`);
    } catch {
      message.error('操作失败，请检查后端日志');
    } finally {
      setBusy(false);
    }
  };

  const addPlugin = async () => {
    const id = newId.trim();
    if (!id) return;
    await toggle(id, true);
    setNewId('');
  };

  const saveDsh = async (patch: { enabled?: boolean; packages?: string[] }) => {
    setBusy(true);
    try {
      await api('/api/plugins/dsh', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(patch),
      });
      await load();
      message.success('DSH 插件配置已保存');
    } catch {
      message.error('保存 DSH 插件失败');
    } finally {
      setBusy(false);
    }
  };

  const addDsh = async () => {
    const pkg = dshPkg.trim();
    if (!pkg || dshPackages.includes(pkg)) return;
    await saveDsh({ packages: [...dshPackages, pkg] });
    setDshPkg('');
  };

  const removeDsh = async (pkg: string) => {
    await saveDsh({ packages: dshPackages.filter((x) => x !== pkg) });
  };

  const allIds = Array.from(new Set([
    ...(info?.builtin ?? []),
    ...(info?.external ?? []),
    ...(info?.enable ?? []),
  ]));

  return (
    <div className="flex flex-col gap-4">
      <div>
        <PageHeader
          icon={<AppstoreOutlined />}
          title="插件"
          description="内置与外部插件管理"
        />
        <Text type="secondary">
          内置插件位于 <Text code>server/src/plugins</Text>，
          外部插件放 <Text code>{info?.dir ?? 'plugins'}</Text>，
          保存后立即热重载。
        </Text>
      </div>

      {/* 添加外部插件 */}
      <Card
        title={<Space><PlusOutlined /><Title level={5} style={{ margin: 0 }}>添加外部插件</Title></Space>}
      >
        <Paragraph type="secondary" style={{ fontSize: 12 }}>
          填写 <Text code>plugins/</Text> 下的插件 id（目录名或文件名，不含 .js）。添加即启用；目录不存在会加载失败，原因见日志。
        </Paragraph>
        <Space.Compact style={{ width: '100%', maxWidth: 520 }}>
          <Input
            value={newId}
            onChange={(e) => setNewId(e.target.value)}
            onPressEnter={() => void addPlugin()}
            placeholder="my-plugin"
          />
          <Button
            type="primary"
            icon={<PlusOutlined />}
            loading={busy}
            disabled={busy || !newId.trim()}
            onClick={() => void addPlugin()}
          >添加并启用</Button>
        </Space.Compact>
        {info && info.external.filter((id) => !info.enable.includes(id)).length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {info.external
              .filter((id) => !info.enable.includes(id))
              .map((id) => (
                <Tag
                  key={id}
                  icon={<PlusOutlined />}
                  style={{ cursor: 'pointer', marginInlineEnd: 0 }}
                  onClick={() => { if (!busy) void toggle(id, true); }}
                >{id}</Tag>
              ))}
          </div>
        )}
      </Card>

      {/* 插件列表 */}
      <Row gutter={[16, 16]}>
        {allIds.map((id) => {
          const enabled = info?.enable.includes(id) ?? false;
          const meta = BUILTIN_META[id];
          const builtin = (info?.builtin ?? []).includes(id);
          const missing = !builtin && !(info?.external ?? []).includes(id);
          return (
            <Col key={id} xs={24} md={12}>
              <Card>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Space size={6} wrap>
                      <Title level={5} style={{ margin: 0 }}>{meta?.name ?? id}</Title>
                      {builtin && <Tag color="gold" style={{ marginInlineEnd: 0 }}>内置</Tag>}
                      {missing && <Tag color="error" style={{ marginInlineEnd: 0 }}>文件缺失</Tag>}
                    </Space>
                    <Text
                      type="secondary"
                      className="block"
                      style={{ fontSize: 12, fontFamily: 'monospace', marginTop: 2 }}
                    >id: {id}</Text>
                  </div>
                  <Switch
                    checked={enabled}
                    loading={busy}
                    disabled={busy}
                    checkedChildren="已启用"
                    unCheckedChildren="未启用"
                    onChange={(checked) => void toggle(id, checked)}
                  />
                </div>
                <Paragraph type="secondary" style={{ marginTop: 8, marginBottom: 0 }}>
                  {meta?.description ?? (builtin ? '内置插件' : '外部插件（描述由插件自身提供）')}
                </Paragraph>
              </Card>
            </Col>
          );
        })}
        {info && allIds.length === 0 && (
          <Col span={24}>
            <Card><Empty description="还没有任何插件" /></Card>
          </Col>
        )}
      </Row>

      {/* DSH 工具插件 */}
      <Card
        title={<Space><ToolOutlined /><Title level={5} style={{ margin: 0 }}>DeepSeek Harness 工具插件</Title></Space>}
        extra={
          <Switch
            checked={info?.dsh.enabled ?? false}
            disabled={busy || !info}
            loading={busy}
            checkedChildren="已启用"
            unCheckedChildren="未启用"
            onChange={(checked) => void saveDsh({ enabled: checked })}
          />
        }
      >
        <Paragraph type="secondary" style={{ fontSize: 12 }}>
          挂载 DSH 市场里的 <Text strong>tool 型插件</Text>，模型会在聊天中按需调用。依赖 DSH agent / 沙箱 / 界面的插件不适用。
          <Link
            href="https://dshopen.org/zh/"
            target="_blank"
            rel="noreferrer"
            style={{ marginLeft: 4 }}
          >去 DSH 插件市场逛逛 →</Link>
        </Paragraph>

        <Space.Compact style={{ width: '100%', maxWidth: 520 }}>
          <Input
            value={dshPkg}
            onChange={(e) => setDshPkg(e.target.value)}
            onPressEnter={() => void addDsh()}
            placeholder="@scope/dsh-plugin-xxx"
          />
          <Button
            icon={<PlusOutlined />}
            loading={busy}
            disabled={busy || !dshPkg.trim()}
            onClick={() => void addDsh()}
          >添加</Button>
        </Space.Compact>

        {dshPackages.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {dshPackages.map((pkg) => (
              <Tag
                key={pkg}
                color="blue"
                icon={<ApiOutlined />}
                closable
                onClose={(e) => {
                  e.preventDefault();
                  void removeDsh(pkg);
                }}
              >{pkg}</Tag>
            ))}
          </div>
        )}

        {info && (info.dsh.tools.length > 0 || Object.keys(info.dsh.errors).length > 0) && (
          <div className="mt-3 flex flex-col gap-2">
            {info.dsh.tools.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {info.dsh.tools.map((name) => (
                  <Tag
                    key={name}
                    color="purple"
                    icon={<ApiOutlined />}
                    style={{ marginInlineEnd: 0, fontFamily: 'monospace' }}
                  >{name}</Tag>
                ))}
              </div>
            )}
            {Object.entries(info.dsh.errors).map(([pkg, err]) => (
              <Alert
                key={pkg}
                type="error"
                showIcon
                icon={<WarningOutlined />}
                message={`${pkg}: ${err}`}
              />
            ))}
          </div>
        )}
      </Card>

      {/* 开发指南 */}
      <Card
        title={<Space><BookOutlined /><Title level={5} style={{ margin: 0 }}>开发一个新插件</Title></Space>}
      >
        <Paragraph>
          只需在 <Text code>plugins/my-plugin/index.js</Text> 写：
        </Paragraph>
        <pre
          style={{
            background: '#FAFAFC',
            border: '1px solid #E7E9F2',
            borderRadius: 8,
            padding: 16,
            overflowX: 'auto',
            fontSize: 12,
            margin: 0,
          }}
        >
{`// plugins/my-plugin/index.js
export const plugin = {
  id: 'my-plugin',
  name: '我的插件',
  description: '做一点有趣的事',
  setup(ctx) {
    ctx.log('info', '插件已加载 ✨');
  },
  async onMessage(msg, ctx) {
    if (msg.content.startsWith('hi')) {
      await ctx.sendReply({
        channelId: msg.channelId,
        content: '嗨嗨～ (｡•̀ᴗ-)✧',
        replyMessageId: msg.id,
      });
      return true; // 拦截，不再交给 LLM
    }
    return null; // 不处理，继续下一个插件/适配器
  },
};
export default plugin;`}
        </pre>
      </Card>
    </div>
  );
}
