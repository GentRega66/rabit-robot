import { useEffect, useState } from 'react';
import {
  App as AntdApp,
  Alert,
  Button,
  Card,
  Empty,
  Input,
  List,
  Pagination,
  Segmented,
  Select,
  Space,
  Spin,
  Tag,
  Typography,
} from 'antd';
import {
  ApiOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  UnorderedListOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { api, type Mem0Memory } from '../api';
import PageHeader from '../components/PageHeader';

const { Text } = Typography;

type Mode = 'ping' | 'list' | 'search';

export default function Memories() {
  const { message, modal } = AntdApp.useApp();

  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [ping, setPing] = useState<{ ok: boolean; message: string } | null>(null);
  const [mode, setMode] = useState<Mode>('list');
  const [results, setResults] = useState<Mem0Memory[]>([]);
  const [loading, setLoading] = useState(false);

  const [scope, setScope] = useState<'all' | 'user' | 'group'>('all');
  const [userId, setUserId] = useState('');
  const [agentId, setAgentId] = useState('');
  const [query, setQuery] = useState('');

  // 分页（仅「列出全部」模式）
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [sort, setSort] = useState<'desc' | 'asc'>('desc');

  useEffect(() => {
    api<any>('/api/config').then((c) => setEnabled(c.mem0?.enabled)).catch(() => setEnabled(false));
    void runList(1);
  }, []);

  const runPing = async () => {
    setMode('ping');
    const r = await api<{ ok: boolean; message: string }>('/api/mem0/ping').catch(() => ({ ok: false, message: '请求失败' }));
    setPing(r);
  };

  const runList = async (targetPage = 1, size = pageSize, order: 'desc' | 'asc' = sort) => {
    setMode('list');
    setLoading(true);
    const params = new URLSearchParams();
    if (scope === 'user' && userId) params.set('user_id', userId);
    if (scope === 'group' && agentId) params.set('agent_id', agentId);
    params.set('page', String(targetPage));
    params.set('pageSize', String(size));
    params.set('sort', order);
    const r = await api<{ items: Mem0Memory[]; total: number }>(`/api/mem0?${params}`).catch(() => ({ items: [], total: 0 }));
    setResults(r.items ?? []);
    setTotal(r.total ?? 0);
    setPageSize(size);
    setSort(order);
    setPage(targetPage);
    setLoading(false);
  };

  const runSearch = async () => {
    setMode('search');
    setLoading(true);
    const r = await api<{ ok: boolean; results: Mem0Memory[] }>('/api/mem0/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        query,
        userId: scope !== 'group' ? userId || undefined : undefined,
        agentId: scope !== 'user' ? agentId || undefined : undefined,
      }),
    }).catch(() => ({ ok: false, results: [] }));
    setResults(r.results);
    setTotal(r.results?.length ?? 0);
    setLoading(false);
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const clearAll = () => {
    const msg = scope === 'all'
      ? '确定清空全部记忆？这个操作无法恢复！'
      : `确定清空 ${scope === 'user' ? `用户 ${userId}` : `群 ${agentId}`} 的全部记忆？`;
    modal.confirm({
      title: '清空记忆',
      content: msg,
      okText: '清空',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        const params = new URLSearchParams();
        if (scope === 'user' && userId) params.set('user_id', userId);
        if (scope === 'group' && agentId) params.set('agent_id', agentId);
        const r = await api<{ ok: boolean }>(`/api/mem0?${params}`, { method: 'DELETE' }).catch(() => ({ ok: false }));
        if (r.ok) {
          message.success('已清空 ✨');
          void runList(1);
        } else {
          message.error('清空失败，请稍后再试');
        }
      },
    });
  };

  return (
    <div style={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <PageHeader
        title="记忆管理"
        description="长期记忆检索与清理"
        icon={<DatabaseOutlined />}
      />

      <div className="flex items-center justify-end gap-2" style={{ marginTop: -8, marginBottom: 12 }}>
        <Tag color={enabled ? 'green' : 'red'} style={{ marginInlineEnd: 0 }}>
          {enabled ? '✓ 已启用' : '未启用'}
        </Tag>
        <Button size="small" icon={<ApiOutlined />} onClick={() => void runPing()}>测试连通</Button>
      </div>

      {ping && (
        <Alert
          style={{ marginBottom: 16 }}
          showIcon
          type={ping.ok ? 'success' : 'error'}
          message={ping.message}
        />
      )}

      {/* 查询区（固定） */}
      <Card size="small" style={{ marginBottom: 16 }}>
        <Segmented
          style={{ marginBottom: 12 }}
          value={mode}
          onChange={(v) => setMode(v as Mode)}
          options={[
            { value: 'list', label: <span><UnorderedListOutlined /> 列出全部</span> },
            { value: 'search', label: <span><SearchOutlined /> 语义搜索</span> },
          ]}
        />

        <div className="grid md:grid-cols-4 gap-3">
          <div>
            <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 4 }}>范围</Text>
            <Select
              style={{ width: '100%' }}
              value={scope}
              onChange={(v) => setScope(v as 'all' | 'user' | 'group')}
              options={[
                { value: 'all', label: '所有' },
                { value: 'user', label: '按用户' },
                { value: 'group', label: '按群' },
              ]}
            />
          </div>
          {(scope === 'all' || scope === 'user') && (
            <div>
              <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 4 }}>userId（可选）</Text>
              <Input value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="QQ 用户 ID" />
            </div>
          )}
          {(scope === 'all' || scope === 'group') && (
            <div>
              <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 4 }}>群 agentId（可选）</Text>
              <Input value={agentId} onChange={(e) => setAgentId(e.target.value)} placeholder="guildId" />
            </div>
          )}
          {mode === 'search' && (
            <div>
              <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 4 }}>搜索 query</Text>
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onPressEnter={() => { if (query) void runSearch(); }}
                placeholder="用户喜欢什么？"
              />
            </div>
          )}
        </div>

        <Space style={{ marginTop: 12 }}>
          {mode === 'list' && (
            <Button type="primary" icon={<UnorderedListOutlined />} onClick={() => void runList(1)}>列出</Button>
          )}
          {mode === 'search' && (
            <Button type="primary" icon={<SearchOutlined />} disabled={!query} onClick={() => void runSearch()}>
              搜索
            </Button>
          )}
          <Button danger icon={<DeleteOutlined />} onClick={clearAll}>清空当前范围</Button>
        </Space>
      </Card>

      {/* 结果：只有中间列表滚动，分页固定在底部 */}
      <Card
        size="small"
        style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}
        styles={{ body: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } }}
      >
        <div className="flex items-center justify-between" style={{ marginBottom: 12 }}>
          <Text strong>记忆条目</Text>
          {mode !== 'ping' && (
            <Text type="secondary" style={{ fontSize: 12 }}>
              共 {total} 条{mode === 'list' && total > 0 && ` · 第 ${page}/${totalPages} 页`}
            </Text>
          )}
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', paddingRight: 4 }}>
          {loading && (
            <div style={{ textAlign: 'center', padding: 48 }}>
              <Spin />
            </div>
          )}
          {!loading && mode === 'ping' && (
            <Empty description="点「测试连通」按钮检查 Mem0 云端" />
          )}
          {!loading && mode !== 'ping' && results.length === 0 && (
            <Empty
              description={(
                <div>
                  <div>还没有存储任何记忆</div>
                  <Text type="secondary" style={{ fontSize: 11 }}>
                    等机器人被 @ 一次就会自动写入（如果已启用 Mem0）
                  </Text>
                </div>
              )}
            />
          )}
          {!loading && results.length > 0 && (
            <List
              split={false}
              dataSource={results}
              renderItem={(m) => (
                <List.Item style={{ display: 'block', padding: 0, marginBottom: 8, border: 'none' }}>
                  <div style={{ border: '1px solid #E7E9F2', borderRadius: 10, padding: 10 }}>
                    <div className="flex items-center gap-1 flex-wrap" style={{ marginBottom: 4 }}>
                      {m.user_id && <Tag color="blue">user:{m.user_id.slice(0, 12)}</Tag>}
                      {m.agent_id && <Tag color="magenta">group:{m.agent_id.slice(0, 12)}</Tag>}
                      {m.score != null && <Tag color="gold">相似度 {(m.score * 100).toFixed(0)}%</Tag>}
                      {m.categories?.slice(0, 2).map((c) => (
                        <Tag key={c}>{c}</Tag>
                      ))}
                      {m.created_at && (
                        <Text type="secondary" style={{ fontSize: 10, marginLeft: 'auto' }}>
                          {new Date(m.created_at).toLocaleString()}
                        </Text>
                      )}
                    </div>
                    <Text style={{ display: 'block', paddingLeft: 4 }}>{m.memory}</Text>
                  </div>
                </List.Item>
              )}
            />
          )}
        </div>

        {/* 分页（固定） */}
        {mode === 'list' && total > 0 && (
          <div
            className="flex items-center justify-between gap-3 flex-wrap"
            style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid #E7E9F2' }}
          >
            <Space size={8}>
              <Text type="secondary" style={{ fontSize: 12 }}>排序</Text>
              <Segmented
                size="small"
                value={sort}
                onChange={(v) => void runList(page, pageSize, v as 'desc' | 'asc')}
                options={[
                  { value: 'desc', label: '新 → 旧' },
                  { value: 'asc', label: '旧 → 新' },
                ]}
              />
            </Space>
            <Pagination
              size="small"
              current={page}
              pageSize={pageSize}
              total={total}
              showSizeChanger
              pageSizeOptions={['20', '50', '100']}
              showQuickJumper
              onChange={(p, s) => void runList(s !== pageSize ? 1 : p, s)}
            />
          </div>
        )}
      </Card>
    </div>
  );
}
