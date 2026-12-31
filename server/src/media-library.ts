/**
 * 本地表情包库。
 *
 * 核心原则：**纯本地，不碰公网 URL，不依赖 CDN**。
 * - 入库时直接存本地备份（media/<id>.jpg），算 dHash 去重
 * - 发送时走「二进制直传」给 QQ API
 * - 没有 URL、没有过期、没有 fallback
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './paths.js';
import { logger } from './logger.js';
import type { MediaConfig, MediaItem } from './types.js';
import { dHashBuffer, isSimilar, hamming } from './image-hash.js';

const DEFAULT_FILE = () => path.join(DATA_DIR, 'media-library.json');
/** 根据 library.json 位置自动推导 media 备份目录（主 bot /app/data/media，子 bot /app/server/bots/<id>/data/media） */
const MEDIA_DIR_OF = (jsonPath: string) => path.join(path.dirname(jsonPath), 'media');
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** 中文按双字切分，做相似度匹配（零成本） */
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
  /** 本次 mutate 期间被显式删掉的 id —— persist 合并时也从磁盘上排掉 */
  private deletedIds: Set<string> = new Set();
  /** withLock 可重入深度（同进程嵌套调用用） */
  private lockDepth = 0;

  constructor(filePath?: string) {
    this.filePath = path.resolve(filePath ?? DEFAULT_FILE());
    this.load();
  }

  private load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        this.items = Array.isArray(raw) ? raw : [];
        // 向后兼容：为历史数据补齐 kind 字段（默认为 sticker，因为大多是表情包）
        let patched = false;
        for (const x of this.items) {
          if (!x.kind) {
            x.kind = 'sticker';
            patched = true;
          }
          // 向后兼容：缩短过长的 description
          if (x.description && x.description.length > 150) {
            x.description = x.description.slice(0, 150);
            patched = true;
          }
        }
        if (patched) {
          this.persist();
          logger.info('[media] 旧数据兼容处理：补齐 kind 字段 + 缩短 description');
        }
      }
    } catch (e) {
      logger.warn('[media] 素材库读取失败，从空库开始', e);
      this.items = [];
    }
    this.deletedIds.clear();
  }

  /** 跨进程文件锁（可重入）：把「读-改-写 media-library.json」串行化。
   *  之前控制台 retag/reclassify 实例与子 bot 进程并发写同一文件时会互相覆盖丢条目。 */
  private withLock<T>(fn: () => T): T {
    if (this.lockDepth > 0) return fn();
    const lockPath = `${this.filePath}.lock`;
    let fd: number | null = null;
    try { fs.mkdirSync(path.dirname(this.filePath), { recursive: true }); } catch { /* ignore */ }
    const start = Date.now();
    while (fd === null) {
      try {
        fd = fs.openSync(lockPath, 'wx');
      } catch (e: any) {
        if (e?.code !== 'EEXIST') break;
        // 陈旧锁（持有进程已崩溃）：超过 5 秒的锁文件直接清理重试
        try {
          const st = fs.statSync(lockPath);
          if (Date.now() - st.mtimeMs > 5000) { fs.unlinkSync(lockPath); continue; }
        } catch { /* 锁文件刚被释放，立即重试 */ continue; }
        if (Date.now() - start > 3000) break; // 等太久退化为无锁，避免卡死业务
        const t0 = Date.now();
        while (Date.now() - t0 < 8) { /* 同步小睡 8ms */ }
      }
    }
    this.lockDepth++;
    try {
      return fn();
    } finally {
      this.lockDepth--;
      if (fd !== null) {
        try { fs.closeSync(fd); } catch { /* ignore */ }
        try { fs.unlinkSync(lockPath); } catch { /* ignore */ }
      }
    }
  }

  /** 删除本地备份文件——仅当没有其他条目还引用同一 localFile 时才删（dedup Phase3 可能让多条共享同一文件） */
  private unlinkIfUnused(item: MediaItem) {
    if (!item.localFile) return;
    const other = this.items.find((x) => x.id !== item.id && x.localFile === item.localFile);
    if (other) { logger.debug(`[media] ${item.localFile} 仍被 ${other.id} 引用，不删文件`); return; }
    try {
      const f = path.join(this.mediaDir(), item.localFile);
      if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch (e) { logger.debug(`[media] 删本地备份失败（忽略）：${e}`); }
  }

  /** 持久化：reload 磁盘最新 → 合并 → 写回，跨进程安全（文件锁 + 原子 rename）。
   *  - 内存为准（刚 mutate 过的 add/update/delete）
   *  - 磁盘上有、内存没有、且不在 deletedIds 里的（其他进程新加的）→ 保留 */
  private persist() {
    this.withLock(() => {
      try {
        fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
        let diskItems: MediaItem[] = [];
        try {
          if (fs.existsSync(this.filePath)) {
            const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
            diskItems = Array.isArray(raw) ? raw : [];
          }
        } catch { /* 文件损坏 */ }
        const memIds = new Set(this.items.map((x) => x.id));
        const diskOnly = diskItems.filter((x) => !memIds.has(x.id) && !this.deletedIds.has(x.id));
        const merged = [...this.items, ...diskOnly];
        // 原子写：先写临时文件再 rename，读进程永远看不到半截 JSON（否则 load parse 失败会清空内存）
        const tmp = `${this.filePath}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(merged, null, 2), 'utf8');
        fs.renameSync(tmp, this.filePath);
        this.deletedIds.clear();
      } catch (e) {
        logger.warn('[media] 素材库写入失败', e);
      }
    });
  }

  /** 根据 filePath 推导 media 备份目录 */
  private mediaDir(): string {
    return MEDIA_DIR_OF(this.filePath);
  }

  /**
   * 本地哈希预检：算传入图片 Buffer 的 dHash 并查素材库，命中已有素材则直接返回（不写盘、不调模型）。
   * 用于「拿到新图 → 先本地比哈希 → 未命中再交给视觉模型判断要不要入库」，
   * 避免重复表情包白白浪费一次视觉模型调用。
   */
  async findDuplicateByBuffer(buf: Buffer): Promise<MediaItem | null> {
    const { hash } = await dHashBuffer(buf);
    if (!hash) return null;
    this.load(); // 读磁盘最新：另一个进程可能刚入库
    const exact = this.items.find((x) => x.imageHash === hash);
    if (exact) return exact;
    return this.items.find((x) => x.imageHash && isSimilar(x.imageHash, hash, 10)) ?? null;
  }

  /** 收录一张群里的图片。直接存本地备份 + 算 dHash 去重。
   *  只收 Buffer，不碰 URL —— 因为拿到图的那一刻就是本地 Buffer（QQ adapter 下载过来的） */
  async add(entry: {
    buf: Buffer;
    ext: string; // jpg / png / gif / webp
    description: string;
    /** 素材类型：sticker=表情包（用于对话复用）/ image=普通图片 */
    kind: 'sticker' | 'image';
    note?: string;
    tags?: string[];
    groupId?: string;
    senderName?: string;
    source?: 'vision-auto' | 'manual' | 'image-gen';
  }, cfg: MediaConfig): Promise<MediaItem | null> {
    this.load(); // reload 磁盘最新，跨进程安全

    if (!entry.buf?.length) return null;
    if (entry.buf.length > MAX_IMAGE_BYTES) {
      logger.debug(`[media] 图片超过 5MB 上限，跳过入库`);
      return null;
    }
    const desc = entry.description?.trim();
    if (!desc) return null; // 没描述无法用于相似场景匹配

    // ★ 纯代码 dHash 去重：像素级硬指标，零 AI 成本
    const { hash } = await dHashBuffer(entry.buf);
    if (hash) {
      const exact = this.items.find((x) => x.imageHash === hash);
      if (exact) { logger.debug(`[media] 跳过入库（dHash 硬匹配）`); return exact; }
      const fuzzy = this.items.find((x) => x.imageHash && isSimilar(x.imageHash, hash, 10));
      if (fuzzy) {
        logger.debug(`[media] 跳过入库（dHash 汉明=${hamming(fuzzy.imageHash!, hash)} ≤ 10）`);
        return fuzzy;
      }
    }

    const id = crypto.randomBytes(6).toString('hex');
    const item: MediaItem = {
      id,
      localFile: `${id}.${entry.ext}`,
      imageHash: hash ?? undefined,
      kind: entry.kind,
      description: desc.slice(0, 150),
      note: entry.note?.trim()?.slice(0, 500) ?? '',
      tags: (entry.tags ?? []).slice(0, 8),
      groupId: entry.groupId,
      senderName: entry.senderName,
      createdAt: Date.now(),
      useCount: 0,
      source: entry.source ?? 'vision-auto',
    };
    // ★ 入库即存本地备份 —— 永不过期，不依赖公网
    // 注意：saveLocal 可能复用 media 目录里已有同 hash 文件（孤儿文件等），返回的是**实际文件名**，
    // 之前忽略了返回值导致 item.localFile 指向不存在的文件（界面显示"丢失"，随后被 dedup 清掉）
    const savedName = await this.saveLocal(entry.buf, entry.ext, item);

    return this.withLock(() => {
      this.load(); // 拿到锁后重新读盘：等待期间可能有其他 add/进程更新
      // 等待期间可能已有同图入库（并发 add 或别的进程）
      if (hash) {
        const dup = this.items.find((x) => x.imageHash === hash)
          ?? this.items.find((x) => x.imageHash && isSimilar(x.imageHash, hash, 10));
        if (dup) {
          logger.debug('[media] 跳过入库（等待期间已有同图）');
          // 若刚才 saveLocal 新写了文件（不是复用），清掉避免留下孤儿文件
          if (savedName === item.localFile) this.unlinkIfUnused(item);
          return dup;
        }
      }
      if (savedName !== item.localFile) {
        // 复用了已有文件：已被某条目占用 → 视为重复直接返回它；否则把 localFile 指向实际文件
        const owner = this.items.find((x) => x.localFile === savedName);
        if (owner) {
          logger.debug(`[media] 跳过入库（复用文件已被条目 ${owner.id} 占用）`);
          return owner;
        }
        item.localFile = savedName;
      }
      this.items.push(item);
      // ★ 汰换机制：容量满了以后自动淘汰「最久未用」的旧素材，给新图腾位置
      // 之前没有汰换，满了以后新图永远进不来（dHash 去重把新图全部挡在门外）
      // librarySize=0 表示无上限，不淘汰
      const cap = cfg.librarySize;
      if (cap > 0 && this.items.length > cap) {
        this.items.sort((a, b) => (b.lastUsedAt ?? b.createdAt) - (a.lastUsedAt ?? a.createdAt));
        const evicted = this.items.slice(cap);
        this.items = this.items.slice(0, cap);
        for (const ev of evicted) {
          this.deletedIds.add(ev.id);
          this.unlinkIfUnused(ev);
        }
        logger.info(`[media] 超出容量 ${cap}，汰换最久未用的 ${evicted.length} 张（新图 ${item.id} 已入库）`);
      }
      this.persist();
      return item;
    });
  }

  /** 手动更新素材（管理页用） */
  update(id: string, patch: Partial<Pick<MediaItem, 'description' | 'note' | 'tags' | 'kind'>>): MediaItem | null {
    return this.withLock(() => {
      this.load();
      const it = this.items.find((x) => x.id === id);
      if (!it) return null;
      if (patch.kind === 'sticker' || patch.kind === 'image') it.kind = patch.kind;
      if (patch.description !== undefined) it.description = patch.description.trim().slice(0, 300);
      if (patch.note !== undefined) it.note = patch.note.trim().slice(0, 500);
      if (patch.tags !== undefined) it.tags = patch.tags.slice(0, 8);
      this.persist();
      return it;
    });
  }

  /** 删除素材（管理页用），同时删本地备份 */
  remove(id: string): boolean {
    return this.withLock(() => {
      this.load();
      const target = this.items.find((x) => x.id === id);
      if (!target) return false;
      this.deletedIds.add(id);
      this.items = this.items.filter((x) => x.id !== id);
      this.unlinkIfUnused(target);
      this.persist();
      return true;
    });
  }

  /** 扫描全库去重 + 清垃圾：
   *  Phase 1 补 hash（从本地备份算）
   *  Phase 2 library.json item 去重（同 hash / 汉明 ≤ 10）
   *  Phase 3 media 目录文件去重（反推 localFile 关联）
   *  Phase 4 修复/清理 localFile 指向不存在文件的条目（先按 imageHash 找回实际文件）
   *  Phase 5 清没有 localFile 的条目（脏数据）
   *  Phase 6 清孤儿文件（media 目录里没有任何条目引用的文件，10 分钟内新写入的不动）
   *  返回各阶段统计。 */
  async dedup(): Promise<{ itemsRemoved: number; filesRemoved: number; missingRemoved: number; orphanRemoved: number; repaired: number; orphanFilesRemoved: number }> {
    this.load();
    // ========== Phase 1: 补 hash（只从本地备份算，不再碰 URL） ==========
    const missing = this.items.filter((x) => !x.imageHash);
    if (missing.length > 0) {
      this.scannedMediaCache = null;
      let done = 0, failed = 0;
      for (const x of missing) {
        const local = this.localBuffer(x);
        if (local) {
          const { hash } = await dHashBuffer(local.data);
          if (hash) { x.imageHash = hash; done++; continue; }
        }
        failed++; // 本地文件也丢了 → Phase 4 会清
      }
      logger.info(`[media] dedup hash: local=${done}, failed=${failed}（本地文件丢失的 Phase4 清）`);
    }

    // ========== Phase 2: library.json 去重（纯 hash，不再碰 URL） ==========
    let itemsRemoved = 0;
    {
      const sorted = [...this.items].sort((a, b) => a.createdAt - b.createdAt);
      const keep: MediaItem[] = [];
      const dupIds: string[] = [];
      for (const cand of sorted) {
        let dup: MediaItem | undefined;
        if (cand.imageHash) {
          dup = keep.find((k) => k.imageHash === cand.imageHash);
          if (!dup) dup = keep.find((k) => k.imageHash && isSimilar(k.imageHash, cand.imageHash!, 10));
        }
        if (dup) {
          dup.useCount += cand.useCount;
          if (!dup.note && cand.note) dup.note = cand.note;
          if (cand.tags?.length) {
            const merged = new Set([...dup.tags, ...cand.tags]);
            dup.tags = [...merged].slice(0, 8);
          }
          dupIds.push(cand.id);
          itemsRemoved++;
        } else {
          keep.push(cand);
        }
      }
      if (dupIds.length > 0) {
        dupIds.forEach((id) => this.deletedIds.add(id));
        this.items = keep;
      }
    }

    // ========== Phase 3: media 目录冗余文件去重 ==========
    let filesRemoved = 0;
    const scannedFiles: Array<{ file: string; hash: string }> = [];
    {
      this.scannedMediaCache = null;
      const dir = this.mediaDir();
      if (fs.existsSync(dir)) {
        const allFiles = fs.readdirSync(dir);
        for (const f of allFiles) {
          try {
            const buf = fs.readFileSync(path.join(dir, f));
            const r = await dHashBuffer(buf);
            if (r.hash) scannedFiles.push({ file: f, hash: r.hash });
          } catch { /* 跳过 */ }
        }
        const keepFile = new Map<string, string>();
        for (const fh of scannedFiles) {
          const existing = [...keepFile.entries()].find(([h]) => h === fh.hash || isSimilar(h, fh.hash, 10));
          if (existing) {
            const fpath = path.join(dir, fh.file);
            fs.unlinkSync(fpath);
            filesRemoved++;
            const keeperName = keepFile.get(existing[0])!;
            for (const item of this.items) {
              if (item.localFile === fh.file) {
                item.localFile = keeperName;
                logger.debug(`[media] dedup: ${item.id} localFile ${fh.file} → ${keeperName}`);
              }
            }
          } else {
            keepFile.set(fh.hash, fh.file);
          }
        }
      }
    }

    // ========== Phase 4: 清 localFile 指向不存在文件的条目（先按 hash 尝试修复，修不了才清） ==========
    let missingRemoved = 0;
    let repaired = 0;
    {
      const dir = this.mediaDir();
      const gone: MediaItem[] = [];
      for (const x of this.items) {
        if (x.localFile && fs.existsSync(path.join(dir, x.localFile))) continue;
        // 修复：按 imageHash 找回实际文件（例如 add 复用了旧文件但 localFile 写错）
        let fixed: string | null = null;
        if (x.imageHash) {
          const hit = scannedFiles.find((fh) => fh.hash === x.imageHash || isSimilar(fh.hash, x.imageHash!, 10));
          if (hit) fixed = hit.file;
        }
        if (fixed) {
          logger.info(`[media] dedup Phase4 修复：${x.id} localFile ${x.localFile} → ${fixed}`);
          x.localFile = fixed;
          repaired++;
        } else {
          gone.push(x);
        }
      }
      if (gone.length > 0) {
        const goneIds = new Set(gone.map((g) => g.id));
        gone.forEach((x) => this.deletedIds.add(x.id));
        this.items = this.items.filter((x) => !goneIds.has(x.id));
        missingRemoved = gone.length;
        logger.info(`[media] dedup Phase4: 清理 ${missingRemoved} 条本地文件丢失的素材`);
      }
    }

    // ========== Phase 5: 清没有 localFile 的脏数据（理论上不该存在，防御一下） ==========
    let orphanRemoved = 0;
    {
      const noLocal = this.items.filter((x) => !x.localFile);
      if (noLocal.length > 0) {
        noLocal.forEach((x) => this.deletedIds.add(x.id));
        this.items = this.items.filter((x) => !!x.localFile);
        orphanRemoved = noLocal.length;
        logger.info(`[media] dedup Phase5: 清理 ${orphanRemoved} 条无 localFile 的脏数据`);
      }
    }

    // ========== Phase 6: 清孤儿文件（media 目录里没有任何条目引用的文件） ==========
    // 10 分钟内刚写入的文件不动：避免误删「saveLocal 已写完、add 还没 push 进索引」的入库中文件
    let orphanFilesRemoved = 0;
    {
      const dir = this.mediaDir();
      if (fs.existsSync(dir)) {
        const used = new Set(this.items.map((x) => x.localFile));
        const now = Date.now();
        this.withLock(() => {
          for (const f of fs.readdirSync(dir)) {
            if (used.has(f)) continue;
            try {
              const st = fs.statSync(path.join(dir, f));
              if (now - st.mtimeMs < 10 * 60_000) continue;
              fs.unlinkSync(path.join(dir, f));
              orphanFilesRemoved++;
            } catch { /* 跳过 */ }
          }
        });
        if (orphanFilesRemoved > 0) {
          logger.info(`[media] dedup Phase6: 清理 ${orphanFilesRemoved} 个孤儿文件`);
        }
      }
    }

    if (itemsRemoved > 0 || filesRemoved > 0 || missingRemoved > 0 || orphanRemoved > 0 || repaired > 0 || orphanFilesRemoved > 0) {
      this.persist();
      logger.info(`[media] dedup done: dupItems=${itemsRemoved}, dupFiles=${filesRemoved}, missing=${missingRemoved}, orphan=${orphanRemoved}, repaired=${repaired}, orphanFiles=${orphanFilesRemoved}, keep=${this.items.length}`);
    }
    return { itemsRemoved, filesRemoved, missingRemoved, orphanRemoved, repaired, orphanFilesRemoved };
  }

  /** 删除所有未标注（tags 为空）的素材条目及其本地文件，返回删除数量。
   *  未标注的素材无法被「按标签选图」命中，也没有保留价值（管理页「清理未标注」按钮调用）。 */
  purgeUntagged(): number {
    return this.withLock(() => {
      this.load();
      const targets = this.items.filter((x) => !x.tags || x.tags.length === 0);
      if (!targets.length) return 0;
      const ids = new Set(targets.map((x) => x.id));
      for (const t of targets) this.deletedIds.add(t.id);
      this.items = this.items.filter((x) => !ids.has(x.id));
      for (const t of targets) this.unlinkIfUnused(t);
      this.persist();
      logger.info(`[media] purgeUntagged: 删除 ${targets.length} 条未标注素材`);
      return targets.length;
    });
  }

  /** 按对话内容找相似素材候选（全库都是本地，无 URL 过期之忧） */
  suggest(query: string, _cfg: MediaConfig, limit = 4): MediaItem[] {
    return this.items
      .map((x) => ({ x, s: scoreOf(query, x) }))
      .filter((r) => r.s >= 0.12)
      .sort((a, b) => b.s - a.s || a.x.useCount - b.x.useCount)
      .slice(0, limit)
      .map((r) => r.x);
  }

  /** 按标签挑一张表情包：同标签下优先 useCount 最少（少用过的先发），同分随机；池空返回 null */
  pickByTag(tag: string): MediaItem | null {
    this.load(); // 跨进程：子 bot 库可能被另一进程更新过
    const pool = this.items.filter((x) => x.kind === 'sticker' && x.tags?.includes(tag));
    if (!pool.length) return null;
    const minUse = Math.min(...pool.map((x) => x.useCount ?? 0));
    const cands = pool.filter((x) => (x.useCount ?? 0) === minUse);
    return cands[Math.floor(Math.random() * cands.length)];
  }

  /** 某标签下的表情包数量 */
  countByTag(tag: string): number {
    this.load();
    return this.items.filter((x) => x.kind === 'sticker' && x.tags?.includes(tag)).length;
  }

  get(id: string): MediaItem | undefined {
    return this.items.find((x) => x.id === id);
  }

  markUsed(id: string) {
    this.withLock(() => {
      this.load();
      const it = this.get(id);
      if (!it) return;
      it.useCount++;
      it.lastUsedAt = Date.now();
      this.persist();
    });
  }

  /** 读取本地备份的二进制（用于「二进制直传」给 QQ API）。上限 5MB */
  localBuffer(item: MediaItem): { data: Buffer; fileName: string } | null {
    if (!item.localFile) return null;
    const file = path.join(this.mediaDir(), item.localFile);
    try {
      const st = fs.statSync(file);
      if (!st.size || st.size > MAX_IMAGE_BYTES) return null;
      return { data: fs.readFileSync(file), fileName: item.localFile };
    } catch { return null; }
  }

  list(): MediaItem[] { return this.items; }

  // ---------- 内部：存本地 ----------
  private scannedMediaCache: Map<string, string> | null = null;
  private async scanMediaDir(): Promise<Map<string, string>> {
    if (this.scannedMediaCache) return this.scannedMediaCache;
    const dir = this.mediaDir();
    const map = new Map<string, string>();
    if (!fs.existsSync(dir)) return map;
    for (const f of fs.readdirSync(dir)) {
      try {
        const buf = fs.readFileSync(path.join(dir, f));
        const r = await dHashBuffer(buf);
        if (r.hash && !map.has(r.hash)) map.set(r.hash, f);
      } catch { /* 损坏跳过 */ }
    }
    this.scannedMediaCache = map;
    return map;
  }

  /** 存本地备份：先扫 media 目录有没有同 hash 的，有就复用（省空间 + 防重复） */
  private async saveLocal(buf: Buffer, ext: string, item: MediaItem): Promise<string> {
    const { hash } = await dHashBuffer(buf);
    if (hash) {
      const scan = await this.scanMediaDir();
      const existing = scan.get(hash);
      if (existing) {
        logger.debug(`[media] 复用已有备份 ${existing}（dHash 命中）`);
        return existing;
      }
      for (const [ehash, fname] of scan) {
        if (isSimilar(ehash, hash, 10)) {
          logger.debug(`[media] 复用已有备份 ${fname}（dHash 模糊命中）`);
          return fname;
        }
      }
    }
    const dir = this.mediaDir();
    fs.mkdirSync(dir, { recursive: true });
    const name = `${item.id}.${ext}`;
    fs.writeFileSync(path.join(dir, name), buf);
    this.scannedMediaCache = null;
    return name;
  }
}
