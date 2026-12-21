import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  App, Button, Card, Col, Empty, Image, Input, Modal, Row, Segmented, Select, Space, Spin, Tag,
  Typography, Upload,
} from 'antd';
import {
  DeleteOutlined, EditOutlined, PictureOutlined, PlusOutlined, ReloadOutlined, RobotOutlined,
  SearchOutlined, SyncOutlined, UploadOutlined,
} from '@ant-design/icons';
import {
  fetchMediaLibrary, updateMediaItem, deleteMediaItem, createMediaItem, dedupMediaLibrary,
  retagMediaLibrary, reclassifyMediaLibrary, purgeUntaggedMedia,
  type MediaItem, type StickerTagGroup,
} from '../api';
import PageHeader from '../components/PageHeader';

const { Text } = Typography;

const SOURCE_LABEL: Record<string, string> = {
  'vision-auto': '识图自动',
  'manual': '手动',
  'image-gen': '生图自动',
};

type Category = 'all' | 'daily' | 'emotion' | 'untagged' | 'image';
type TagCategory = 'daily' | 'emotion';

/** 标签按所属分类着色：日常=蓝，情绪=品红，未知=灰 */
function tagColorOf(tag: string, tagCategory: Record<string, TagCategory>): string {
  const cat = tagCategory[tag];
  if (cat === 'daily') return 'blue';
  if (cat === 'emotion') return 'magenta';
  return 'default';
}

/** 按分类分组的标签下拉选项 */
function buildTagOptions(tagGroups: StickerTagGroup[], withDesc: boolean) {
  return tagGroups.map((g) => ({
    label: g.label,
    options: g.tags.map((t) => ({
      value: t.tag,
      label: withDesc ? `${t.tag}（${t.desc}）` : t.tag,
      title: t.desc,
    })),
  }));
}

