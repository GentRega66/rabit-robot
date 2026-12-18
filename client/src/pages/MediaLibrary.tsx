import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import {
  App, Button, Card, Col, Empty, Image, Input, Modal, Row, Space, Spin, Tag, Typography, Upload,
} from 'antd';
import {
  DeleteOutlined, EditOutlined, PictureOutlined, PlusOutlined, ReloadOutlined, SearchOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { fetchMediaLibrary, updateMediaItem, deleteMediaItem, createMediaItem, dedupMediaLibrary, type MediaItem } from '../api';
import PageHeader from '../components/PageHeader';

const { Text } = Typography;

const SOURCE_LABEL: Record<string, string> = {
  'vision-auto': '识图自动',
  'manual': '手动',
  'image-gen': '生图自动',
};

export default function MediaLibrary() {
  const { message, modal } = App.useApp();

  const [items, setItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [keyword, setKeyword] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState<MediaItem | null>(null);
  const [previewing, setPreviewing] = useState<MediaItem | null>(null);

  const reload = async () => {
    setLoading(true);
    const { ok, data } = await fetchMediaLibrary();
    if (ok) setItems(data);
    setLoading(false);
  };
  useEffect(() => { void reload(); }, []);

  const filtered = keyword
    ? items.filter((x) =>
        x.description.includes(keyword) ||
        x.note?.includes(keyword) ||
        x.tags.some((t) => t.includes(keyword)),
      )
    : items;

  const srcOf = (x: MediaItem): string => `/media/${x.localFile}`;

  const handleDedup = () => {
    modal.confirm({
      title: '一键去重',
      content: '像素级去重 + 清文件丢失 + 清脏数据，确定？',
      okText: '确定',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        const { ok, itemsRemoved, filesRemoved, missingRemoved, orphanRemoved } = await dedupMediaLibrary();
        if (ok) {
          message.success(`完成：去重=${itemsRemoved}, 删冗余文件=${filesRemoved}, 清丢失=${missingRemoved}, 清脏数据=${orphanRemoved}`);
          void reload();
        } else {
          message.error('去重失败');
        }
      },
    });
  };

  const handleDelete = (item: MediaItem) => {
    modal.confirm({
      title: '删除素材',
      content: '确定删这条素材吗？本地备份也会一起删。',
      okText: '删除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        const { ok } = await deleteMediaItem(item.id);
        if (ok) {
          setPreviewing(null);
          message.success('已删除素材');
          void reload();
        } else {
          message.error('删除失败');
        }
      },
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div className="min-w-0 flex-1">
          <PageHeader
            icon={<PictureOutlined />}
            title="表情包库"
            description="本地图片素材与去重管理"
          />
          <Text type="secondary" style={{ fontSize: 12 }}>
            {items.length} 条素材 · 点击缩略图预览大图
          </Text>
        </div>
        <Space wrap>
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="搜索 description / note / tags"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            style={{ width: 240 }}
          />
          <Button
            icon={<ReloadOutlined />}
            title="像素级去重 + 清文件丢失 + 清脏数据"
            onClick={handleDedup}
          >一键去重</Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setShowAdd(true)}>
            手动新增
          </Button>
        </Space>
      </div>

      <Spin spinning={loading}>
        {!loading && filtered.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              items.length === 0
                ? '还没有素材。群里发图时 autoCollect 会自动收录，或者点右上角手动加。'
                : '没匹配上，换个关键词试试？'
            }
          />
        ) : (
          <Row gutter={[12, 12]}>
            {filtered.map((x) => (
              <Col key={x.id} xs={6} sm={4} md={4} lg={3} xl={3}>
                <ThumbTile
                  item={x}
                  src={srcOf(x)}
                  onClick={() => setPreviewing(x)}
                />
              </Col>
            ))}
          </Row>
        )}
      </Spin>

      {showAdd && (
        <AddDialog
          onCancel={() => setShowAdd(false)}
          onAdd={async (body) => {
            const { ok } = await createMediaItem(body);
            if (ok) {
              message.success('已新增素材');
              setShowAdd(false);
              void reload();
            } else {
              message.error('新增失败');
            }
          }}
        />
      )}
      {previewing && (
        <PreviewDialog
          item={previewing}
          src={srcOf(previewing)}
          onClose={() => setPreviewing(null)}
          onEdit={() => {
            setEditing(previewing);
            setPreviewing(null);
          }}
          onDelete={() => handleDelete(previewing)}
        />
      )}
      {editing && (
        <EditDialog
          item={editing}
          onCancel={() => setEditing(null)}
          onSave={async (patch) => {
            const { ok } = await updateMediaItem(editing.id, patch);
            if (ok) {
              message.success('已保存修改');
              setEditing(null);
              void reload();
            } else {
              message.error('保存失败');
            }
          }}
        />
      )}
    </div>
  );
}

