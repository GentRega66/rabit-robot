import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Empty,
  Segmented,
  Space,
  Spin,
  Table,
  Tag,
  Tooltip,
  Typography,
  type TableColumnsType,
} from 'antd';
import {
  BarChartOutlined,
  DatabaseOutlined,
  ReloadOutlined,
  SlidersOutlined,
} from '@ant-design/icons';
import {
  fetchUsage,
  type UsageKind,
  type UsageModelReport,
  type UsageRange,
  type UsageReport,
  type UsageTotals,
} from '../api';
import { Icon } from '../components/NavIcon';
import PageHeader from '../components/PageHeader';

const { Text } = Typography;

const RANGES: { id: UsageRange; label: string }[] = [
  { id: 'today', label: '今日' },
  { id: '7d', label: '近 7 天' },
  { id: '30d', label: '近 30 天' },
  { id: 'all', label: '全部' },
];

const KIND_META: Record<UsageKind, { label: string; color: string }> = {
  chat: { label: '对话', color: 'blue' },
  vision: { label: '识图', color: 'magenta' },
  embedding: { label: '向量', color: 'cyan' },
  tts: { label: '语音', color: 'gold' },
  image: { label: '生图', color: 'purple' },
};

function fmt(n: number): string {
  return (Number(n) || 0).toLocaleString('zh-CN');
}

function compact(n: number): string {
  const x = Number(n) || 0;
  if (x >= 1_000_000_000) return `${(x / 1_000_000_000).toFixed(1)}B`;
  if (x >= 1_000_000) return `${(x / 1_000_000).toFixed(1)}M`;
  if (x >= 10_000) return `${(x / 1_000).toFixed(1)}K`;
  return fmt(x);
}

function hasAnyUsage(t: UsageTotals): boolean {
  return t.totalTokens > 0 || t.requests > 0 || t.chars > 0;
}

const MODEL_COLUMNS: TableColumnsType<UsageModelReport> = [
  {
    title: '模型',
    dataIndex: 'model',
    key: 'model',
    render: (value: string) => <Text style={{ wordBreak: 'break-all' }}>{value}</Text>,
  },
  {
    title: '用量',
    key: 'usage',
    align: 'right',
    render: (_, m) =>
      m.totals.totalTokens > 0
        ? `${fmt(m.totals.totalTokens)} tokens`
        : m.totals.chars > 0
          ? `${fmt(m.totals.chars)} 字语音`
          : `${fmt(m.totals.requests)} 次请求`,
  },
  {
    title: '输入 / 输出',
    key: 'io',
    align: 'right',
    render: (_, m) => `入 ${fmt(m.totals.inputTokens)} · 出 ${fmt(m.totals.outputTokens)}`,
  },
  {
    title: '请求',
    key: 'requests',
    align: 'right',
    width: 90,
    render: (_, m) => fmt(m.totals.requests),
  },
  {
    title: '用途',
    key: 'kinds',
    render: (_, m) => (
      <Space size={[4, 4]} wrap>
        {m.kinds.map((k) => (
          <Tag key={k.kind} color={KIND_META[k.kind].color} style={{ marginInlineEnd: 0 }}>
            {KIND_META[k.kind].label} ·{' '}
            {k.kind === 'tts' ? `${fmt(k.chars)} 字` : fmt(k.totalTokens)}
          </Tag>
        ))}
      </Space>
    ),
  },
];

function renderKindDetails(m: UsageModelReport) {
  return (
    <Space direction="vertical" size={6} style={{ width: '100%' }}>
      {m.kinds.map((k) => (
        <Space key={k.kind} size={8} wrap>
          <Tag color={KIND_META[k.kind].color} style={{ marginInlineEnd: 0 }}>
            {KIND_META[k.kind].label}
          </Tag>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {k.kind === 'tts'
              ? `${fmt(k.requests)} 次${k.totalTokens ? ` · ${fmt(k.totalTokens)} tokens` : ' · 按字符计费'}`
              : `入 ${fmt(k.inputTokens)} · 出 ${fmt(k.outputTokens)} · ${fmt(k.requests)} 次`}
          </Text>
          {k.missingUsage > 0 && (
            <Text type="warning" style={{ fontSize: 12 }}>
              {fmt(k.missingUsage)} 次上游未返回 usage
            </Text>
          )}
        </Space>
      ))}
    </Space>
  );
}

