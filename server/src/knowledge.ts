/**
 * 机器人知识库 —— 本地 SQLite + 向量检索，与 Mem0（情节记忆）分开存放
 *
 *   server/data/kb.db
 *     docs    : 一篇可检索的文档（标题 / 原文 / 标签 / 来源）
 *     chunks  : 切片后的正文 + embedding（Float32 BLOB）
 *     meta    : 别名表等配置（别名 → 知识标签）
 *
 * 设计要点：
 *   - 知识库存的是原文，不做 LLM 改写，避免设定被"记错"
 *   - 标签用于话题过滤（game:limbus / 边狱公司），别名用于把群黑话映射到标签
 *   - 检索结果按相似度排序，可在注入 prompt 前按 maxChars 截断
 */
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import type { BotConfig } from './types.js';
import { DATA_DIR } from './paths.js';
import { logger } from './logger.js';
import { embed } from './llm-provider.js';
import { getActiveEmbedderProvider } from './config.js';

export interface KbDocInput {
  title: string;
  content: string;
  tags?: string[];
  source?: string;
}

export interface KbDocSummary {
  id: number;
  title: string;
  tags: string[];
  source: string;
  chunks: number;
  chars: number;
  updatedAt: number;
  preview: string;
}

export interface KbDocDetail {
  id: number;
  title: string;
  content: string;
  tags: string[];
  source: string;
  createdAt: number;
  updatedAt: number;
}

export interface KbHit {
  docId: number;
  title: string;
  tags: string[];
  source: string;
  text: string;
  score: number;
  /** vector = 语义相似度；keyword = 无 Embedding 时的关键词匹配 */
  mode: 'vector' | 'keyword';
}

interface ChunkRow {
  id: number;
  doc_id: number;
  text: string;
  embedding: Buffer;
  dim: number;
}

const MAX_CHUNKS_PER_DOC = 200;
const MIN_SCORE = 0.30;

export class KnowledgeBase {
  private db: Database.Database | null = null;

  constructor(private config: BotConfig) {}

  /** 配置热重载：复用同一个数据库连接，只更新 embedder 等设置 */
  setConfig(next: BotConfig) {
    this.config = next;
  }

  get enabled(): boolean {
    return !!this.config.knowledge?.enabled;
  }

  /** 是否配置了可用的 Embedding 模型；没配就自动降级成关键词检索 */
  get vectorEnabled(): boolean {
    return !!getActiveEmbedderProvider(this.config);
  }

  /** 控制台展示用：当前 embedder 信息（未配置返回 null） */
  embedderInfo(): { providerId: string; modelId: string; dimension: number } | null {
    const info = getActiveEmbedderProvider(this.config);
    return info ? { providerId: info.provider.id, modelId: info.modelId, dimension: info.dimension } : null;
  }

  private get file() {
    return path.join(DATA_DIR, 'kb.db');
  }

