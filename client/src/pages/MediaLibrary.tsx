import { useEffect, useState } from 'react';
import { fetchMediaLibrary, updateMediaItem, deleteMediaItem, createMediaItem, dedupMediaLibrary, type MediaItem } from '../api';

const SOURCE_LABEL: Record<string, string> = {
  'vision-auto': '识图自动',
  'manual': '手动',
  'image-gen': '生图自动',
};

export default function MediaLibrary() {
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
  useEffect(() => { reload(); }, []);

  const filtered = keyword
    ? items.filter((x) =>
        x.description.includes(keyword) ||
        x.note?.includes(keyword) ||
        x.tags.some((t) => t.includes(keyword)),
      )
    : items;

  const srcOf = (x: MediaItem): string => `/media/${x.localFile}`;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-ink-900">表情包 / 素材库</h1>
          <p className="text-sm text-ink-700/60 mt-1">
            {items.length} 条素材 · 点击缩略图预览大图
          </p>
        </div>
        <div className="flex gap-2">
          <input
            className="input"
            placeholder="搜索 description / note / tags"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
          <button
            className="btn-ghost"
            title="像素级去重 + 清文件丢失 + 清脏数据"
            onClick={async () => {
              if (!confirm('像素级去重 + 清文件丢失 + 清脏数据，确定？')) return;
              const { ok, itemsRemoved, filesRemoved, missingRemoved, orphanRemoved } = await dedupMediaLibrary();
              if (ok) {
                alert(`完成：去重=${itemsRemoved}, 删冗余文件=${filesRemoved}, 清丢失=${missingRemoved}, 清脏数据=${orphanRemoved}`);
                reload();
              }
            }}
          >🧹 一键去重</button>
          <button className="btn-primary" onClick={() => setShowAdd(true)}>+ 手动新增</button>
        </div>
      </div>

      {loading ? (
        <div className="text-sm text-ink-700/60">加载中...</div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-sakura-300/40 p-10 text-center text-ink-700/60">
          {items.length === 0 ? '还没有素材。群里发图时 autoCollect 会自动收录，或者点右上角手动加。' : '没匹配上，换个关键词试试？'}
        </div>
      ) : (
        <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 gap-2">
          {filtered.map((x) => (
            <ThumbTile
              key={x.id}
              item={x}
              src={srcOf(x)}
              onClick={() => setPreviewing(x)}
            />
          ))}
        </div>
      )}

      {showAdd && (
        <AddDialog
          onClose={() => setShowAdd(false)}
          onAdd={async (body) => {
            const { ok } = await createMediaItem(body);
            if (ok) {
              setShowAdd(false);
              reload();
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
          onDelete={async () => {
            if (!confirm('确定删这条素材吗？本地备份也会一起删。')) return;
            const { ok } = await deleteMediaItem(previewing.id);
            if (ok) { setPreviewing(null); reload(); }
          }}
        />
      )}
      {editing && (
        <EditDialog
          item={editing}
          onClose={() => setEditing(null)}
          onSave={async (patch) => {
            const { ok } = await updateMediaItem(editing.id, patch);
            if (ok) {
              setEditing(null);
              reload();
            }
          }}
        />
      )}
    </div>
  );
}

/** 缩略图小方块：方形裁切 + 悬停高亮，点击打开预览 */
function ThumbTile({ item, src, onClick }: { item: MediaItem; src: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="group relative aspect-square rounded-lg overflow-hidden border border-sakura-300/30 bg-white hover:border-sakura-400 hover:shadow-md transition-all focus:outline-none focus:ring-2 focus:ring-sakura-400/60"
      title={item.description.slice(0, 80)}
    >
      <img
        src={src}
        alt=""
        loading="lazy"
        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
        onError={(e) => {
          const img = e.currentTarget;
          img.style.display = 'none';
          const placeholder = document.createElement('div');
          placeholder.className = 'w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-ink-100/80 to-ink-50';
          placeholder.innerHTML = `<div class="text-lg">🖼️</div><div class="text-[9px] text-ink-700/50">丢失</div>`;
          img.parentElement?.appendChild(placeholder);
        }}
      />
      {item.source && (
        <span className="absolute top-0.5 left-0.5 text-[9px] px-1 py-0.5 rounded bg-sky2-600/80 text-white backdrop-blur-sm">
          {SOURCE_LABEL[item.source] ?? item.source}
        </span>
      )}
      <span className={`absolute top-0.5 right-0.5 text-[9px] px-1 py-0.5 rounded backdrop-blur-sm text-white ${item.kind === 'sticker' ? 'bg-pink-500/80' : 'bg-slate-600/80'}`}>
        {item.kind === 'sticker' ? '表情' : '图片'}
      </span>
      <span className="absolute bottom-0.5 right-0.5 text-[9px] px-1 py-0.5 rounded bg-emerald-600/80 text-white backdrop-blur-sm">💾</span>
    </button>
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
    <div className="fixed inset-0 z-50 bg-ink-900/70 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex-1 min-h-0 bg-ink-900/90 flex items-center justify-center overflow-auto">
          <img src={src} alt="" className="max-w-full max-h-[60vh] object-contain" />
        </div>
        <div className="p-4 space-y-3 border-t border-ink-200">
          <div className="flex items-center gap-2 text-xs text-ink-700/60 flex-wrap">
            <span className="px-1.5 py-0.5 rounded-md bg-sky2-100 text-sky2-700">{SOURCE_LABEL[item.source ?? ''] ?? '—'}</span>
            <span className={`px-1.5 py-0.5 rounded-md ${item.kind === 'sticker' ? 'bg-pink-100 text-pink-700' : 'bg-slate-100 text-slate-600'}`}>{item.kind === 'sticker' ? '🧷 表情包' : '🖼️ 图片'}</span>
            <span>{date}</span>
            {item.useCount > 0 && <span>· 用了 {item.useCount} 次</span>}
            <span className="px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-700">💾 本地</span>
            {item.imageHash && <span className="px-1.5 py-0.5 rounded-md bg-violet-100 text-violet-700 font-mono">hash {item.imageHash}</span>}
          </div>
          <div className="text-sm text-ink-900 leading-snug">{item.description}</div>
          {item.note && (
            <div className="text-xs text-ink-700/70 bg-cream-100/60 rounded-lg px-2 py-1">💬 {item.note}</div>
          )}
          <div className="text-xs text-ink-800/55">🏷 {tags}</div>
          <div className="flex justify-end gap-2 pt-1">
            <button className="btn-ghost" onClick={onClose}>关</button>
            <button className="btn-ghost" onClick={onEdit}>改</button>
            <button className="btn-ghost text-rose-500 hover:text-rose-600" onClick={onDelete}>删</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function AddDialog({ onClose, onAdd }: {
  onClose: () => void;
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
    <Dialog title="手动新增素材" onClose={onClose}>
      <Field label="图片文件（或 URL）" hint="选本地文件直接上传，或贴 URL">
        <div className="flex gap-2">
          <input type="file" accept="image/*" className="input" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://...（可选）" />
        </div>
      </Field>
      <Field label="Description *" hint="bi-gram 相似度匹配用，建议一句话">
        <textarea className="input" rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} />
      </Field>
      <Field label="Note（可选）">
        <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="比如：群友发可爱表情包时用" />
      </Field>
      <Field label="Tags（可选，空格或逗号分隔）">
        <input className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="可爱 表情包 脸红" />
      </Field>
      <div className="flex justify-end gap-2 pt-2">
        <button className="btn-ghost" onClick={onClose}>取消</button>
        <button className="btn-primary" disabled={!desc.trim() || (!url.trim() && !file)} onClick={submit}>入库</button>
      </div>
    </Dialog>
  );
}

function EditDialog({ item, onClose, onSave }: {
  item: MediaItem;
  onClose: () => void;
  onSave: (patch: Partial<Pick<MediaItem, 'description' | 'note' | 'tags'>>) => void;
}) {
  const [desc, setDesc] = useState(item.description);
  const [note, setNote] = useState(item.note ?? '');
  const [tags, setTags] = useState(item.tags.join(' '));
  return (
    <Dialog title="编辑素材" onClose={onClose}>
      <div className="aspect-video bg-ink-900/5 rounded-xl overflow-hidden flex items-center justify-center mb-3">
        <img src={`/media/${item.localFile}`} className="max-w-full max-h-full object-contain" />
      </div>
      <Field label="Description（bi-gram 匹配用）">
        <textarea className="input" rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} />
      </Field>
      <Field label="Note（场合 / 情绪备注）">
        <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Field label="Tags（空格或逗号分隔）">
        <input className="input" value={tags} onChange={(e) => setTags(e.target.value)} />
      </Field>
      <div className="flex justify-end gap-2 pt-2">
        <button className="btn-ghost" onClick={onClose}>取消</button>
        <button className="btn-primary" onClick={() => onSave({
          description: desc.trim(),
          note: note.trim() || undefined,
          tags: tags.split(/[\s,，]+/).filter(Boolean),
        })}>保存</button>
      </div>
    </Dialog>
  );
}

function Dialog({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 bg-ink-900/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-5" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-semibold text-ink-900 mb-4">{title}</h2>
        <div className="space-y-3">{children}</div>
      </div>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs font-medium text-ink-800 mb-1">{label}</div>
      {children}
      {hint && <div className="text-xs text-ink-800/45 mt-1">{hint}</div>}
    </div>
  );
}