/** 缩略图小方块：方形裁切 + 悬停高亮，点击打开预览 */
function ThumbTile({ item, src, onClick }: { item: MediaItem; src: string; onClick: () => void }) {
  const [broken, setBroken] = useState(false);
  return (
    <Card
      hoverable
      size="small"
      onClick={onClick}
      styles={{ body: { padding: 0 } }}
      style={{ overflow: 'hidden' }}
    >
      <div
        className="relative"
        title={item.description.slice(0, 80)}
        style={{ width: '100%', aspectRatio: '1 / 1', overflow: 'hidden', background: '#F6F7FB' }}
      >
        {broken ? (
          <div className="flex flex-col items-center justify-center h-full">
            <PictureOutlined style={{ fontSize: 20, color: '#bfbfbf' }} />
            <Text type="secondary" style={{ fontSize: 10 }}>丢失</Text>
          </div>
        ) : (
          <Image
            src={src}
            alt={item.description}
            preview={false}
            onError={() => setBroken(true)}
            wrapperStyle={{ width: '100%', height: '100%', display: 'block' }}
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        )}
        {item.source && (
          <Tag
            color="blue"
            style={{ position: 'absolute', top: 4, left: 4, marginInlineEnd: 0, fontSize: 10, lineHeight: '16px', paddingInline: 4 }}
          >
            {SOURCE_LABEL[item.source] ?? item.source}
          </Tag>
        )}
        <Tag
          color={item.kind === 'sticker' ? 'magenta' : 'default'}
          style={{ position: 'absolute', top: 4, right: 4, marginInlineEnd: 0, fontSize: 10, lineHeight: '16px', paddingInline: 4 }}
        >
          {item.kind === 'sticker' ? '表情' : '图片'}
        </Tag>
      </div>
    </Card>
  );
}

/** 点击缩略图后的大图预览弹窗 */
function PreviewDialog({ item, src, onClose, onEdit, onDelete }: {
  item: MediaItem; src: string;
  onClose: () => void; onEdit: () => void; onDelete: () => void;
}) {
  const tags = item.tags.join(' · ') || '—';
  const date = new Date(item.createdAt).toLocaleString();
  return (
    <Modal
      open
      onCancel={onClose}
      width={760}
      title="素材预览"
      footer={[
        <Button key="close" onClick={onClose}>关闭</Button>,
        <Button key="edit" icon={<EditOutlined />} onClick={onEdit}>编辑</Button>,
        <Button key="delete" type="primary" danger icon={<DeleteOutlined />} onClick={onDelete}>删除</Button>,
      ]}
    >
      <div className="flex flex-col gap-3">
        <div
          className="flex items-center justify-center"
          style={{ background: '#F6F7FB', borderRadius: 8, padding: 12, minHeight: 200 }}
        >
          <Image
            src={src}
            alt=""
            preview={false}
            style={{ maxWidth: '100%', maxHeight: '60vh', objectFit: 'contain' }}
          />
        </div>
        <Space size={6} wrap>
          <Tag color="blue" style={{ marginInlineEnd: 0 }}>{SOURCE_LABEL[item.source ?? ''] ?? '—'}</Tag>
          <Tag color={item.kind === 'sticker' ? 'magenta' : 'default'} style={{ marginInlineEnd: 0 }}>
            {item.kind === 'sticker' ? '表情包' : '图片'}
          </Tag>
          <Text type="secondary" style={{ fontSize: 12 }}>{date}</Text>
          {item.useCount > 0 && <Text type="secondary" style={{ fontSize: 12 }}>· 用了 {item.useCount} 次</Text>}
          <Tag color="green" style={{ marginInlineEnd: 0 }}>本地</Tag>
          {item.imageHash && (
            <Tag color="purple" style={{ marginInlineEnd: 0, fontFamily: 'monospace' }}>hash {item.imageHash}</Tag>
          )}
        </Space>
        <Text>{item.description}</Text>
        {item.note && (
          <div style={{ background: '#FAFAFC', borderRadius: 8, padding: '6px 10px' }}>
            <Text type="secondary" style={{ fontSize: 12 }}>备注：{item.note}</Text>
          </div>
        )}
        <Text type="secondary" style={{ fontSize: 12 }}>标签：{tags}</Text>
      </div>
    </Modal>
  );
}