  private ensure(): Database.Database {
    if (this.db) return this.db;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const db = new Database(this.file);
    db.pragma('journal_mode = WAL');
    // WAL 在小事务下不会自动落盘，容器重建/磁盘挂载异常时可能丢数据；
    // 调低自动 checkpoint 阈值，并在每次写入后主动 checkpoint
    db.pragma('wal_autocheckpoint = 32');
    db.exec(`
      CREATE TABLE IF NOT EXISTS docs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        tags TEXT NOT NULL DEFAULT '[]',
        source TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS chunks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        doc_id INTEGER NOT NULL,
        ord INTEGER NOT NULL,
        text TEXT NOT NULL,
        embedding BLOB NOT NULL,
        dim INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_chunks_doc ON chunks(doc_id);
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
    this.db = db;
    logger.info(
      `[kb] local store ready — ${this.file}（${this.vectorEnabled ? '向量检索' : '关键词降级检索，未配置 Embedding'}）`,
    );
    return db;
  }

  /** 把 WAL 落盘到主库文件，避免容器重建时丢失最近的写入 */
  private checkpoint(): void {
    try {
      this.db?.pragma('wal_checkpoint(PASSIVE)');
    } catch (e) {
      logger.warn(`[kb] wal checkpoint 失败: ${(e as Error).message}`);
    }
  }

  // ==================== 别名 ====================

  aliases(): Record<string, string> {
    try {
      const row = this.ensure().prepare(`SELECT value FROM meta WHERE key='aliases'`).get() as
        | { value: string }
        | undefined;
      if (!row) return {};
      const parsed = JSON.parse(row.value);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  setAliases(map: Record<string, string>) {
    const cleaned: Record<string, string> = {};
    for (const [k, v] of Object.entries(map)) {
      const key = String(k).trim();
      const val = String(v).trim();
      if (key && val) cleaned[key] = val;
    }
    this.ensure()
      .prepare(`INSERT INTO meta(key,value) VALUES('aliases',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`)
      .run(JSON.stringify(cleaned));
    this.checkpoint();
    return cleaned;
  }

  // ==================== 文档 ====================

  private async embedTexts(texts: string[]): Promise<number[][]> {
    const info = getActiveEmbedderProvider(this.config);
    if (!info) throw new Error('没有配置 embedder provider');
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += 16) {
      const batch = texts.slice(i, i + 16);
      const vecs = await embed(info.provider, info.modelId, batch);
      out.push(...vecs);
    }
    return out;
  }

  async addDoc(input: KbDocInput): Promise<number> {
    const title = String(input.title ?? '').trim();
    const content = String(input.content ?? '').trim();
    if (!title) throw new Error('标题不能为空');
    if (!content) throw new Error('正文不能为空');

    const tags = dedupe((input.tags ?? []).map((t) => String(t).trim()).filter(Boolean));
    const pieces = chunkText(content, this.config.knowledge?.maxChars ?? 500);
    // 没配 Embedding 时只入库不向量化，之后配好模型会在检索时自动补算
    const vectors = this.vectorEnabled ? await this.embedTexts(pieces) : [];

    const db = this.ensure();
    const now = Date.now();
    const tx = db.transaction(() => {
      const info = db
        .prepare(`INSERT INTO docs(title,content,tags,source,created_at,updated_at) VALUES(?,?,?,?,?,?)`)
        .run(title, content, JSON.stringify(tags), String(input.source ?? '').trim(), now, now);
      const docId = Number(info.lastInsertRowid);
      const stmt = db.prepare(`INSERT INTO chunks(doc_id,ord,text,embedding,dim) VALUES(?,?,?,?,?)`);
      pieces.forEach((text, i) => {
        const vec = vectors[i] ?? [];
        stmt.run(docId, i, text, Buffer.from(Float32Array.from(vec).buffer), vec.length);
      });
      return docId;
    });

    const id = tx();
    this.checkpoint();
    logger.info(`[kb] + 文档 #${id}「${title}」${pieces.length} 段 ${tags.join(',') || '无标签'}`);
    return id;
  }

  /** 从 Git 恢复时批量重建：清空旧表 → 批量写入 */
  async importDocs(imported: { docs: KbDocDetail[]; aliases?: Record<string, string> }): Promise<void> {
    const db = this.ensure();
    // 向量化（如果配了 Embedding）
    const tasks: { pieces: string[]; vecs: number[][] }[] = [];
    for (const d of imported.docs) {
      const pieces = chunkText(d.content, this.config.knowledge?.maxChars ?? 500);
      const vecs = this.vectorEnabled ? await this.embedTexts(pieces) : pieces.map(() => [] as number[]);
      tasks.push({ pieces, vecs });
    }

    const now = Date.now();
    db.transaction(() => {
      db.prepare(`DELETE FROM chunks`).run();
      db.prepare(`DELETE FROM docs`).run();
      const docStmt = db.prepare(`INSERT INTO docs(title,content,tags,source,created_at,updated_at) VALUES(?,?,?,?,?,?)`);
      const chunkStmt = db.prepare(`INSERT INTO chunks(doc_id,ord,text,embedding,dim) VALUES(?,?,?,?,?)`);
      imported.docs.forEach((d, idx) => {
        const info = docStmt.run(
          d.title,
          d.content,
          JSON.stringify(d.tags ?? []),
          String(d.source ?? ''),
          d.createdAt ?? now,
          d.updatedAt ?? now,
        );
        const docId = Number(info.lastInsertRowid);
        const { pieces, vecs } = tasks[idx];
        pieces.forEach((text, i) => {
          const vec = vecs[i] ?? [];
          chunkStmt.run(docId, i, text, Buffer.from(Float32Array.from(vec).buffer), vec.length);
        });
      });
    })();

    if (imported.aliases) {
      db.prepare(`DELETE FROM meta WHERE key='aliases'`).run();
      db.prepare(`INSERT INTO meta(key,value) VALUES(?,?)`).run('aliases', JSON.stringify(imported.aliases));
    }

    this.checkpoint();
    logger.info(`[kb] ✓ 从 Git 恢复 ${imported.docs.length} 篇文档`);
  }

  /**
   * 合并导入（与 importDocs 的"清空重建"不同）：
   *   - 文档按标题去重，已存在的跳过，只新增缺失的
   *   - 别名只补充本地没有的键，不覆盖已有映射
   */
  async importMerge(input: {
    docs: KbDocInput[];
    aliases?: Record<string, string>;
  }): Promise<{ added: number; skipped: number; failed: { title: string; error: string }[]; addedAliases: number; total: number }> {
    const db = this.ensure();
    const existing = new Set(
      (db.prepare(`SELECT title FROM docs`).all() as { title: string }[]).map((r) => normalizeTitle(r.title)),
    );

    let added = 0;
    let skipped = 0;
    const failed: { title: string; error: string }[] = [];

    for (const d of input.docs) {
      const key = normalizeTitle(d.title);
      if (!key || existing.has(key)) {
        skipped++;
        continue;
      }
      try {
        await this.addDoc(d);
        existing.add(key);
        added++;
      } catch (e: any) {
        failed.push({ title: d.title, error: String(e?.message ?? e) });
      }
    }

    let addedAliases = 0;
    if (input.aliases) {
      const merged = { ...this.aliases() };
      for (const [k, v] of Object.entries(input.aliases)) {
        if (!(k in merged)) {
          merged[k] = v;
          addedAliases++;
        }
      }
      if (addedAliases > 0) this.setAliases(merged);
    }

    const total = Number((db.prepare(`SELECT COUNT(*) AS n FROM docs`).get() as any)?.n ?? 0);
    logger.info(`[kb] ⇩ 合并导入：新增 ${added} 篇，跳过重复 ${skipped} 篇，失败 ${failed.length} 篇`);
    return { added, skipped, failed, addedAliases, total };
  }

  async updateDoc(id: number, input: KbDocInput): Promise<void> {
    const title = String(input.title ?? '').trim();
    const content = String(input.content ?? '').trim();
    if (!title || !content) throw new Error('标题和正文不能为空');
    if (!this.getDoc(id)) throw new Error('文档不存在');

    const tags = dedupe((input.tags ?? []).map((t) => String(t).trim()).filter(Boolean));
    const pieces = chunkText(content, this.config.knowledge?.maxChars ?? 500);
    const vectors = this.vectorEnabled ? await this.embedTexts(pieces) : [];

    const db = this.ensure();
    const tx = db.transaction(() => {
      db.prepare(`UPDATE docs SET title=?,content=?,tags=?,source=?,updated_at=? WHERE id=?`).run(
        title,
        content,
        JSON.stringify(tags),
        String(input.source ?? '').trim(),
        Date.now(),
        id,
      );
      db.prepare(`DELETE FROM chunks WHERE doc_id=?`).run(id);
      const stmt = db.prepare(`INSERT INTO chunks(doc_id,ord,text,embedding,dim) VALUES(?,?,?,?,?)`);
      pieces.forEach((text, i) => {
        const vec = vectors[i] ?? [];
        stmt.run(id, i, text, Buffer.from(Float32Array.from(vec).buffer), vec.length);
      });
    });
    tx();
    this.checkpoint();
  }

  deleteDoc(id: number) {
    const db = this.ensure();
    db.transaction(() => {
      db.prepare(`DELETE FROM chunks WHERE doc_id=?`).run(id);
      db.prepare(`DELETE FROM docs WHERE id=?`).run(id);
    })();
    this.checkpoint();
    logger.info(`[kb] - 文档 #${id}`);
  }

  getDoc(id: number): KbDocDetail | null {
    const row = this.ensure()
      .prepare(`SELECT id,title,content,tags,source,created_at,updated_at FROM docs WHERE id=?`)
      .get(id) as
      | { id: number; title: string; content: string; tags: string; source: string; created_at: number; updated_at: number }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      title: row.title,
      content: row.content,
      tags: parseTags(row.tags),
      source: row.source,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  listDocs(page = 1, pageSize = 20): { items: KbDocSummary[]; total: number; page: number; pageSize: number } {
    const db = this.ensure();
    const total = Number((db.prepare(`SELECT COUNT(*) AS n FROM docs`).get() as any)?.n ?? 0);
    const size = Math.min(Math.max(1, pageSize), 200);
    const pages = Math.max(1, Math.ceil(total / size));
    const cur = Math.min(Math.max(1, page), pages);
    const rows = db
      .prepare(
        `SELECT d.id,d.title,d.tags,d.source,d.updated_at,
                LENGTH(d.content) AS chars,
                (SELECT COUNT(*) FROM chunks c WHERE c.doc_id=d.id) AS chunks,
                SUBSTR(REPLACE(d.content,char(10),' '),1,120) AS preview
           FROM docs d ORDER BY d.updated_at DESC LIMIT ? OFFSET ?`,
      )
      .all(size, (cur - 1) * size) as any[];

    return {
      total,
      page: cur,
      pageSize: size,
      items: rows.map((r) => ({
        id: r.id,
        title: r.title,
        tags: parseTags(r.tags),
        source: r.source,
        chunks: r.chunks,
        chars: r.chars,
        updatedAt: r.updated_at,
        preview: r.preview,
      })),
    };
  }

  tags(): string[] {
    const rows = this.ensure().prepare(`SELECT tags FROM docs`).all() as Array<{ tags: string }>;
    const set = new Set<string>();
    rows.forEach((r) => parseTags(r.tags).forEach((t) => set.add(t)));
    return [...set].sort();
  }

  /** 导出所有文档（含完整正文），用于 Git 同步 */
  listAllDocs(): KbDocDetail[] {
    const rows = this.ensure()
      .prepare(`SELECT id,title,content,tags,source,created_at,updated_at FROM docs ORDER BY updated_at DESC`)
      .all() as Array<{ id: number; title: string; content: string; tags: string; source: string; created_at: number; updated_at: number }>;
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      content: r.content,
      tags: parseTags(r.tags),
      source: r.source,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  // ==================== 检索 ====================

  /** 统一入口：配了 Embedding 走向量检索，失败或没配就走关键词降级 */
  async search(
    query: string,
    opts: { tags?: string[]; topK?: number; strict?: boolean } = {},
  ): Promise<KbHit[]> {
    const q = String(query ?? '').trim();
    this.ensure();

    // strict=true 时把标签当硬过滤：只在这些标签的文档里检索
    const filterTags = opts.strict ? this.strictTags(opts.tags) : [];

    // 只给标签不给关键词：直接按标签浏览文档
    if (!q) return filterTags.length ? this.listByTags(filterTags, opts.topK) : [];

    if (this.vectorEnabled) {
      try {
        return await this.searchVector(q, opts, filterTags);
      } catch (e: any) {
        logger.warn(`[kb] 向量检索失败，本次降级为关键词检索: ${e?.message ?? e}`);
      }
    }
    return this.searchKeyword(q, opts, filterTags);
  }

  /** 把用户输入的标签补上别名映射，返回用于硬过滤的标签集合 */
  private strictTags(tags?: string[]): string[] {
    const aliases = this.aliases();
    const out = new Set<string>();
    for (const raw of tags ?? []) {
      const t = String(raw).trim();
      if (!t) continue;
      out.add(t);
      const mapped = aliases[t];
      if (mapped) {
        String(mapped)
          .split(/[,，、]/)
          .map((s) => s.trim())
          .filter(Boolean)
          .forEach((s) => out.add(s));
      }
    }
    return [...out];
  }

  /** 按标签直接列出文档（标签检索不依赖关键词） */
  private listByTags(tags: string[], topK?: number): KbHit[] {
    const wanted = new Set(tags.map((t) => t.toLowerCase()));
    const limit = Math.min(Math.max(1, topK ?? 20), 50);
    const rows = this.ensure()
      .prepare(`SELECT id,title,tags,source,content FROM docs ORDER BY updated_at DESC`)
      .all() as Array<{ id: number; title: string; tags: string; source: string; content: string }>;

    return rows
      .filter((r) => parseTags(r.tags).some((t) => wanted.has(t.toLowerCase())))
      .slice(0, limit)
      .map((r) => ({
        docId: r.id,
        title: r.title,
        tags: parseTags(r.tags),
        source: r.source,
        text: r.content,
        score: 1,
        mode: 'keyword' as const,
      }));
  }

  private loadChunks(): Array<ChunkRow & { title: string; tags: string; source: string }> {
    return this.ensure()
      .prepare(
        `SELECT c.id,c.doc_id,c.text,c.embedding,c.dim,d.title,d.tags,d.source
           FROM chunks c JOIN docs d ON d.id=c.doc_id`,
      )
      .all() as Array<ChunkRow & { title: string; tags: string; source: string }>;
  }

  /** 别名 + 群话题 → 期望命中的标签集合 */
  private wantedTags(query: string, tags?: string[]): Set<string> {
    const wanted = new Set<string>(tags ?? []);
    for (const [alias, tag] of Object.entries(this.aliases())) {
      if (query.includes(alias)) wanted.add(tag);
    }
    return wanted;
  }

  private topK(opts: { topK?: number }): number {
    return Math.min(Math.max(1, opts.topK ?? this.config.knowledge?.topK ?? 3), 10);
  }

  private hitOf(
    s: { row: { doc_id: number; title: string; source: string; text: string }; tags: string[]; score: number },
    mode: 'vector' | 'keyword',
  ): KbHit {
    return {
      docId: s.row.doc_id,
      title: s.row.title,
      tags: s.tags,
      source: s.row.source,
      text: s.row.text,
      score: Math.round(s.score * 1000) / 1000,
      mode,
    };
  }

  private async searchVector(
    query: string,
    opts: { tags?: string[]; topK?: number },
    filterTags: string[] = [],
  ): Promise<KbHit[]> {
    const db = this.ensure();
    const filterSet = filterTags.length ? new Set(filterTags.map((t) => t.toLowerCase())) : null;
    const keep = (r: { tags: string }) => {
      if (!filterSet) return true;
      return parseTags(r.tags).some((t) => filterSet.has(t.toLowerCase()));
    };
    let rows = this.loadChunks().filter(keep);
    if (!rows.length) return [];

    // 关键词降级期间录入的文档没有向量：配好 Embedding 后按需补算
    const missing = rows.filter((r) => !r.dim || r.embedding.length === 0);
    if (missing.length) {
      logger.info(`[kb] 补算 ${missing.length} 段历史切片向量…`);
      const vecs = await this.embedTexts(missing.map((r) => r.text));
      const stmt = db.prepare(`UPDATE chunks SET embedding=?, dim=? WHERE id=?`);
      db.transaction(() => {
        missing.forEach((r, i) => {
          const v = vecs[i] ?? [];
          stmt.run(Buffer.from(Float32Array.from(v).buffer), v.length, r.id);
        });
      })();
      rows = this.loadChunks().filter(keep);
    }

    const qv = (await this.embedTexts([query]))[0] ?? [];
    if (!qv.length) throw new Error('query embedding 为空');

    const wanted = this.wantedTags(query, opts.tags);
    // 关键词命中的词项（过滤「是什么/怎么」这类疑问词，避免误命中）
    const queryTerms = lexicalTerms(query, this.aliases()).filter(([t]) => !QUERY_STOP_CHARS.test(t));
    const scored = rows
      .filter((r) => r.dim > 0)
      .map((r) => {
        const vec = new Float32Array(r.embedding.buffer, r.embedding.byteOffset, r.embedding.byteLength / 4);
        let score = cosine(qv, vec);
        const tags = parseTags(r.tags);
        // 标签命中给一点加成；知识库没有标签时不惩罚
        if (wanted.size && tags.some((t) => wanted.has(t))) score += 0.08;
        // 精确词命中加成：短查询与长切片做向量时相似度偏低，靠字面命中补足
        const text = r.text.toLowerCase();
        let lexWeight = 0;
        let maxLen = 0;
        for (const [term, weight] of queryTerms) {
          if (text.includes(term)) {
            lexWeight += weight;
            maxLen = Math.max(maxLen, term.length);
          }
        }
        if (maxLen >= 2) score += Math.min(0.22, 0.16 + 0.03 * (maxLen - 2) + 0.01 * lexWeight);
        // 整句字面命中：忽略空白/标点后切片包含完整查询时给强加成，
        // 避免「战斗力只有5的渣渣」这类短梗被无关切片靠向量相似度挤掉
        const nq = query.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
        if (nq.length >= 2 && text.replace(/[\s\p{P}\p{S}]+/gu, '').includes(nq)) score += 0.2;
        return { row: r, tags, score };
      })
      .filter((s) => s.score >= MIN_SCORE)
      .sort((a, b) => b.score - a.score)
      .slice(0, this.topK(opts));

    return scored.map((s) => this.hitOf(s, 'vector'));
  }

  /** 无 Embedding 时的降级检索：关键词/中文 n-gram 匹配 */
  private searchKeyword(
    query: string,
    opts: { tags?: string[]; topK?: number },
    filterTags: string[] = [],
  ): KbHit[] {
    const terms = lexicalTerms(query, this.aliases());
    if (!terms.length) return [];

    const wanted = this.wantedTags(query, opts.tags);
    const filterSet = filterTags.length ? new Set(filterTags.map((t) => t.toLowerCase())) : null;
    const scored = this.loadChunks()
      .filter((r) => {
        if (!filterSet) return true;
        return parseTags(r.tags).some((t) => filterSet.has(t.toLowerCase()));
      })
      .map((r) => {
        const text = r.text.toLowerCase();
        let raw = 0;
        for (const [term, weight] of terms) {
          if (text.includes(term)) raw += weight;
        }
        const tags = parseTags(r.tags);
        let score = raw > 0 ? 1 - Math.exp(-raw / 3) : 0;
        if (score > 0 && wanted.size && tags.some((t) => wanted.has(t))) score = Math.min(1, score + 0.08);
        return { row: r, tags, score };
      })
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, this.topK(opts));

    return scored.map((s) => this.hitOf(s, 'keyword'));
  }

  /**
   * 生成注入 System Prompt 的知识块。
   * 没有命中或未启用时返回空串，调用方无需判断。
   */
  async compileContext(query: string, groupTopics: string[] = []): Promise<string> {
    if (!this.enabled) return '';
    try {
      const hits = await this.search(query, { tags: groupTopics });
      if (!hits.length) return '';
      const maxChars = this.config.knowledge?.maxChars ?? 500;
      const blocks = hits.map(
        (h) => `【${h.title}】${h.tags.length ? `（${h.tags.join('、')}）` : ''}\n${clip(h.text, maxChars)}`,
      );
      logger.debug(
        `[kb] 召回 ${hits.length} 段（${hits[0].mode === 'keyword' ? '关键词降级' : '向量'} top=${hits[0].score}）`,
      );
      return `## 相关知识（来自知识库）\n以下是群里可能正在讨论的内容的真实设定，请以此为准，不要编造；与话题无关时忽略。\n\n${blocks.join('\n\n')}`;
    } catch (e: any) {
      logger.warn(`[kb] 检索失败: ${e?.message ?? e}`);
      return '';
    }
  }

  /** 供黑话补全：查一个词是否有知识库释义 */
  async lookup(term: string, tags: string[] = []): Promise<KbHit | null> {
    if (!this.enabled) return null;
    try {
      const hits = await this.search(term, { tags, topK: 1 });
      return hits[0] ?? null;
    } catch {
      return null;
    }
  }
}

// ==================== 工具函数 ====================

export function chunkText(text: string, maxChars = 500): string[] {
  const max = Math.min(Math.max(150, maxChars), 1500);
  const paras = text
    .split(/\n{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);
  const out: string[] = [];
  let buf = '';

  const flush = () => {
    if (buf.trim()) out.push(buf.trim());
    buf = '';
  };

  for (const p of paras) {
    if ((buf ? buf.length + 1 : 0) + p.length <= max) {
      buf = buf ? `${buf}\n${p}` : p;
      continue;
    }
    flush();
    if (p.length <= max) {
      buf = p;
    } else {
      // 超长段落按字符硬切
      for (let i = 0; i < p.length; i += max) out.push(p.slice(i, i + max));
    }
  }
  flush();
  return out.slice(0, MAX_CHUNKS_PER_DOC);
}

/** 问句里的高频虚词：做字面命中加成时忽略含这些字的词项，避免「是什么意思」误命中 */
const QUERY_STOP_CHARS = /[的是了么吗呢吧啊呀哦嗯谁怎么意思什么如何为何哪个哪些这那和与及或在有我你他她它们]/;

/** 关键词检索用的词项：中文按 2~4 字 n-gram 展开，英文/数字保留整词 */
function lexicalTerms(query: string, aliases: Record<string, string> = {}): Array<[string, number]> {
  let q = query.toLowerCase();
  // 别名扩展：「边狱」→ 同时检索「边狱公司」
  for (const [alias, tag] of Object.entries(aliases)) {
    if (alias && q.includes(alias.toLowerCase())) q += ` ${String(tag).toLowerCase()}`;
  }

  const out = new Map<string, number>();
  const add = (term: string) => {
    const t = term.trim();
    if (t.length < 2) return;
    const weight = Math.min(4, t.length - 1);
    if (weight > (out.get(t) ?? 0)) out.set(t, weight);
  };

  for (const word of q.split(/[^\p{L}\p{N}]+/u)) {
    if (!word) continue;
    add(word);
    if (word.length > 2 && /[\u3400-\u9fff]/.test(word)) {
      for (let n = 2; n <= 4; n++) {
        for (let i = 0; i + n <= word.length; i++) add(word.slice(i, i + n));
      }
    }
  }
  return [...out.entries()];
}

function parseTags(raw: unknown): string[] {
  try {
    const arr = JSON.parse(String(raw ?? '[]'));
    return Array.isArray(arr) ? arr.map(String) : [];
  } catch {
    return [];
  }
}

function dedupe(arr: string[]): string[] {
  return [...new Set(arr)];
}

/** 跨机器人同步时用于判重：忽略空白与大小写 */
function normalizeTitle(s: unknown): string {
  return String(s ?? '').trim().replace(/\s+/g, '').toLowerCase();
}

function clip(s: string, n: number): string {
  const t = s.trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
}

function cosine(a: number[] | Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length);
  if (!n) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  if (!na || !nb) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}
