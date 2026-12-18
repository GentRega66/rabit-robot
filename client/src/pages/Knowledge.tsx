import { useEffect, useState } from 'react';
import {
  Alert, App, Button, Card, Col, Empty, Input, List, Modal, Row, Space, Spin, Tag, Typography, Upload,
} from 'antd';
import {
  BookOutlined, BulbOutlined, ClearOutlined, DeleteOutlined, DownloadOutlined, EditOutlined,
  FileTextOutlined, PlusOutlined, ReloadOutlined, RobotOutlined, SaveOutlined, SearchOutlined,
  UploadOutlined, WarningOutlined,
} from '@ant-design/icons';
import { api } from '../api';
import type { KbDoc, KbDocDetail, KbHit } from '../api';
import PageHeader from '../components/PageHeader';

const { Text, Title } = Typography;

function splitTags(raw: string): string[] {
  return [...new Set(raw.split(/[,，、\s]+/).map((s) => s.trim()).filter(Boolean))];
}

export default function Knowledge() {
  const { message, modal } = App.useApp();

  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [mode, setMode] = useState<'vector' | 'keyword'>('keyword');
  const [embedder, setEmbedder] = useState<{ providerId: string; modelId: string; dimension: number } | null>(null);
  const [allTags, setAllTags] = useState<string[]>([]);
  const [aliases, setAliases] = useState<Record<string, string>>({});

  // 文档列表
  const [docs, setDocs] = useState<KbDoc[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [loading, setLoading] = useState(false);

  // 检索
  const [query, setQuery] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [hits, setHits] = useState<KbHit[] | null>(null);
  const [searching, setSearching] = useState(false);

  // 新增文档
  const [form, setForm] = useState({ title: '', tags: '', source: '', content: '' });
  const [saving, setSaving] = useState(false);

  // AI 生成弹窗（自然语言）
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiDraft, setAiDraft] = useState<{ title: string; content: string; tags: string[]; source: string } | null>(null);

  // 文件导入弹窗
  const [fileOpen, setFileOpen] = useState(false);
  const [fileLoading, setFileLoading] = useState(false);
  const [fileDrafts, setFileDrafts] = useState<{ title: string; content: string; tags: string[]; source: string }[] | null>(null);
  const [fileCursor, setFileCursor] = useState(0);

  // 知识库整体导出 / 导入（JSON，用于多机器人之间同步）
  const [importing, setImporting] = useState(false);

  // 别名
  const [aliasDraft, setAliasDraft] = useState({ from: '', to: '' });

  // 文档详情 / 编辑
  const [detail, setDetail] = useState<KbDocDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({ title: '', tags: '', source: '', content: '' });
  const [detailSaving, setDetailSaving] = useState(false);

  const reloadMeta = async () => {
    const r = await api<{
      enabled: boolean;
      mode: 'vector' | 'keyword';
      embedder: { providerId: string; modelId: string; dimension: number } | null;
      tags: string[];
      aliases: Record<string, string>;
    }>('/api/kb')
      .catch(() => ({ enabled: false, mode: 'keyword' as const, embedder: null, tags: [], aliases: {} }));
    setEnabled(r.enabled);
    setMode(r.mode ?? 'keyword');
    setEmbedder(r.embedder ?? null);
    setAllTags(r.tags ?? []);
    setAliases(r.aliases ?? {});
  };

  const reloadDocs = async (targetPage = 1, size = pageSize) => {
    setLoading(true);
    const r = await api<{ items: KbDoc[]; total: number; page: number; pageSize: number }>(
      `/api/kb/docs?page=${targetPage}&pageSize=${size}`,
    ).catch(() => ({ items: [], total: 0, page: 1, pageSize: size }));
    setDocs(r.items ?? []);
    setTotal(r.total ?? 0);
    setPage(r.page ?? targetPage);
    setPageSize(r.pageSize ?? size);
    setLoading(false);
  };

  useEffect(() => {
    void reloadMeta();
    void reloadDocs(1);
  }, []);

  const refresh = async () => {
    await Promise.all([reloadMeta(), reloadDocs(page)]);
  };

  const runSearch = async (override?: { query?: string; tags?: string[] }) => {
    const q = (override?.query ?? query).trim();
    const tags = override?.tags ?? splitTags(tagFilter);
    if (!q && tags.length === 0) return;
    setSearching(true);
    const r = await api<{ ok: boolean; results: KbHit[] }>('/api/kb/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: q, tags }),
    }).catch(() => ({ ok: false, results: [] }));
    setHits(r.results ?? []);
    setSearching(false);
  };

  const openDoc = async (id: number, startEditing = false) => {
    setDetailLoading(true);
    setEditing(false);
    setDetail(null);
    const r = await api<KbDocDetail>(`/api/kb/docs/${id}`).catch(() => null);
    setDetailLoading(false);
    if (!r) {
      message.error('读取文档详情失败');
      return;
    }
    setDetail(r);
    setEditForm({ title: r.title, tags: r.tags.join(', '), source: r.source, content: r.content });
    if (startEditing) setEditing(true);
  };

  const closeDetail = () => {
    if (detailSaving) return;
    setDetail(null);
    setEditing(false);
  };

  const saveDetail = async () => {
    if (!detail) return;
    if (!editForm.title.trim() || !editForm.content.trim()) {
      message.warning('标题和正文不能为空');
      return;
    }
    setDetailSaving(true);
    try {
      const r = await api<{ ok: boolean; error?: string }>(`/api/kb/docs/${detail.id}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: editForm.title,
          tags: splitTags(editForm.tags),
          source: editForm.source,
          content: editForm.content,
        }),
      }).catch(() => ({ ok: false, error: '请求失败' }));
      if (!r.ok) {
        message.error(`保存失败：${r.error ?? '未知错误'}`);
        return;
      }
      const fresh = await api<KbDocDetail>(`/api/kb/docs/${detail.id}`).catch(() => null);
      if (fresh) {
        setDetail(fresh);
        setEditForm({ title: fresh.title, tags: fresh.tags.join(', '), source: fresh.source, content: fresh.content });
      }
      setEditing(false);
      message.success('文档已更新，切片与向量已重建');
      await Promise.all([reloadMeta(), reloadDocs(page)]);
    } finally {
      setDetailSaving(false);
    }
  };

  const addDoc = async () => {
    if (!form.title.trim() || !form.content.trim()) return;
    setSaving(true);
    try {
      const r = await api<{ ok: boolean; id?: number; error?: string }>('/api/kb/docs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: form.title,
          tags: splitTags(form.tags),
          source: form.source,
          content: form.content,
        }),
      }).catch(() => ({ ok: false, error: '请求失败' }));
      if (!r.ok) {
        message.error(`保存失败：${r.error ?? '未知错误'}`);
        return;
      }
      setForm({ title: '', tags: '', source: '', content: '' });
      message.success('已加入知识库并完成切片');
      await Promise.all([reloadMeta(), reloadDocs(1)]);
    } finally {
      setSaving(false);
    }
  };

  const removeDoc = (doc: KbDoc) => {
    modal.confirm({
      title: '删除文档',
      content: `确定删除「${doc.title}」？切片和向量会一起删掉。`,
      okText: '删除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        await api(`/api/kb/docs/${doc.id}`, { method: 'DELETE' }).catch(() => null);
        message.success('已删除');
        await Promise.all([reloadMeta(), reloadDocs(page)]);
      },
    });
  };

  const saveAliases = async (next: Record<string, string>) => {
    const r = await api<{ ok: boolean; aliases: Record<string, string> }>('/api/kb/aliases', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ aliases: next }),
    }).catch(() => ({ ok: false, aliases }));
    setAliases(r.aliases ?? next);
  };

  const addAlias = async () => {
    const from = aliasDraft.from.trim();
    const to = aliasDraft.to.trim();
    if (!from || !to) return;
    await saveAliases({ ...aliases, [from]: to });
    setAliasDraft({ from: '', to: '' });
    message.success('别名已保存');
  };

  const removeAlias = async (key: string) => {
    const next = { ...aliases };
    delete next[key];
    await saveAliases(next);
  };

  // -------- AI 生成知识库 --------
  const runAiGenerate = async () => {
    if (!aiPrompt.trim()) return;
    setAiLoading(true);
    try {
      const r = await fetch('/api/kb/ai-generate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ description: aiPrompt }),
      }).then((res) => res.json());
      if (!r?.ok) { message.error(`AI 生成失败：${r?.message ?? '未知错误'}`); return; }
      setAiDraft(r.doc);
    } catch (e) {
      message.error(`AI 生成失败：${(e as Error).message}`);
    } finally {
      setAiLoading(false);
    }
  };

  const confirmAiDoc = async (draft: typeof aiDraft) => {
    if (!draft) return;
    const r = await api<{ ok: boolean; id?: number; error?: string }>('/api/kb/docs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: draft.title, tags: draft.tags, source: draft.source, content: draft.content }),
    }).catch(() => ({ ok: false, error: '请求失败' }));
    if (!r.ok) { message.error(`入库失败：${r.error ?? '未知错误'}`); return; }
    setAiOpen(false);
    setAiDraft(null);
    setAiPrompt('');
    message.success('AI 草稿已入库并完成切片');
    await Promise.all([reloadMeta(), reloadDocs(1)]);
  };

  // -------- 文件导入 --------
  const runFileImport = async (file: File) => {
    if (!file) return;
    setFileLoading(true);
    setFileDrafts(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await fetch('/api/kb/import-file', { method: 'POST', body: fd }).then((res) => res.json());
      if (!r?.ok) { message.error(`文件解析失败：${r?.message ?? '未知错误'}`); return; }
      if (!Array.isArray(r.docs) || r.docs.length === 0) { message.warning('未能从文件中整理出任何知识库条目'); return; }
      setFileDrafts(r.docs);
      setFileCursor(0);
    } catch (e) {
      message.error(`文件导入失败：${(e as Error).message}`);
    } finally {
      setFileLoading(false);
    }
  };

  const confirmFileDoc = async (draft: NonNullable<typeof fileDrafts>[number]) => {
    const r = await api<{ ok: boolean; error?: string }>('/api/kb/docs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: draft.title, tags: draft.tags, source: draft.source, content: draft.content }),
    }).catch(() => ({ ok: false, error: '请求失败' }));
    if (!r.ok) { message.error(`入库失败：${r.error ?? '未知错误'}`); return false; }
    message.success(`已入库：${draft.title}`);
    await Promise.all([reloadMeta(), reloadDocs(1)]);
    return true;
  };

  // -------- 整体导出 / 导入（多机器人同步） --------
  const exportKb = async () => {
    try {
      const r = await fetch('/api/kb/export');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kb-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      message.success('知识库已导出为 JSON');
    } catch (e) {
      message.error(`导出失败：${(e as Error).message}`);
    }
  };

  const runKbImport = (file: File) => {
    if (!file) return;
    modal.confirm({
      title: '导入知识库',
      content: `确定导入「${file.name}」？同名文档会被跳过，只新增缺失的条目。`,
      okText: '导入',
      cancelText: '取消',
      onOk: async () => {
        setImporting(true);
        try {
          const fd = new FormData();
          fd.append('file', file);
          const r = await fetch('/api/kb/import', { method: 'POST', body: fd }).then((res) => res.json());
          if (!r?.ok) { message.error(`导入失败：${r?.message ?? '未知错误'}`); return; }
          const failMsg = r.failed?.length ? `，失败 ${r.failed.length} 篇` : '';
          message.success(`导入完成：新增 ${r.added} 篇，跳过重复 ${r.skipped} 篇${failMsg}，当前共 ${r.total} 篇`);
          await Promise.all([reloadMeta(), reloadDocs(1)]);
        } catch (e) {
          message.error(`导入失败：${(e as Error).message}`);
        } finally {
          setImporting(false);
        }
      },
    });
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="flex flex-col gap-4">
      {/* 标题 */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div className="min-w-0 flex-1">
          <PageHeader
            icon={<BookOutlined />}
            title="知识库"
            description="文档切片、标签与检索"
          />
        </div>
        <Space wrap>
          <Tag
            color={!enabled ? 'default' : mode === 'vector' ? 'blue' : 'gold'}
            style={{ marginInlineEnd: 0 }}
          >
            {!enabled
              ? '未启用'
              : mode === 'vector'
                ? `向量检索${embedder ? ` · ${embedder.dimension} 维` : ''}`
                : '关键词降级'}
          </Tag>
          <Button
            icon={<DownloadOutlined />}
            onClick={() => void exportKb()}
            title="导出整个知识库为 JSON，可导入到别的机器人"
          >导出</Button>
          <Upload
            accept=".json,application/json"
            showUploadList={false}
            disabled={importing}
            beforeUpload={(file) => { runKbImport(file); return false; }}
          >
            <Button
              icon={<UploadOutlined />}
              loading={importing}
              title="导入另一台机器人导出的知识库 JSON（同名跳过）"
            >{importing ? '导入中…' : '导入'}</Button>
          </Upload>
          <Button icon={<ReloadOutlined />} onClick={() => void refresh()}>刷新</Button>
        </Space>
      </div>

      {enabled && mode === 'keyword' && (
        <Alert
          type="warning"
          showIcon
          icon={<WarningOutlined />}
          message="当前未配置 Embedding 模型，已自动降级为关键词检索（支持别名，但语义召回较弱）。到「配置 → Embedding」配置后会自动升级为向量检索。"
        />
      )}

      {/* 检索 */}
      <Card>
        <Row gutter={[12, 12]} align="bottom">
          <Col xs={24} md={10}>
            <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>检索内容</Text>
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onPressEnter={() => void runSearch()}
              placeholder="例如：边狱公司是什么游戏？"
              allowClear
              prefix={<SearchOutlined />}
            />
          </Col>
          <Col xs={24} md={7}>
            <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>标签过滤（可选，只在这些标签内检索）</Text>
            <Input
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              onPressEnter={() => void runSearch()}
              placeholder="如：明日方舟"
            />
          </Col>
          <Col>
            <Space>
              <Button
                type="primary"
                icon={<SearchOutlined />}
                loading={searching}
                disabled={(!query.trim() && !tagFilter.trim()) || searching}
                onClick={() => void runSearch()}
              >{searching ? '检索中…' : '检索'}</Button>
              {hits !== null && (
                <Button icon={<ClearOutlined />} onClick={() => setHits(null)}>清除结果</Button>
              )}
            </Space>
          </Col>
        </Row>

        {allTags.length > 0 && (
          <div className="mt-3 flex items-center gap-2 flex-wrap">
            <Text type="secondary" style={{ fontSize: 12 }}>已有标签：</Text>
            {allTags.map((t) => (
              <Tag
                key={t}
                color={t === tagFilter ? 'purple' : 'geekblue'}
                style={{ cursor: 'pointer', marginInlineEnd: 0 }}
                onClick={() => {
                  setTagFilter(t);
                  void runSearch({ query: '', tags: [t] });
                }}
              >
                {t}
              </Tag>
            ))}
          </div>
        )}

        {hits !== null && (
          <div className="mt-3 max-h-72 overflow-y-auto">
            {hits.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="没有命中（相似度低于阈值，或知识库还是空的）"
              />
            ) : (
              <List
                size="small"
                split={false}
                dataSource={hits}
                renderItem={(h, i) => (
                  <List.Item
                    key={`${h.docId}-${i}`}
                    onClick={() => void openDoc(h.docId)}
                    title="点击查看文档全文"
                    style={{
                      cursor: 'pointer',
                      display: 'block',
                      border: '1px solid #E7E9F2',
                      borderRadius: 8,
                      marginBottom: 8,
                      padding: 12,
                    }}
                  >
                    <Space size={6} wrap style={{ marginBottom: 4 }}>
                      <Text strong>{h.title}</Text>
                      <Tag style={{ marginInlineEnd: 0 }}>{h.mode === 'keyword' ? '匹配度' : '相似度'} {(h.score * 100).toFixed(0)}%</Tag>
                      {h.tags.map((t) => (
                        <Tag key={t} color="geekblue" style={{ marginInlineEnd: 0 }}>{t}</Tag>
                      ))}
                      {h.source && <Text type="secondary" style={{ fontSize: 12 }}>来源：{h.source}</Text>}
                    </Space>
                    <Text className="whitespace-pre-wrap line-clamp-4">{h.text}</Text>
                  </List.Item>
                )}
              />
            )}
          </div>
        )}
      </Card>

      {/* 主体：文档列表 + 侧栏 */}
      <Row gutter={[16, 16]} align="top">
        <Col xs={24} lg={16}>
          <Card
            title={<Title level={5} style={{ margin: 0 }}>文档（{total}）</Title>}
            extra={<Text type="secondary" style={{ fontSize: 12 }}>第 {page}/{totalPages} 页</Text>}
          >
            <List
              loading={loading}
              dataSource={docs}
              locale={{
                emptyText: (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={
                      <span>
                        知识库还是空的<br />
                        <Text type="secondary" style={{ fontSize: 11 }}>从右侧「新增文档」贴入设定原文即可</Text>
                      </span>
                    }
                  />
                ),
              }}
              pagination={total > 0 ? {
                current: page,
                pageSize,
                total,
                showSizeChanger: true,
                pageSizeOptions: [10, 20, 50],
                showTotal: (t) => `共 ${t} 条`,
                onChange: (p, ps) => { void reloadDocs(p, ps); },
              } : false}
              renderItem={(d) => (
                <List.Item
                  key={d.id}
                  onClick={() => void openDoc(d.id)}
                  title="点击查看全文"
                  style={{ cursor: 'pointer' }}
                  actions={[
                    <Button
                      key="edit"
                      type="text"
                      size="small"
                      icon={<EditOutlined />}
                      title="编辑"
                      onClick={(e) => { e.stopPropagation(); void openDoc(d.id, true); }}
                    />,
                    <Button
                      key="delete"
                      type="text"
                      size="small"
                      danger
                      icon={<DeleteOutlined />}
                      title="删除"
                      onClick={(e) => { e.stopPropagation(); removeDoc(d); }}
                    />,
                  ]}
                >
                  <List.Item.Meta
                    title={
                      <Space size={6} wrap>
                        <Text strong>{d.title}</Text>
                        {d.tags.map((t) => (
                          <Tag key={t} color="geekblue" style={{ marginInlineEnd: 0 }}>{t}</Tag>
                        ))}
                        <Text type="secondary" style={{ fontSize: 11 }}>
                          {d.chunks} 段 · {d.chars} 字{d.source ? ` · 来源：${d.source}` : ''}
                        </Text>
                      </Space>
                    }
                    description={
                      <div>
                        <Text
                          type="secondary"
                          className="whitespace-pre-wrap line-clamp-2"
                          style={{ fontSize: 12, display: 'block' }}
                        >{d.preview}</Text>
                        <Text type="secondary" style={{ fontSize: 11 }}>
                          {new Date(d.updatedAt).toLocaleString()}
                        </Text>
                      </div>
                    }
                  />
                </List.Item>
              )}
            />
          </Card>
        </Col>

        <Col xs={24} lg={8}>
          <div className="flex flex-col gap-4">
            {/* 新增文档 */}
            <Card
              size="small"
              title={<Space><PlusOutlined /><Title level={5} style={{ margin: 0 }}>新增文档</Title></Space>}
              extra={
                <Space size={4}>
                  <Button
                    size="small"
                    type="text"
                    icon={<RobotOutlined />}
                    onClick={() => { setAiOpen(true); setAiDraft(null); setAiPrompt(''); }}
                    title="让 AI 根据你的描述生成一条知识库草稿"
                  >AI 帮我写</Button>
                  <Upload
                    accept=".xlsx,.xls,.docx,.doc,.md,.markdown,.txt,.csv"
                    showUploadList={false}
                    beforeUpload={(file) => { setFileOpen(true); void runFileImport(file); return false; }}
                  >
                    <Button
                      size="small"
                      type="text"
                      icon={<UploadOutlined />}
                      title="导入 Excel / Word / txt / md 文件，AI 解析后生成草稿"
                    >导入文件</Button>
                  </Upload>
                </Space>
              }
            >
              <div className="flex flex-col gap-2">
                <div>
                  <Text type="secondary" style={{ fontSize: 12 }}>标题</Text>
                  <Input
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    placeholder="例如：边狱公司"
                  />
                </div>
                <div>
                  <Text type="secondary" style={{ fontSize: 12 }}>标签（逗号分隔）</Text>
                  <Input
                    value={form.tags}
                    onChange={(e) => setForm({ ...form, tags: e.target.value })}
                    placeholder="边狱公司, 游戏"
                  />
                </div>
                <div>
                  <Text type="secondary" style={{ fontSize: 12 }}>来源（可选）</Text>
                  <Input
                    value={form.source}
                    onChange={(e) => setForm({ ...form, source: e.target.value })}
                    placeholder="官网 / 萌娘百科 / 群文件"
                  />
                </div>
                <div>
                  <Text type="secondary" style={{ fontSize: 12 }}>正文</Text>
                  <Input.TextArea
                    rows={8}
                    value={form.content}
                    onChange={(e) => setForm({ ...form, content: e.target.value })}
                    placeholder="贴设定原文，空行分段；每段建议 400~600 字"
                  />
                </div>
                <Button
                  type="primary"
                  block
                  icon={<SaveOutlined />}
                  loading={saving}
                  disabled={saving || !form.title.trim() || !form.content.trim()}
                  onClick={() => void addDoc()}
                >
                  {saving ? '切片并向量化…' : '加入知识库'}
                </Button>
              </div>
            </Card>

            {/* 别名映射 */}
            <Card
              size="small"
              title={<Space><BulbOutlined /><Title level={5} style={{ margin: 0 }}>黑话 → 标签</Title></Space>}
            >
              <div className="flex flex-col gap-2">
                <Text type="secondary" style={{ fontSize: 12, lineHeight: 1.6 }}>
                  群里说「边狱」时，自动把「边狱公司」这个标签也算进检索，避免叫法不一样就找不到。
                </Text>
                {Object.entries(aliases).length === 0 ? (
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有别名" />
                ) : (
                  <div className="flex flex-col gap-2">
                    {Object.entries(aliases).map(([from, to]) => (
                      <div
                        key={from}
                        className="flex items-center gap-2"
                        style={{ border: '1px solid #E7E9F2', borderRadius: 8, padding: '6px 10px', background: '#FAFAFC' }}
                      >
                        <Tag color="magenta" style={{ marginInlineEnd: 0 }}>{from}</Tag>
                        <Text type="secondary">→</Text>
                        <Text className="flex-1 truncate">{to}</Text>
                        <Button
                          type="text"
                          size="small"
                          danger
                          icon={<DeleteOutlined />}
                          onClick={() => void removeAlias(from)}
                        />
                      </div>
                    ))}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    value={aliasDraft.from}
                    onChange={(e) => setAliasDraft({ ...aliasDraft, from: e.target.value })}
                    placeholder="黑话"
                  />
                  <Input
                    value={aliasDraft.to}
                    onChange={(e) => setAliasDraft({ ...aliasDraft, to: e.target.value })}
                    onPressEnter={() => void addAlias()}
                    placeholder="标签"
                  />
                </div>
                <Button
                  block
                  icon={<PlusOutlined />}
                  disabled={!aliasDraft.from.trim() || !aliasDraft.to.trim()}
                  onClick={() => void addAlias()}
                >
                  添加别名
                </Button>
              </div>
            </Card>
          </div>
        </Col>
      </Row>

      {/* 文档详情 / 编辑 */}
      <Modal
        open={detailLoading || !!detail}
        onCancel={closeDetail}
        footer={null}
        width={760}
        title={editing ? '编辑文档' : '文档详情'}
        maskClosable={!detailSaving}
      >
        {detailLoading && !detail ? (
          <div className="py-16 text-center"><Spin tip="加载中…" /></div>
        ) : detail ? (
          <div className="flex flex-col gap-3">
            {editing ? (
              <div>
                <Text type="secondary" style={{ fontSize: 12 }}>标题</Text>
                <Input
                  value={editForm.title}
                  onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                  placeholder="标题"
                />
              </div>
            ) : (
              <Space size={6} wrap>
                {detail.tags.map((t) => (
                  <Tag key={t} color="geekblue" style={{ marginInlineEnd: 0 }}>{t}</Tag>
                ))}
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {detail.content.length} 字 · 更新于 {new Date(detail.updatedAt).toLocaleString()}
                </Text>
              </Space>
            )}

            <div style={{ maxHeight: '50vh', overflowY: 'auto' }}>
              {editing ? (
                <div className="flex flex-col gap-2">
                  <div>
                    <Text type="secondary" style={{ fontSize: 12 }}>标签（逗号分隔）</Text>
                    <Input
                      value={editForm.tags}
                      onChange={(e) => setEditForm({ ...editForm, tags: e.target.value })}
                      placeholder="明日方舟, 角色"
                    />
                  </div>
                  <div>
                    <Text type="secondary" style={{ fontSize: 12 }}>来源（可选）</Text>
                    <Input
                      value={editForm.source}
                      onChange={(e) => setEditForm({ ...editForm, source: e.target.value })}
                      placeholder="官网 / 萌娘百科 / 群文件"
                    />
                  </div>
                  <div>
                    <Text type="secondary" style={{ fontSize: 12 }}>正文</Text>
                    <Input.TextArea
                      rows={16}
                      value={editForm.content}
                      onChange={(e) => setEditForm({ ...editForm, content: e.target.value })}
                    />
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {detail.source && (
                    <Text type="secondary" style={{ fontSize: 12 }}>来源：{detail.source}</Text>
                  )}
                  <Text className="whitespace-pre-wrap" style={{ lineHeight: 1.8 }}>{detail.content}</Text>
                </div>
              )}
            </div>

            <div
              className="flex justify-end gap-2"
              style={{ borderTop: '1px solid #E7E9F2', paddingTop: 12 }}
            >
              {editing ? (
                <>
                  <Button
                    disabled={detailSaving}
                    onClick={() => {
                      setEditing(false);
                      setEditForm({
                        title: detail.title,
                        tags: detail.tags.join(', '),
                        source: detail.source,
                        content: detail.content,
                      });
                    }}
                  >取消</Button>
                  <Button
                    type="primary"
                    icon={<SaveOutlined />}
                    loading={detailSaving}
                    disabled={detailSaving}
                    onClick={() => void saveDetail()}
                  >{detailSaving ? '保存中…' : '保存修改'}</Button>
                </>
              ) : (
                <>
                  <Button onClick={closeDetail}>关闭</Button>
                  <Button type="primary" icon={<EditOutlined />} onClick={() => setEditing(true)}>编辑</Button>
                </>
              )}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* AI 生成草稿弹窗 */}
      <Modal
        open={aiOpen}
        onCancel={() => { if (!aiLoading) setAiOpen(false); }}
        footer={null}
        width={760}
        maskClosable={!aiLoading}
        title={<Space><RobotOutlined /> AI 帮我写知识库</Space>}
      >
        <div className="flex flex-col gap-3">
          <Text type="secondary" style={{ fontSize: 12 }}>
            用自然语言描述你想放进知识库的内容，模型会整理成结构化草稿（标题 / 标签 / 正文），你确认后才会入库。
          </Text>
          {!aiDraft ? (
            <>
              <div>
                <Text type="secondary" style={{ fontSize: 12 }}>描述</Text>
                <Input.TextArea
                  rows={8}
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="例如：整理一份明日方舟干员「W」的百科条目，包括角色定位、核心技能、著名梗、阵营、剧情上的关键事件…"
                />
              </div>
              <Button
                type="primary"
                block
                icon={<RobotOutlined />}
                loading={aiLoading}
                disabled={aiLoading || !aiPrompt.trim()}
                onClick={() => void runAiGenerate()}
              >
                {aiLoading ? '整理中…（调用模型）' : '让 AI 整理成草稿'}
              </Button>
            </>
          ) : (
            <>
              <AiDraftEditor draft={aiDraft} onChange={setAiDraft} />
              <div
                className="flex justify-end gap-2"
                style={{ borderTop: '1px solid #E7E9F2', paddingTop: 12 }}
              >
                <Button onClick={() => { setAiDraft(null); }}>重新生成</Button>
                <Button type="primary" icon={<SaveOutlined />} onClick={() => void confirmAiDoc(aiDraft)}>
                  确认入库
                </Button>
              </div>
            </>
          )}
        </div>
      </Modal>

      {/* 文件导入草稿弹窗 */}
      <Modal
        open={fileOpen}
        onCancel={() => { if (!fileLoading) setFileOpen(false); }}
        footer={null}
        width={760}
        maskClosable={!fileLoading}
        title={<Space><FileTextOutlined /> 从文件导入知识库</Space>}
      >
        <div className="flex flex-col gap-3">
          <Text type="secondary" style={{ fontSize: 12 }}>
            支持 Excel (.xlsx) / Word (.docx) / Markdown (.md) / txt / csv。模型会把内容整理成一个或多个草稿，你逐条确认入库。
          </Text>
          {fileLoading && (
            <div className="py-10 text-center"><Spin tip="解析文件 + 模型整理中…" /></div>
          )}
          {!fileLoading && fileDrafts && fileDrafts.length > 0 && (
            <>
              <Text type="secondary" style={{ fontSize: 12 }}>
                共整理出 <Text strong>{fileDrafts.length}</Text> 条草稿，当前 {fileCursor + 1} / {fileDrafts.length}
              </Text>
              <DraftEditor
                draft={fileDrafts[fileCursor]}
                onChange={(d) => {
                  const next = [...fileDrafts];
                  next[fileCursor] = d;
                  setFileDrafts(next);
                }}
              />
              <div
                className="flex items-center justify-between gap-2 flex-wrap"
                style={{ borderTop: '1px solid #E7E9F2', paddingTop: 12 }}
              >
                <Space>
                  <Button
                    size="small"
                    disabled={fileCursor <= 0}
                    onClick={() => setFileCursor(fileCursor - 1)}
                  >‹ 上一条</Button>
                  <Button
                    size="small"
                    onClick={() => {
                      // 跳过 = 直接移动光标，不入库
                      if (fileCursor < fileDrafts.length - 1) setFileCursor(fileCursor + 1);
                      else { setFileOpen(false); setFileDrafts(null); }
                    }}
                  >跳过</Button>
                  <Button
                    size="small"
                    disabled={fileCursor >= fileDrafts.length - 1}
                    onClick={() => setFileCursor(fileCursor + 1)}
                  >下一条 ›</Button>
                </Space>
                <Button
                  type="primary"
                  size="small"
                  icon={<SaveOutlined />}
                  onClick={async () => {
                    const ok = await confirmFileDoc(fileDrafts[fileCursor]);
                    if (!ok) return;
                    if (fileCursor < fileDrafts.length - 1) setFileCursor(fileCursor + 1);
                    else { setFileOpen(false); setFileDrafts(null); setFileCursor(0); }
                  }}
                >
                  确认入库
                </Button>
              </div>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}

// -------- 草稿编辑器（共用组件） --------
type DraftInput = { title: string; content: string; tags: string[]; source: string };

function DraftEditor({ draft, onChange }: { draft: DraftInput; onChange: (d: DraftInput) => void }) {
  const tagsStr = draft.tags.join(', ');
  return (
    <div className="flex flex-col gap-3">
      <div>
        <Text type="secondary" style={{ fontSize: 12 }}>标题</Text>
        <Input
          value={draft.title}
          onChange={(e) => onChange({ ...draft, title: e.target.value })}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Text type="secondary" style={{ fontSize: 12 }}>标签（逗号分隔）</Text>
          <Input
            value={tagsStr}
            onChange={(e) => onChange({ ...draft, tags: splitTags(e.target.value) })}
          />
        </div>
        <div>
          <Text type="secondary" style={{ fontSize: 12 }}>来源</Text>
          <Input
            value={draft.source}
            onChange={(e) => onChange({ ...draft, source: e.target.value })}
          />
        </div>
      </div>
      <div>
        <Text type="secondary" style={{ fontSize: 12 }}>正文（{draft.content.length} 字）</Text>
        <Input.TextArea
          rows={14}
          value={draft.content}
          onChange={(e) => onChange({ ...draft, content: e.target.value })}
        />
      </div>
    </div>
  );
}

// 为 TS 规避 "AiDraftEditor 和 DraftEditor 都需要" — 用别名
const AiDraftEditor = DraftEditor;
