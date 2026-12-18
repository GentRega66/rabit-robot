import { useEffect, useRef, useState } from 'react';
import { Button, Card, Checkbox, Empty, List, Select, Space, Tag, Typography } from 'antd';
import { ClearOutlined, FileTextOutlined } from '@ant-design/icons';
import { api, type LogEntry } from '../api';
import PageHeader from '../components/PageHeader';

const { Text } = Typography;

type LevelFilter = 'all' | LogEntry['level'];

interface Props { ws: WebSocket | null }

const FILTER_OPTIONS: { value: LevelFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'info', label: 'info' },
  { value: 'warn', label: 'warn' },
  { value: 'error', label: 'error' },
  { value: 'debug', label: 'debug' },
];

export default function Logs({ ws }: Props) {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [filter, setFilter] = useState<LevelFilter>('all');
  const [autoScroll, setAutoScroll] = useState(true);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<LogEntry[]>('/api/logs').then((arr) => setLogs(arr)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!ws) return;
    const onMsg = (ev: MessageEvent) => {
      try {
        const d = JSON.parse(ev.data);
        if (d.type === 'log') {
          setLogs((prev) => [...prev, d.data]);
        }
      } catch {}
    };
    ws.addEventListener('message', onMsg);
    return () => ws.removeEventListener('message', onMsg);
  }, [ws]);

  useEffect(() => {
    if (autoScroll) boxRef.current?.scrollTo({ top: boxRef.current.scrollHeight });
  }, [logs, autoScroll]);

  const filtered = filter === 'all' ? logs : logs.filter((l) => l.level === filter);

  const clear = () => setLogs([]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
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
          title="日志"
          description="实时查看后端运行日志"
          icon={<FileTextOutlined />}
        />

        <Space size={12} wrap style={{ marginLeft: 'auto' }}>
          <Select<LevelFilter>
            value={filter}
            onChange={(v) => setFilter(v)}
            options={FILTER_OPTIONS}
            style={{ width: 120 }}
          />
          <Checkbox checked={autoScroll} onChange={(e) => setAutoScroll(e.target.checked)}>
            自动滚动
          </Checkbox>
          <Button icon={<ClearOutlined />} onClick={clear}>
            清空
          </Button>
        </Space>
      </div>

      <Card styles={{ body: { padding: 12 } }}>
        <div
          ref={boxRef}
          style={{
            height: 560,
            overflowY: 'auto',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
            fontSize: 12,
            lineHeight: 1.7,
          }}
        >
          <List<LogEntry>
            dataSource={filtered}
            size="small"
            split={false}
            locale={{
              emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无日志" />,
            }}
            renderItem={(l) => (
              <List.Item style={{ padding: '3px 0', borderBlockEnd: 'none' }}>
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
                  {l.meta != null && (
                    <Text
                      type="secondary"
                      style={{
                        fontSize: 12,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        maxWidth: 320,
                      }}
                    >
                      {JSON.stringify(l.meta) as string}
                    </Text>
                  )}
                </Space>
              </List.Item>
            )}
          />
        </div>
      </Card>
    </div>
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
