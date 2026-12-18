/**
 * 群内表情包 / 图片素材库。
 *
 * 目的：把群友发过的图片收集起来，标注「画面内容」，在相似场景下直接复用，
 * 避免每次都去生成图片（省 Token、也更快）。
 *
 * 关键约束：QQ 群发图只接受公网 URL（/v2/groups/{id}/files 的 url 参数），
 * 本地文件发不出去。所以：
 *  - 默认走原始 URL（QQ 的图链有时效，用 urlTtlHours 控制复用窗口）
 *  - 若配置了 media.publicBaseUrl，则下载到本地并通过 /media 静态暴露，永不过期
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './paths.js';
import { logger } from './logger.js';
import type { MediaConfig, MediaItem } from './types.js';

const DEFAULT_FILE = () => path.join(DATA_DIR, 'media-library.json');
const MEDIA_DIR = () => path.join(DATA_DIR, 'media');
/** 图片统一上限：QQ 富媒体二进制直传要求 ≤5MB，收集/复用都按这个卡 */
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** 中文按双字切分，做相似度匹配（无需 embedding，零成本） */
function bigrams(s: string): Set<string> {
  const out = new Set<string>();
  const t = s.replace(/\s+/g, '');
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
}

function scoreOf(query: string, item: MediaItem): number {
  const q = query.trim();
  if (!q) return 0;
  const qb = bigrams(q);
  if (!qb.size) return 0;
  const db = bigrams(`${item.description} ${item.tags.join(' ')}`);
  let hit = 0;
  for (const g of qb) if (db.has(g)) hit++;
  let s = hit / qb.size;
  for (const t of item.tags) if (t && q.includes(t)) s += 0.4;
  return s;
}

export class MediaLibrary {
  private items: MediaItem[] = [];
  private filePath: string;

  constructor(filePath?: string) {
    this.filePath = path.resolve(filePath ?? DEFAULT_FILE());
    this.load();
  }

