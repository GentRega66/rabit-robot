import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  App,
  Button,
  Card,
  Empty,
  List,
  Space,
  Tag,
  Typography,
} from 'antd';
import {
  ApiOutlined,
  CheckCircleFilled,
  DashboardOutlined,
  ExclamationCircleFilled,
  FileTextOutlined,
  ReloadOutlined,
  RocketOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { api, type LogEntry, type BotConfig } from '../api';
import { Icon, type IconName } from '../components/NavIcon';
import PageHeader from '../components/PageHeader';
import { evaluateConfigHealth } from '../utils/configHealth';
import { SAKURA_ACCENT } from '../theme';

const { Title, Text } = Typography;

interface Props { ws: WebSocket | null }

export default function Dashboard({ ws }: Props) {
  const { message, modal } = App.useApp();
  const navigate = useNavigate();
  const [config, setConfig] = useState<BotConfig | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [stats, setStats] = useState({ atMessages: 0, replies: 0 });

  // 配置体检：核心必配 3 步 + 配置冲突/优化建议
  const health = useMemo(() => (config ? evaluateConfigHealth(config) : null), [config]);

  useEffect(() => {
    api<BotConfig>('/api/config').then(setConfig).catch(() => {});
    api<LogEntry[]>('/api/logs').then((arr) => setLogs(arr.slice(-20))).catch(() => {});
  }, []);

  // 今日统计走后端（落盘，重启不丢），前端每 20 秒同步一次
  useEffect(() => {
    const load = () =>
      api<{ atMessages: number; replies: number }>('/api/stats').then(setStats).catch(() => {});
    load();
    const timer = setInterval(load, 20000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!ws) return;
    const onMsg = (ev: MessageEvent) => {
      try {
        const d = JSON.parse(ev.data);
        if (d.type === 'log') {
          setLogs((prev) => [...prev, d.data].slice(-30));
        }
      } catch {}
    };
    ws.addEventListener('message', onMsg);
    return () => ws.removeEventListener('message', onMsg);
  }, [ws]);

  const restart = () => {
    modal.confirm({
      title: '确定要重启机器人吗？',
      onOk: async () => {
        try {
          await api('/api/restart', { method: 'POST' });
          message.success('✨ 重启完成');
        } catch (e: any) {
          message.error('重启失败：' + e.message);
        }
      },
    });
  };

  const modeLabel = config?.mode === 'dsh' ? 'DSH 转发模式' : '本地 LLM 模式';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <PageHeader
        title="仪表盘"
        description="一眼看完运行状态"
        icon={<DashboardOutlined />}
      />

      {/* 新手配置引导 / 配置体检 */}
      {health && (!health.coreReady || health.issues.length > 0) && (
        <Card
          title={
            <Space size={8} wrap>
              <RocketOutlined />
              <span>{health.coreReady ? '配置体检' : '新手配置引导'}</span>
              {health.coreReady ? (
                <Tag color="success" style={{ marginInlineEnd: 0 }}>核心配置已完成</Tag>
              ) : (
                <Tag color="warning" style={{ marginInlineEnd: 0 }}>
                  核心必配 {health.coreDoneCount}/{health.coreTotalCount}
                </Tag>
              )}
            </Space>
          }
          extra={
            <Button
              type={health.coreReady ? 'default' : 'primary'}
              size="small"
              icon={<RocketOutlined />}
              onClick={() => navigate(health.coreReady ? '/config' : '/config?wizard=1')}
            >
              {health.coreReady ? '打开配置页' : '打开配置向导'}
            </Button>
          }
        >
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            {!health.coreReady && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                {health.coreSteps.map((s, idx) => (
                  <div
                    key={s.key}
                    style={{
                      flex: '1 1 240px',
                      minWidth: 0,
                      border: '1px solid #E7E9F2',
                      borderRadius: 10,
                      padding: '10px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <Space size={6} align="start">
                      {s.ok ? (
                        <CheckCircleFilled style={{ color: '#52c41a', marginTop: 2 }} />
                      ) : (
                        <ExclamationCircleFilled style={{ color: '#faad14', marginTop: 2 }} />
                      )}
                      <Text strong>
                        {idx + 1}. {s.title}
                      </Text>
                    </Space>
                    <Text type="secondary" style={{ fontSize: 12, minHeight: 36 }}>
                      {s.summary}
                    </Text>
                    {!s.ok && (
                      <Button
                        size="small"
                        type="link"
                        style={{ paddingInline: 0, alignSelf: 'flex-start' }}
                        onClick={() => navigate(`/config?wizard=1&step=${s.wizardStep}`)}
                      >
                        {s.actionLabel} →
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {health.issues.map((i) => (
              <div key={i.id} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Tag
                  color={i.level === 'error' ? 'error' : i.level === 'warning' ? 'warning' : 'default'}
                  style={{ marginInlineEnd: 0 }}
                >
                  {i.level === 'error' ? '冲突' : i.level === 'warning' ? '注意' : '建议'}
                </Tag>
                <Text strong>{i.title}</Text>
                <Text type="secondary">{i.description}</Text>
                <Button
                  size="small"
                  type="link"
                  style={{ paddingInline: 0 }}
                  onClick={() => navigate(`/config?tab=${i.tab}`)}
                >
                  {i.actionLabel} →
                </Button>
              </div>
            ))}
          </Space>
        </Card>
      )}

      {/* 主页立绘 */}
      <Card styles={{ body: { padding: 0 } }}>
        <div style={{ display: 'flex', flexWrap: 'wrap' }}>
          <div
            style={{
              flex: '1 1 320px',
              minWidth: 0,
              padding: '24px 28px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
            }}
          >
            <Title level={4} style={{ margin: 0 }}>
              欢迎回来～
            </Title>
            <Text type="secondary" style={{ marginTop: 6 }}>
              Rabbit Robot 已就位，网关、记忆和插件都在正常运转，今天的消息也交给我吧！
            </Text>
            <Space size={[8, 8]} wrap style={{ marginTop: 16 }}>
              <Tag color="purple">{modeLabel}</Tag>
              <Tag color="blue">
                {config ? `${config.activeLLM.providerId}/${config.activeLLM.modelId}` : '模型加载中…'}
              </Tag>
              <Tag icon={<ApiOutlined />}>{config?.plugins.enable.length ?? 0} 个插件</Tag>
            </Space>
          </div>
          <div
            style={{
              flex: '0 1 300px',
              minWidth: 220,
              padding: 16,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'linear-gradient(180deg, #F3F1FA 0%, #FBF7F9 100%)',
            }}
          >
            <img
              src="/home-hero.jpg"
              alt="Rabbit Robot 吉祥物"
              className="floaty"
              style={{
                width: '100%',
                maxHeight: 320,
                objectFit: 'contain',
                borderRadius: 12,
              }}
            />
          </div>
        </div>
      </Card>

      {/* 数据卡片 */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: 16,
        }}
      >
        <StatCard icon="mode" label="运行模式" value={modeLabel} />
        <StatCard
          icon="robot"
          label="模型"
          value={
            config?.mode === 'local'
              ? `${config.activeLLM.providerId || '—'}/${config.activeLLM.modelId || '—'}`
              : 'DSH 侧'
          }
        />
        <StatCard
          icon="plugins"
          label="已启用插件"
          value={String(config?.plugins.enable.length ?? 0)}
        />
        <StatCard icon="bubble" label="今日 @消息" value={String(stats.atMessages)} />
      </div>

      {/* 快速操作 */}
      <Card styles={{ body: { padding: 16 } }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <Button type="primary" icon={<ReloadOutlined />} onClick={restart}>
            重启机器人
          </Button>
          <Button icon={<SettingOutlined />} onClick={() => navigate('/config')}>
            前往配置
          </Button>
          <Button icon={<ApiOutlined />} onClick={() => navigate('/plugins')}>
            插件管理
          </Button>
          <Button icon={<FileTextOutlined />} onClick={() => navigate('/logs')}>
            查看日志
          </Button>
          <Text type="secondary" style={{ fontSize: 12, marginLeft: 'auto' }}>
            监听{' '}
            <Text strong>
              {config?.server.host}:{config?.server.port}
            </Text>{' '}
            · QQ Sandbox: <Text strong>{String(config?.qq.sandbox)}</Text>
          </Text>
        </div>
      </Card>

      {/* 互动能力状态 */}
      <Card styles={{ body: { padding: '12px 16px' } }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <Text type="secondary" style={{ fontSize: 12 }}>
            互动能力
          </Text>
          <Tag
            color={config?.mood.enabled ? 'magenta' : undefined}
            icon={<Icon name="heart" size={12} />}
          >
            情绪状态机 · {config?.mood.enabled ? '已启用' : '已关闭'}
          </Tag>
          <Tag
            color={config?.proactive.enabled ? 'blue' : undefined}
            icon={<Icon name="bubble" size={12} />}
          >
            主动搭话 ·{' '}
            {config?.proactive.enabled
              ? `每 ${config.proactive.checkIntervalMinutes} 分钟扫描`
              : '已关闭'}
          </Tag>
          <Button
            type="link"
            size="small"
            style={{ marginLeft: 'auto', paddingInline: 0 }}
            onClick={() => navigate('/config')}
          >
            调整 →
          </Button>
        </div>
      </Card>

      {/* 最近日志 */}
      <Card
        title={
          <Space size={8}>
            <FileTextOutlined />
            <span>最近日志</span>
          </Space>
        }
        extra={
          <Text type="secondary" style={{ fontSize: 12 }}>
            实时推送
          </Text>
        }
      >
        <List<LogEntry>
          dataSource={logs}
          size="small"
          split={false}
          locale={{
            emptyText: (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="等待日志输出…" />
            ),
          }}
          style={{
            maxHeight: 320,
            overflowY: 'auto',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
            fontSize: 12,
          }}
          renderItem={(l) => (
            <List.Item style={{ padding: '4px 0', borderBlockEnd: 'none' }}>
              <Space size={8} align="start" style={{ width: '100%' }}>
                <Tag
                  color={levelColor(l.level)}
                  style={{ marginInlineEnd: 0, minWidth: 54, textAlign: 'center' }}
                >
                  {l.level}
                </Tag>
                <Text type="secondary" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                  {new Date(l.time).toLocaleTimeString()}
                </Text>
                <Text style={{ fontSize: 12, wordBreak: 'break-all' }}>{l.message}</Text>
              </Space>
            </List.Item>
          )}
        />
      </Card>
    </div>
  );
}

function StatCard({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return (
    <Card styles={{ body: { padding: 20 } }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
        <span style={{ color: SAKURA_ACCENT, display: 'inline-flex' }}>
          <Icon name={icon} size={20} />
        </span>
        <Text type="secondary" style={{ fontSize: 12 }}>
          {label}
        </Text>
        <Text
          strong
          title={value}
          style={{
            fontSize: 16,
            display: 'block',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {value}
        </Text>
      </div>
    </Card>
  );
}

function levelColor(level: LogEntry['level']): string | undefined {
  switch (level) {
    case 'error': return 'red';
    case 'warn':  return 'orange';
    case 'debug': return undefined;
    default:      return 'blue';
  }
}