function AddDialog({ onCancel, onAdd }: {
  onCancel: () => void;
  onAdd: (body: { url?: string; base64?: string; description: string; note?: string; tags?: string[] }) => void;
}) {
  const [url, setUrl] = useState('');
  const [desc, setDesc] = useState('');
  const [note, setNote] = useState('');
  const [tags, setTags] = useState('');
  const [file, setFile] = useState<File | null>(null);

  const submit = async () => {
    if (!desc.trim()) return;
    let base64: string | undefined;
    if (file) {
      base64 = await new Promise<string>((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.readAsDataURL(file);
      });
    }
    onAdd({ url: url.trim() || undefined, base64, description: desc.trim(), note: note.trim() || undefined, tags: tags.split(/[\s,，]+/).filter(Boolean) });
  };

  return (
    <Modal
      open
      title="手动新增素材"
      onCancel={onCancel}
      onOk={() => void submit()}
      okText="入库"
      cancelText="取消"
      okButtonProps={{ disabled: !desc.trim() || (!url.trim() && !file) }}
    >
      <div className="flex flex-col gap-3">
        <Field label="图片文件（或 URL）" hint="选本地文件直接上传，或贴 URL">
          <div className="flex items-center gap-2">
            <Upload
              accept="image/*"
              showUploadList={false}
              beforeUpload={(f) => { setFile(f); return false; }}
            >
              <Button icon={<UploadOutlined />}>{file ? '已选择' : '选择文件'}</Button>
            </Upload>
            <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://...（可选）" />
          </div>
          {file && <Text type="secondary" style={{ fontSize: 12 }}>{file.name}</Text>}
        </Field>
        <Field label="Description *" hint="bi-gram 相似度匹配用，建议一句话">
          <Input.TextArea rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} />
        </Field>
        <Field label="Note（可选）">
          <Input.TextArea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="比如：群友发可爱表情包时用" />
        </Field>
        <Field label="Tags（可选，空格或逗号分隔）">
          <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="可爱 表情包 脸红" />
        </Field>
      </div>
    </Modal>
  );
}

function EditDialog({ item, onCancel, onSave }: {
  item: MediaItem;
  onCancel: () => void;
  onSave: (patch: Partial<Pick<MediaItem, 'description' | 'note' | 'tags'>>) => void;
}) {
  const [desc, setDesc] = useState(item.description);
  const [note, setNote] = useState(item.note ?? '');
  const [tags, setTags] = useState(item.tags.join(' '));
  return (
    <Modal
      open
      title="编辑素材"
      onCancel={onCancel}
      onOk={() => onSave({
        description: desc.trim(),
        note: note.trim() || undefined,
        tags: tags.split(/[\s,，]+/).filter(Boolean),
      })}
      okText="保存"
      cancelText="取消"
    >
      <div className="flex flex-col gap-3">
        <div
          className="flex items-center justify-center"
          style={{ background: '#F6F7FB', borderRadius: 8, height: 180, overflow: 'hidden' }}
        >
          <Image
            src={`/media/${item.localFile}`}
            preview={false}
            style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
          />
        </div>
        <Field label="Description（bi-gram 匹配用）">
          <Input.TextArea rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} />
        </Field>
        <Field label="Note（场合 / 情绪备注）">
          <Input.TextArea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <Field label="Tags（空格或逗号分隔）">
          <Input value={tags} onChange={(e) => setTags(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <Text style={{ fontSize: 12 }}>{label}</Text>
      <div className="mt-1">{children}</div>
      {hint && (
        <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 4 }}>{hint}</Text>
      )}
    </div>
  );
}