export default function Usage() {
  const [range, setRange] = useState<UsageRange>('today');
  const [data, setData] = useState<UsageReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(
    async (showLoading = true) => {
      if (showLoading) setLoading(true);
      try {
        const r = await fetchUsage(range);
        setData(r);
        setError('');
      } catch (e: any) {
        setError(e?.message ?? String(e));
      } finally {
        setLoading(false);
      }
    },
    [range],
  );

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(false), 30_000);
    return () => clearInterval(timer);
  }, [load]);

  const totals = data?.totals;
  const hasData = !!data && data.providers.length > 0;
  const dailyMax = Math.max(1, ...(data?.daily.map((d) => d.totalTokens) ?? [0]));
  const labelEvery = Math.max(1, Math.ceil((data?.daily.length ?? 0) / 10));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <PageHeader
          title="用量"
          description="Token 与字符用量统计"
          icon={<BarChartOutlined />}
        />
        <Space size={12} wrap style={{ marginLeft: 'auto' }}>
          <Segmented
            value={range}
            onChange={(v) => setRange(v as UsageRange)}
            options={RANGES.map((r) => ({ label: r.label, value: r.id }))}
          />
          <Button
            icon={<ReloadOutlined />}
            loading={loading}
            onClick={() => void load()}
            title="刷新"
          >
            刷新
          </Button>
        </Space>
      </div>

      {error && <Alert type="error" showIcon message={`加载失败：${error}`} />}

      {/* 汇总卡片 */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: 16,
        }}
      >
        <SummaryCard icon="chart" label="总 Tokens" value={totals ? fmt(totals.totalTokens) : '—'} />
        <SummaryCard icon="cpu" label="输入 Tokens" value={totals ? fmt(totals.inputTokens) : '—'} />
        <SummaryCard icon="sparkles" label="输出 Tokens" value={totals ? fmt(totals.outputTokens) : '—'} />
        <SummaryCard icon="bubble" label="请求次数" value={totals ? fmt(totals.requests) : '—'} />
      </div>

      {/* 用途拆分 */}
      {data && data.byKind.length > 0 && (
        <Card
          title={
            <Space size={8}>
              <SlidersOutlined />
              <span>按用途拆分</span>
            </Space>
          }
          extra={
            <Text type="secondary" style={{ fontSize: 12 }}>
              {data.since ? `最早记录 ${data.since}` : '暂无数据'}
            </Text>
          }
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: 12,
            }}
          >
            {data.byKind.map((k) => (
              <div
                key={k.kind}
                style={{ border: '1px solid #E7E9F2', borderRadius: 10, padding: '10px 12px' }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <Tag color={KIND_META[k.kind].color} style={{ marginInlineEnd: 0 }}>
                    {KIND_META[k.kind].label}
                  </Tag>
                  <Text strong>
                    {k.kind === 'tts' ? `${fmt(k.chars)} 字` : fmt(k.totalTokens)}
                  </Text>
                </div>
                <Text type="secondary" style={{ display: 'block', marginTop: 4, fontSize: 11 }}>
                  {k.kind === 'tts'
                    ? `${fmt(k.requests)} 次${k.totalTokens ? ` · ${fmt(k.totalTokens)} tokens` : ' · 按字符计费'}`
                    : `入 ${fmt(k.inputTokens)} · 出 ${fmt(k.outputTokens)} · ${fmt(k.requests)} 次`}
                </Text>
                {k.missingUsage > 0 && (
                  <Text type="warning" style={{ display: 'block', marginTop: 2, fontSize: 10 }}>
                    {fmt(k.missingUsage)} 次上游未返回 usage
                  </Text>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* 每日趋势 */}
      {data && range !== 'today' && data.daily.some((d) => d.requests > 0) && (
        <Card
          title={
            <Space size={8}>
              <BarChartOutlined />
              <span>每日趋势</span>
            </Space>
          }
          extra={
            <Text type="secondary" style={{ fontSize: 12 }}>
              悬停查看当天明细
            </Text>
          }
        >
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 160 }}>
            {data.daily.map((d, i) => {
              const h = d.totalTokens > 0 ? Math.max(3, Math.round((d.totalTokens / dailyMax) * 100)) : 2;
              const showLabel = i % labelEvery === 0;
              return (
                <Tooltip
                  key={d.date}
                  title={`${d.date} · ${fmt(d.totalTokens)} tokens · ${fmt(d.requests)} 次请求`}
                >
                  <div
                    style={{
                      flex: 1,
                      minWidth: 0,
                      height: '100%',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'flex-end',
                      gap: 4,
                    }}
                  >
                    <div
                      style={{
                        width: '100%',
                        borderRadius: '6px 6px 0 0',
                        height: `${h}%`,
                        background:
                          d.totalTokens > 0
                            ? 'linear-gradient(180deg, #6E62B8 0%, #EFAFC6 100%)'
                            : '#EDEFF6',
                      }}
                    />
                    {showLabel && (
                      <Text type="secondary" style={{ fontSize: 9, whiteSpace: 'nowrap' }}>
                        {d.date.slice(5)}
                      </Text>
                    )}
                  </div>
                </Tooltip>
              );
            })}
          </div>
        </Card>
      )}

      {/* 分 Provider / 模型明细 */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <Space size={8}>
          <DatabaseOutlined />
          <Text strong style={{ fontSize: 15 }}>
            分模型明细
          </Text>
        </Space>
        {data && (
          <Text type="secondary" style={{ fontSize: 12 }}>
            更新于 {new Date(data.generatedAt).toLocaleTimeString()}
          </Text>
        )}
      </div>

      {loading && !data && (
        <Card>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              padding: 24,
            }}
          >
            <Spin />
            <Text type="secondary">统计加载中…</Text>
          </div>
        </Card>
      )}

      {!loading && !hasData && (
        <Card>
          <Empty description="这个时间段还没有调用记录">
            <Text type="secondary" style={{ fontSize: 12 }}>
              统计从本版本上线后开始记录，历史调用不会补记。聊天、识图、记忆向量和语音合成都会计入。
            </Text>
          </Empty>
        </Card>
      )}

      {data && hasData && (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          {data.providers.map((p) => (
            <Card
              key={p.id}
              title={
                <div style={{ minWidth: 0 }}>
                  <Text strong style={{ display: 'block' }}>
                    {p.name}
                  </Text>
                  <Text type="secondary" style={{ fontSize: 11 }}>
                    {p.id}
                    {p.protocol ? ` · ${p.protocol}` : ''}
                  </Text>
                </div>
              }
              extra={
                <div style={{ textAlign: 'right' }}>
                  <Text strong style={{ display: 'block', fontSize: 16 }}>
                    {compact(p.totals.totalTokens)}
                  </Text>
                  <Text type="secondary" style={{ fontSize: 11 }}>
                    tokens · {fmt(p.totals.requests)} 次请求
                    {p.totals.chars > 0 ? ` · ${fmt(p.totals.chars)} 字语音` : ''}
                  </Text>
                </div>
              }
            >
              <Table<UsageModelReport>
                dataSource={p.models}
                columns={MODEL_COLUMNS}
                rowKey="model"
                size="small"
                pagination={false}
                scroll={{ x: 720 }}
                expandable={{
                  rowExpandable: (m) => m.kinds.length > 0,
                  expandedRowRender: renderKindDetails,
                }}
                locale={{
                  emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无模型数据" />,
                }}
              />
            </Card>
          ))}
        </Space>
      )}

      {hasData && !hasAnyUsage(data!.totals) && (
        <Text type="secondary" style={{ textAlign: 'center', fontSize: 12 }}>
          该时间段只有请求记录，上游没有返回 Token 数。
        </Text>
      )}

      <Text type="secondary" style={{ fontSize: 11, lineHeight: 1.8 }}>
        说明：Token 总数只汇总上游返回的 usage；未返回 usage 的调用会计入「未返回」次数，不会用字数估算。
        语音合成按字符单独统计，不混进 Token；MiMo 如果返回 usage，也会记在该模型下。不同 Provider
        即使模型同名也分开显示。
      </Text>
    </div>
  );
}

function SummaryCard({
  icon,
  label,
  value,
}: {
  icon: 'chart' | 'cpu' | 'sparkles' | 'bubble';
  label: string;
  value: string;
}) {
  return (
    <Card styles={{ body: { padding: 20 } }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
        <span style={{ color: '#EFAFC6', display: 'inline-flex' }}>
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