export default function MediaLibrary() {
  const { message, modal } = App.useApp();

  const [items, setItems] = useState<MediaItem[]>([]);
  const [tagGroups, setTagGroups] = useState<StickerTagGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [retagging, setRetagging] = useState(false);
  const [reclassifying, setReclassifying] = useState(false);
  const [category, setCategory] = useState<Category>('all');
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [keyword, setKeyword] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState<MediaItem | null>(null);
  const [previewing, setPreviewing] = useState<MediaItem | null>(null);

  const reload = async () => {
    setLoading(true);
    try {
      const { ok, data, tagGroups: groups } = await fetchMediaLibrary();
      if (ok) {
        setItems(data);
        setTagGroups(groups ?? []);
      }
    } catch (e) {
      message.error(e instanceof Error ? e.message : '加载素材失败');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void reload(); }, []);

  const tagCategory = useMemo(() => {
    const map: Record<string, TagCategory> = {};
    for (const g of tagGroups) {
      for (const t of g.tags) map[t.tag] = g.key;
    }
    return map;
  }, [tagGroups]);

  const dailyLabel = tagGroups.find((g) => g.key === 'daily')?.label ?? '日常使用';
  const emotionLabel = tagGroups.find((g) => g.key === 'emotion')?.label ?? '情绪表达';

  const categoryOptions = useMemo<Array<{ label: string; value: Category }>>(() => [
    { label: '全部', value: 'all' },
    { label: dailyLabel, value: 'daily' },
    { label: emotionLabel, value: 'emotion' },
    { label: '未标注', value: 'untagged' },
    { label: '图片', value: 'image' },
  ], [dailyLabel, emotionLabel]);

  const tagOptions = useMemo(() => buildTagOptions(tagGroups, true), [tagGroups]);
  const tagSelectOptions = useMemo(() => buildTagOptions(tagGroups, false), [tagGroups]);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return items.filter((x) => {
      if (category === 'daily' || category === 'emotion') {
        if (!x.tags.some((t) => tagCategory[t] === category)) return false;
      } else if (category === 'untagged') {
        if (x.tags.length > 0) return false;
      } else if (category === 'image') {
        if (x.kind !== 'image') return false;
      }
      if (tagFilter && !x.tags.includes(tagFilter)) return false;
      if (kw) {
        const hit = x.tags.some((t) => t.toLowerCase().includes(kw))
          || x.description.toLowerCase().includes(kw)
          || (x.note ?? '').toLowerCase().includes(kw);
        if (!hit) return false;
      }
      return true;
    });
  }, [items, category, tagFilter, keyword, tagCategory]);

  const taggedCount = useMemo(() => items.filter((x) => x.tags.length > 0).length, [items]);
  const untaggedCount = items.length - taggedCount;
  const stickerCount = useMemo(() => items.filter((x) => x.kind === 'sticker').length, [items]);
  const imageCount = useMemo(() => items.filter((x) => x.kind === 'image').length, [items]);

  const srcOf = (x: MediaItem): string => `/media/${x.localFile}`;

  const handleRetag = async () => {
    setRetagging(true);
    try {
      const { ok, updated, failed, total } = await retagMediaLibrary(false);
      if (!ok) {
        message.error('智能标注失败');
        return;
      }
      if (total === 0) {
        message.info('没有需要标注的素材');
      } else {
        message.success(`已标注 ${updated} 张${failed ? `，失败 ${failed}` : ''}`);
      }
      await reload();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '智能标注失败');
    } finally {
      setRetagging(false);
    }
  };

  const handleReclassify = () => {
    modal.confirm({
      title: '重新识别',
      content: '会逐张重新调用视觉模型识别现有表情包，把普通图片改判为图片（可能需要几分钟）。确定？',
      okText: '开始',
      cancelText: '取消',
      onOk: async () => {
        setReclassifying(true);
        try {
          const { ok, total, changed, updated, failed } = await reclassifyMediaLibrary();
          if (!ok) {
            message.error('重新识别失败');
            return;
          }
          message.success(`识别完成：共 ${total} 张，改判为图片 ${changed} 张，仍为表情包 ${updated} 张${failed ? `，失败 ${failed}` : ''}`);
          await reload();
        } catch (e) {
          message.error(e instanceof Error ? e.message : '重新识别失败');
        } finally {
          setReclassifying(false);
        }
      },
    });
  };

  const handlePurgeUntagged = () => {
    if (untaggedCount === 0) {
      message.info('没有未标注的素材');
      return;
    }
    modal.confirm({
      title: '清理未标注',
      content: `将删除 ${untaggedCount} 张未标注素材（没有标签，无法按标签选图）及其本地文件，不可恢复。确定？`,
      okText: '删除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const { ok, removed } = await purgeUntaggedMedia();
          if (ok) {
            message.success(`已删除 ${removed} 张未标注素材`);
            await reload();
          } else {
            message.error('清理失败');
          }
        } catch (e) {
          message.error(e instanceof Error ? e.message : '清理失败');
        }
      },
    });
  };

  const handleDedup = () => {
    modal.confirm({
      title: '一键去重',
      content: '像素级去重 + 清文件丢失 + 清脏数据，确定？',
      okText: '确定',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        const { ok, itemsRemoved, filesRemoved, missingRemoved, orphanRemoved, repaired, orphanFilesRemoved } = await dedupMediaLibrary();
        if (ok) {
          message.success(`完成：去重=${itemsRemoved}, 删冗余文件=${filesRemoved}, 修复=${repaired ?? 0}, 清丢失=${missingRemoved}, 清脏数据=${orphanRemoved}, 清孤儿文件=${orphanFilesRemoved ?? 0}`);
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
            description="按标签分类，发送时按标签选图"
          />
          <Text type="secondary" style={{ fontSize: 12 }}>
            共 {items.length} 张 · 表情包 {stickerCount} · 图片 {imageCount} · 已标注 {taggedCount} · 未标注 {untaggedCount}
          </Text>
        </div>
        <Space wrap>
          <Button
            icon={<RobotOutlined />}
            loading={retagging}
            title="用 AI 给未标注素材自动打标签并重写简短描述"
            onClick={() => void handleRetag()}
          >
            智能标注
          </Button>
          <Button
            icon={<SyncOutlined />}
            loading={reclassifying}
            title="重新识图，把误判为表情包的普通图片改判为图片"
            onClick={handleReclassify}
          >
            重新识别
          </Button>
          <Button
            icon={<ReloadOutlined />}
            title="像素级去重 + 修复丢失 + 清脏数据 + 清孤儿文件"
            onClick={handleDedup}
          >一键去重</Button>
          <Button
            danger
            icon={<DeleteOutlined />}
            title="删除所有未标注（无标签）的素材及其本地文件"
            onClick={handlePurgeUntagged}
          >清理未标注</Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setShowAdd(true)}>
            手动新增
          </Button>
        </Space>
      </div>

      <Space wrap>
        <Segmented
          value={category}
          options={categoryOptions}
          onChange={(v) => setCategory(v as Category)}
        />
        <Select
          allowClear
          placeholder="按标签筛选"
          value={tagFilter ?? undefined}
          options={tagOptions}
          onChange={(v) => setTagFilter((v as string | undefined) ?? null)}
          style={{ width: 200 }}
        />
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder="搜索标签 / 描述 / 备注"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          style={{ width: 200 }}
        />
      </Space>

      <Spin spinning={loading}>
        {!loading && filtered.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              items.length === 0
                ? '还没有素材，点「手动新增」添加，或群内发图自动收录。'
                : '没有符合条件的素材，换个筛选或关键词试试。'
            }
          />
        ) : (
          <Row gutter={[12, 12]}>
            {filtered.map((x) => (
              <Col key={x.id} xs={6} sm={4} md={4} lg={3} xl={3}>
                <ThumbTile
                  item={x}
                  src={srcOf(x)}
                  tagCategory={tagCategory}
                  onClick={() => setPreviewing(x)}
                />
              </Col>
            ))}
          </Row>
        )}
      </Spin>

      {showAdd && (
        <AddDialog
          tagGroups={tagGroups}
          tagOptions={tagSelectOptions}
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
          tagCategory={tagCategory}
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
          tagOptions={tagSelectOptions}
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
function ThumbTile({ item, src, tagCategory, onClick }: {
  item: MediaItem;
  src: string;
  tagCategory: Record<string, TagCategory>;
  onClick: () => void;
}) {
  const [broken, setBroken] = useState(false);
  const firstTag = item.tags[0];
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
        title={item.description}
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
        <Tag
          color={item.kind === 'sticker' ? 'magenta' : 'default'}
          style={{ position: 'absolute', top: 4, right: 4, marginInlineEnd: 0, fontSize: 10, lineHeight: '16px', paddingInline: 4 }}
        >
          {item.kind === 'sticker' ? '表情' : '图片'}
        </Tag>
        <Tag
          color={firstTag ? tagColorOf(firstTag, tagCategory) : 'default'}
          style={{
            position: 'absolute',
            bottom: 4,
            left: 4,
            marginInlineEnd: 0,
            fontSize: 10,
            lineHeight: '16px',
            paddingInline: 4,
            maxWidth: 'calc(100% - 8px)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {firstTag ?? '未标注'}
        </Tag>
      </div>
    </Card>
  );
}

/** 点击缩略图后的大图预览弹窗 */
function PreviewDialog({ item, src, tagCategory, onClose, onEdit, onDelete }: {
  item: MediaItem; src: string;
  tagCategory: Record<string, TagCategory>;
  onClose: () => void; onEdit: () => void; onDelete: () => void;
}) {
  const date = new Date(item.createdAt).toLocaleString();
  const sourceLabel = SOURCE_LABEL[item.source ?? ''] ?? item.source;
  const kindLabel = item.kind === 'sticker' ? '表情包' : '图片';
  const metaParts = [
    sourceLabel,
    kindLabel,
    date,
    item.useCount > 0 ? `用了 ${item.useCount} 次` : null,
  ].filter(Boolean);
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
          {item.tags.length > 0 ? (
            item.tags.map((t) => (
              <Tag key={t} color={tagColorOf(t, tagCategory)} style={{ marginInlineEnd: 0 }}>
                {t}
              </Tag>
            ))
          ) : (
            <Tag style={{ marginInlineEnd: 0 }}>未标注</Tag>
          )}
        </Space>
        {item.description && (
          <Text style={{ fontSize: 14 }}>{item.description}</Text>
        )}
        {item.note && (
          <div style={{ background: '#FAFAFC', borderRadius: 8, padding: '6px 10px' }}>
            <Text type="secondary" style={{ fontSize: 12 }}>备注：{item.note}</Text>
          </div>
        )}
        <Text type="secondary" style={{ fontSize: 12 }}>
          {metaParts.join(' · ')}
        </Text>
      </div>
    </Modal>
  );
}

function AddDialog({ tagGroups, tagOptions, onCancel, onAdd }: {
  tagGroups: StickerTagGroup[];
  tagOptions: ReturnType<typeof buildTagOptions>;
  onCancel: () => void;
  onAdd: (body: { url?: string; base64?: string; description: string; note?: string; tags?: string[] }) => void;
}) {
  const [url, setUrl] = useState('');
  const [desc, setDesc] = useState('');
  const [note, setNote] = useState('');
  const [tags, setTags] = useState<string[]>([]);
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
    onAdd({
      url: url.trim() || undefined,
      base64,
      description: desc.trim(),
      note: note.trim() || undefined,
      tags,
    });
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
        <Field label="图片文件（或 URL）" hint="选本地文件上传，或贴图片 URL">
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
        <Field label="简短描述 *">
          <Input.TextArea
            rows={2}
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder="一句话：画面主体 + 表情/情绪，≤30 字"
          />
        </Field>
        <Field label="标签">
          <Select
            mode="multiple"
            allowClear
            value={tags}
            onChange={(v) => setTags(v as string[])}
            options={tagOptions}
            placeholder={tagGroups.length > 0 ? '选择 1-3 个标签' : '暂无标签分类'}
            style={{ width: '100%' }}
            maxTagCount="responsive"
          />
        </Field>
        <Field label="备注（可选）">
          <Input.TextArea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="比如：群友发可爱表情包时用"
          />
        </Field>
      </div>
    </Modal>
  );
}

function EditDialog({ item, tagOptions, onCancel, onSave }: {
  item: MediaItem;
  tagOptions: ReturnType<typeof buildTagOptions>;
  onCancel: () => void;
  onSave: (patch: Partial<Pick<MediaItem, 'description' | 'note' | 'tags' | 'kind'>>) => void;
}) {
  const [desc, setDesc] = useState(item.description);
  const [note, setNote] = useState(item.note ?? '');
  const [tags, setTags] = useState<string[]>(item.tags);
  const [kind, setKind] = useState<'sticker' | 'image'>(item.kind);
  return (
    <Modal
      open
      title="编辑素材"
      onCancel={onCancel}
      onOk={() => onSave({
        description: desc.trim() || item.description,
        note: note.trim() || undefined,
        tags,
        kind,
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
        <Field label="类型">
          <Segmented
            value={kind}
            options={[{ label: '表情包', value: 'sticker' }, { label: '图片', value: 'image' }]}
            onChange={(v) => setKind(v as 'sticker' | 'image')}
          />
        </Field>
        <Field label="简短描述">
          <Input.TextArea
            rows={2}
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder="一句话：画面主体 + 表情/情绪，≤30 字"
          />
        </Field>
        <Field label="标签">
          <Select
            mode="multiple"
            allowClear
            value={tags}
            onChange={(v) => setTags(v as string[])}
            options={tagOptions}
            placeholder="选择 1-3 个标签"
            style={{ width: '100%' }}
            maxTagCount="responsive"
          />
        </Field>
        <Field label="备注（可选）">
          <Input.TextArea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="使用场合补充说明"
          />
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