  private load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        this.items = Array.isArray(raw) ? raw : [];
        logger.info(`[media] loaded ${this.items.length} 个素材 from ${this.filePath}`);
      }
    } catch (e) {
      logger.warn('[media] 素材库读取失败，从空库开始', e);
      this.items = [];
    }
  }

  private persist() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.items, null, 2), 'utf8');
    } catch (e) {
      logger.warn('[media] 素材库写入失败', e);
    }
  }

  /** 收录一张群里的图片。同一 URL 只收一次。 */
  add(entry: {
    url: string;
    description: string;
    tags?: string[];
    groupId?: string;
    senderName?: string;
  }, cfg: MediaConfig): MediaItem | null {
    const url = entry.url?.trim();
    if (!url) return null;
    const desc = entry.description?.trim();
    if (!desc) return null; // 没有描述就无法用于相似场景匹配

    const exists = this.items.find((x) => x.url === url);
    if (exists) return exists;

    const item: MediaItem = {
      id: crypto.randomBytes(6).toString('hex'),
      url,
      description: desc.slice(0, 300),
      tags: (entry.tags ?? []).slice(0, 8),
      groupId: entry.groupId,
      senderName: entry.senderName,
      createdAt: Date.now(),
      useCount: 0,
    };
    this.items.push(item);
    // 超出容量时淘汰最久没用过的
    if (this.items.length > cfg.librarySize) {
      this.items.sort((a, b) => (b.lastUsedAt ?? b.createdAt) - (a.lastUsedAt ?? a.createdAt));
      this.items = this.items.slice(0, cfg.librarySize);
    }
    this.persist();
    // 自建/本地存储一律留一份本地备份：发送走「二进制直传」，不依赖公网地址和图链有效期
    if ((cfg.storage?.type ?? 'local') === 'local') void this.backupLocal(item);
    return item;
  }

  /** 按当前对话内容找「相似的」素材候选 */
  suggest(query: string, cfg: MediaConfig, limit = 4): MediaItem[] {
    const ttl = cfg.urlTtlHours * 3600 * 1000;
    const now = Date.now();
    const usable = this.items.filter((x) => {
      if (x.localFile) return true; // 本地有备份，走静态地址不会过期
      return now - x.createdAt <= ttl;
    });
    return usable
      .map((x) => ({ x, s: scoreOf(query, x) }))
      .filter((r) => r.s >= 0.12)
      .sort((a, b) => b.s - a.s || a.x.useCount - b.x.useCount)
      .slice(0, limit)
      .map((r) => r.x);
  }

  get(id: string): MediaItem | undefined {
    return this.items.find((x) => x.id === id);
  }

  markUsed(id: string) {
    const it = this.get(id);
    if (!it) return;
    it.useCount++;
    it.lastUsedAt = Date.now();
    this.persist();
  }

  /**
   * 读取本地备份的图片二进制（用于「二进制直传」，不依赖公网 URL）。
   * QQ 单个文件上限 5MB，超过返回 null，由调用方退回 URL 方式。
   */
  localBuffer(item: MediaItem): { data: Buffer; fileName: string } | null {
    if (!item.localFile) return null;
    const file = path.join(MEDIA_DIR(), item.localFile);
    try {
      const st = fs.statSync(file);
      if (!st.size || st.size > MAX_IMAGE_BYTES) return null;
      return { data: fs.readFileSync(file), fileName: item.localFile };
    } catch {
      return null;
    }
  }

  /**
   * 拿到可直接二进制上传的图片数据。
   * 优先用本地备份；老素材没有备份时现场拉一次并落盘（URL 还没过期就能救回来）。
   */
  async ensureLocalBuffer(item: MediaItem): Promise<{ data: Buffer; fileName: string } | null> {
    const local = this.localBuffer(item);
    if (local) return local;
    if (!item.url) return null;
    try {
      const res = await fetch(item.url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (!buf.length || buf.length > MAX_IMAGE_BYTES) throw new Error('图片超过 5MB 上限');
      const ext = (res.headers.get('content-type') ?? '').includes('gif')
        ? 'gif'
        : (item.url.match(/\.(png|jpe?g|gif|webp)/i)?.[1]?.toLowerCase() ?? 'jpg');
      fs.mkdirSync(MEDIA_DIR(), { recursive: true });
      const name = `${item.id}.${ext}`;
      fs.writeFileSync(path.join(MEDIA_DIR(), name), buf);
      item.localFile = name;
      this.persist();
      logger.info(`[media] 已为老素材 ${item.id} 补建本地备份`);
      return { data: buf, fileName: name };
    } catch (e: any) {
      logger.debug(`[media] 拉取图片失败（退回 URL 方式）：${e?.message ?? e}`);
      return null;
    }
  }

  /** 实际可用于发送的地址：优先本地静态地址，否则原始 URL */
  sendUrl(item: MediaItem, cfg: MediaConfig): string {
    if (item.localFile && cfg.publicBaseUrl) {
      return `${cfg.publicBaseUrl.replace(/\/+$/, '')}/media/${item.localFile}`;
    }
    return item.url;
  }

  list(): MediaItem[] {
    return this.items;
  }

  private async backupLocal(item: MediaItem) {
    try {
      const res = await fetch(item.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MAX_IMAGE_BYTES) throw new Error('图片超过 5MB 上限');
      const ext = (res.headers.get('content-type') ?? '').includes('gif')
        ? 'gif'
        : (item.url.match(/\.(png|jpe?g|gif|webp)/i)?.[1]?.toLowerCase() ?? 'jpg');
      const dir = MEDIA_DIR();
      fs.mkdirSync(dir, { recursive: true });
      const name = `${item.id}.${ext}`;
      fs.writeFileSync(path.join(dir, name), buf);
      item.localFile = name;
      this.persist();
    } catch (e: any) {
      logger.debug(`[media] 本地备份失败（不影响复用）：${e?.message ?? e}`);
    }
  }
}
