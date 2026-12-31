/**
 * Mem0 本地记忆引擎 —— 纯本地 SQLite 文件持久化，零外部服务
 *
 * 用 mem0ai OSS SDK（import { Memory } from 'mem0ai/oss'）：
 *   - vectorStore: 'memory' → 实际是 SQLite（better-sqlite3）写文件 vectors.db，重启不丢
 *   - historyStore: 'sqlite' → 历史对话写 history.db，重启不丢
 *   - 数据都在 ./data/mem0/ 下，直接备份/迁移这个目录就行
 *   - LLM / embedder 复用 config.llm（apiKey + baseUrl + model）
 */
import fs from 'node:fs';
import path from 'node:path';
import { Memory } from 'mem0ai/oss';
import type { BotConfig } from './types.js';
import { DATA_DIR } from './paths.js';
import { logger } from './logger.js';
import { getActiveProvider, getActiveEmbedderProvider } from './config.js';
import { embed } from './llm-provider.js';

export interface Mem0Memory {
  id: string;
  memory: string;
  user_id: string | null;
  agent_id: string | null;
  categories?: string[];
  score?: number;
  created_at?: string;
}

/** 从聊天内容里提取可用于「原文匹配」的关键词：英文专有名词、引号内容 */
function extractKeywords(text: string): string[] {
  const out = new Set<string>();
  // 英文/数字专有名词：piaji、ff14、abc_1
  for (const w of text.match(/[A-Za-z][A-Za-z0-9_-]{2,}/g) ?? []) {
    out.add(w.toLowerCase());
  }
  // 引号里的短词（中文人名/外号）
  for (const m of text.matchAll(/[「"“『']([^」"”』']{2,12})[」"”』']/g)) {
    const w = m[1].trim().toLowerCase();
    if (w) out.add(w);
  }
  return [...out].slice(0, 5);
}

export class Mem0Client {
  private memory: InstanceType<typeof Memory> | null = null;
  private dataDir: string;

  constructor(private config: BotConfig) {
    this.dataDir = path.join(DATA_DIR, 'mem0');
    try { fs.mkdirSync(this.dataDir, { recursive: true }); } catch { /* sandbox */ }
    // mem0 默认会把遥测/配置写到 ~/.mem0，统一收进数据目录，保证整个记忆库可整体搬迁
    process.env.MEM0_DIR ??= this.dataDir;
  }

  private ensureInit() {
    if (this.memory) return this.memory;
    const llmProvider = getActiveProvider(this.config);
    const embInfo = getActiveEmbedderProvider(this.config);
    if (!llmProvider) throw new Error('没有配置 LLM provider');
    if (!embInfo) throw new Error('没有配置 embedder provider');

    this.memory = new (Memory as any)({
      llm: {
        provider: 'openai',
        config: { apiKey: llmProvider.apiKey, baseURL: llmProvider.baseUrl, model: this.config.activeLLM.modelId },
      },
      embedder: {
        provider: 'openai',
        config: {
          apiKey: embInfo.provider.apiKey,
          baseURL: embInfo.provider.baseUrl,
          model: embInfo.modelId,
          dimensions: embInfo.dimension,
        },
      },
      vectorStore: {
        provider: 'memory',
        config: {
          collectionName: 'new-bot-memories',
          dbPath: path.join(this.dataDir, 'vectors.db'),
          dimension: embInfo.dimension,
        },
      },
      historyStore: {
        provider: 'sqlite',
        config: { historyDbPath: path.join(this.dataDir, 'history.db') },
      },
    });
    logger.info(
      `[mem0] local engine ready — LLM=${llmProvider.id}:${this.config.activeLLM.modelId}, embedder=${embInfo.provider.id}:${embInfo.modelId}(${embInfo.dimension}dim)`
    );
    return this.memory;
  }

  get enabled() {
    const p = getActiveProvider(this.config);
    // Mem0 依赖 embedding 做向量存储，没配 embedder 就不能启用
    return !!p?.apiKey && !!getActiveEmbedderProvider(this.config);
  }

  // ---------- API ----------

  async ping(): Promise<{ ok: boolean; message: string }> {
    const p = getActiveProvider(this.config);
    if (!p?.apiKey) return { ok: false, message: '请先在「模型设置」Tab 添加 Provider 并填 API Key' };
    try {
      this.ensureInit();
      return { ok: true, message: '✅ Mem0 本地引擎就绪' };
    } catch (e: any) {
      return { ok: false, message: e.message ?? '初始化失败' };
    }
  }

  async storeMessages(
    messages: { role: 'user' | 'assistant'; content: string }[],
    scope: { userId?: string; agentId?: string },
  ): Promise<number> {
    const p = getActiveProvider(this.config);
    if (!p?.apiKey) return 0;
    try {
      const m = this.ensureInit();
      const opts: any = {};
      if (scope.userId) opts.userId = scope.userId;
      if (scope.agentId) opts.agentId = scope.agentId;
      const r = await (m as any).add(messages, opts);
      const n = Array.isArray(r?.results) ? r.results.length : 0;
      if (n > 0) logger.debug(`[mem0] stored ${n} fact(s) user=${scope.userId ?? '-'} group=${scope.agentId ?? '-'}`);
      return n;
    } catch (e: any) {
      logger.warn('[mem0] add failed', e.message ?? e);
      return 0;
    }
  }

  /** 全量记忆缓存（关键词兜底用，60 秒内复用，避免每条消息都读库） */
  private allCache: { at: number; items: Mem0Memory[] } | null = null;

  /**
   * 关键词兜底召回。
   * 语义检索对「piaji」这类短名字不敏感（embedding 命中率低），
   * 这里直接从全量记忆里做原文包含匹配，专治「提到某个人但想不起来」。
   */
  async keywordSearch(text: string, limit = 3): Promise<Mem0Memory[]> {
    const words = extractKeywords(text);
    if (!words.length) return [];
    try {
      const now = Date.now();
      if (!this.allCache || now - this.allCache.at > 60_000) {
        this.allCache = { at: now, items: await this.listAll() };
      }
      const scored = this.allCache.items
        .map((m) => {
          const mem = String(m.memory ?? '').toLowerCase();
          return { m, hits: words.filter((w) => mem.includes(w)).length };
        })
        .filter((x) => x.hits > 0)
        .sort((a, b) => b.hits - a.hits);
      return scored.slice(0, limit).map((x) => x.m);
    } catch {
      return [];
    }
  }

  async search(
    query: string,
    scope: { userId?: string; agentId?: string },
    topK?: number,
  ): Promise<Mem0Memory[]> {
    const p = getActiveProvider(this.config);
    if (!p?.apiKey || !query?.trim()) return [];
    try {
      const m = this.ensureInit();
      const filters: any = {};
      if (scope.userId) filters.user_id = scope.userId;
      if (scope.agentId) filters.agent_id = scope.agentId;
      const r = await (m as any).search(query, { filters, limit: topK ?? this.config.mem0.topK });
      const list: Mem0Memory[] = (r?.results ?? []).map((x: any) => ({
        id: x.id, memory: x.memory,
        user_id: x.user_id ?? null, agent_id: x.agent_id ?? null,
        categories: x.categories, score: x.score, created_at: x.created_at,
      }));
      return list;
    } catch (e: any) {
      logger.warn('[mem0] search failed', e.message ?? e);
      return [];
    }
  }

  /**
   * 全量语义检索（记忆管理页选「全部」时用）。
   *
   * mem0 的 search() 要求 filters 里至少有一个 user_id / agent_id，
   * 两者都不传会直接抛「filters must contain at least one of...」，表现为搜索结果永远为空。
   * 这里绕开该限制：自己编码 query，再对 vectors.db 里的向量做余弦相似度暴力检索。
   */
  async searchAll(query: string, topK?: number): Promise<Mem0Memory[]> {
    const q = String(query ?? '').trim();
    if (!q) return [];
    const embInfo = getActiveEmbedderProvider(this.config);
    if (!embInfo) return [];

    const dbPath = path.join(this.dataDir, 'vectors.db');
    if (!fs.existsSync(dbPath)) return [];

    try {
      const [qv] = await embed(embInfo.provider, embInfo.modelId, [q]);
      if (!qv?.length) return [];

      const Database = (await import('better-sqlite3')).default;
      const db = new Database(dbPath, { readonly: true });
      try {
        const rows = db.prepare('SELECT payload, vector FROM vectors').all() as { payload: string; vector: Buffer }[];
        const scored: Mem0Memory[] = [];

        for (const { payload, vector } of rows) {
          if (!vector || vector.length !== qv.length * 4) continue;
          let dot = 0;
          let na = 0;
          let nb = 0;
          // 从 Buffer 拷贝成对齐的 ArrayBuffer，避免 byteOffset 不满足 Float32 对齐时抛错
          const vec = new Float32Array(vector.buffer.slice(vector.byteOffset, vector.byteOffset + vector.byteLength));
          for (let i = 0; i < qv.length; i++) {
            const a = vec[i];
            const b = qv[i];
            dot += a * b;
            na += a * a;
            nb += b * b;
          }
          if (!na || !nb) continue;
          const score = dot / Math.sqrt(na * nb);
          try {
            const j = JSON.parse(payload);
            scored.push({
              id: j.id ?? j.hash ?? '',
              memory: j.memory ?? j.data ?? '',
              user_id: j.user_id ?? null,
              agent_id: j.agent_id ?? null,
              categories: j.categories,
              score,
              created_at: j.createdAt ?? j.created_at,
            });
          } catch { /* 跳过脏 payload */ }
        }

        scored.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
        return scored.slice(0, topK ?? this.config.mem0.topK);
      } finally {
        db.close();
      }
    } catch (e: any) {
      logger.warn('[mem0] searchAll failed', e?.message ?? e);
      return [];
    }
  }

  /**
   * 供 search_memory 工具使用：按关键词检索（群 + 人），
   * query 为空时退回「最早的记忆」，专门应付「更久远的事你还记得吗」这类没有实体的提问。
   */
  async searchForTool(
    query: string,
    scope: { userId?: string; agentId?: string },
    limit = 8,
  ): Promise<Mem0Memory[]> {
    const n = Math.max(1, Math.min(20, limit || 8));
    const q = String(query ?? '').trim();
    if (!q) return this.oldest(scope, n);

    const lists = await Promise.all([
      scope.agentId ? this.search(q, { agentId: scope.agentId }, n) : Promise.resolve([]),
      scope.userId ? this.search(q, { userId: scope.userId }, n) : Promise.resolve([]),
    ]);
    const kw = await this.keywordSearch(q, n);

    const merged = new Map<string, Mem0Memory>();
    for (const x of [...lists.flat(), ...kw]) {
      if (x?.id && !merged.has(x.id)) merged.set(x.id, x);
    }
    let out = [...merged.values()];
    // 作用域内没命中时，允许全局兜底（老记忆可能挂在别的群或历史 user_id 下）
    if (!out.length) out = await this.searchAll(q, n);
    const sorted = out.sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, n);
    if (sorted.some((x) => !x.created_at)) await this.fillDates(sorted);
    return sorted;
  }

  /** 按时间正序取最早的一批记忆 */
  async oldest(scope: { userId?: string; agentId?: string }, limit = 8): Promise<Mem0Memory[]> {
    const dbPath = path.join(this.dataDir, 'vectors.db');
    if (!fs.existsSync(dbPath)) return [];
    const Database = (await import('better-sqlite3')).default;
    const db = new Database(dbPath, { readonly: true });
    try {
      const rows = db.prepare('SELECT payload FROM vectors').all() as { payload: string }[];
      const out: Mem0Memory[] = [];
      for (const { payload } of rows) {
        try {
          const j = JSON.parse(payload);
          // scope 是「或」关系：本群 或 本人 命中即可（与 adapter 的召回语义一致）
          const inGroup = !!scope.agentId && j.agent_id === scope.agentId;
          const isUser = !!scope.userId && j.user_id === scope.userId;
          if (!inGroup && !isUser) continue;
          const createdAt = j.createdAt ?? j.created_at;
          if (!createdAt) continue;
          out.push({
            id: j.hash ?? j.id ?? '',
            memory: j.data ?? j.memory ?? '',
            user_id: j.user_id ?? null,
            agent_id: j.agent_id ?? null,
            created_at: createdAt,
          });
        } catch { /* 跳过脏 payload */ }
      }
      out.sort((a, b) => new Date(a.created_at!).getTime() - new Date(b.created_at!).getTime());
      return out.slice(0, Math.max(1, Math.min(20, limit)));
    } catch (e: any) {
      logger.warn('[mem0] oldest failed', e?.message ?? e);
      return [];
    } finally {
      db.close();
    }
  }

  /** mem0 的 search 结果不带时间，从 vectors.db 补上 createdAt，供工具输出日期 */
  private async fillDates(list: Mem0Memory[]): Promise<void> {
    const ids = list.filter((x) => !x.created_at && x.id).map((x) => x.id);
    if (!ids.length) return;
    const dbPath = path.join(this.dataDir, 'vectors.db');
    if (!fs.existsSync(dbPath)) return;
    const Database = (await import('better-sqlite3')).default;
    const db = new Database(dbPath, { readonly: true });
    try {
      const placeholders = ids.map(() => '?').join(',');
      const rows = db
        .prepare(`SELECT id, CASE WHEN json_valid(payload) THEN json_extract(payload, '$.createdAt') END AS createdAt FROM vectors WHERE id IN (${placeholders})`)
        .all(...ids) as { id: string; createdAt: string | null }[];
      const map = new Map(rows.map((r) => [r.id, r.createdAt]));
      for (const m of list) {
        if (!m.created_at && map.get(m.id)) m.created_at = map.get(m.id)!;
      }
    } catch (e: any) {
      logger.warn('[mem0] fillDates failed', e?.message ?? e);
    } finally {
      db.close();
    }
  }

  static compileContextBlock(memories: Mem0Memory[]): string {
    if (!memories.length) return '';
    const lines = memories
      .map((m) => `- ${m.memory}${m.score != null ? `（相似度 ${(m.score * 100).toFixed(0)}%）` : ''}`)
      .join('\n');
    return (
      `# 关于用户的记忆（从本地长期记忆库召回）\n\n` +
      `以下是关于这个人/这个群的已知事实，请在回复中自然地利用这些信息。\n` +
      `注意：其中一部分可能来自你和 TA 在其他群的交流。你可以自然地记得这些事，但不要把"你在别的群说过"这类跨群细节说破。\n\n${lines}`
    );
  }

  async list(scope: { userId?: string; agentId?: string }): Promise<Mem0Memory[]> {
    const p = getActiveProvider(this.config);
    if (!p?.apiKey) return [];
    try {
      const m = this.ensureInit();
      const filters: any = {};
      if (scope.userId) filters.user_id = scope.userId;
      if (scope.agentId) filters.agent_id = scope.agentId;
      // 直接列举，不做向量检索（空 query 会让检索返回 0 条）
      const opts: any = { topK: 50000 };
      if (Object.keys(filters).length) opts.filters = filters;
      const r = await (m as any).getAll(opts);
      return (r?.results ?? []).map((x: any) => ({
        id: x.id,
        memory: x.memory,
        user_id: x.user_id ?? null,
        agent_id: x.agent_id ?? null,
        categories: x.categories,
        created_at: x.created_at,
      }));
    } catch (e: any) {
      logger.warn('[mem0] list failed', e.message ?? e);
      return [];
    }
  }

  /** 全量列举（保留给 keywordSearch 等场景，默认切到 50000 条以内） */
  async listAll(limit = 50000): Promise<Mem0Memory[]> {
    const rows = await this.pageAll(1, limit);
    return rows.items;
  }

  /** 统计某个 scope 的记忆总数（scope 可空，表示全量） */
  async countAll(scope?: { userId?: string; agentId?: string }): Promise<number> {
    const dbPath = path.join(this.dataDir, 'vectors.db');
    if (!fs.existsSync(dbPath)) return 0;
    const Database = (await import('better-sqlite3')).default;
    const db = new Database(dbPath, { readonly: true });
    try {
      const clauses: string[] = ['json_valid(payload)'];
      const params: string[] = [];
      if (scope?.agentId) { clauses.push(`CASE WHEN json_valid(payload) THEN json_extract(payload, '$.agent_id') END = ?`); params.push(scope.agentId); }
      if (scope?.userId)  { clauses.push(`CASE WHEN json_valid(payload) THEN json_extract(payload, '$.user_id')  END = ?`); params.push(scope.userId); }
      const sql = `SELECT COUNT(*) c FROM vectors WHERE ${clauses.join(' AND ')}`;
      return (db.prepare(sql).get(...params) as { c: number })?.c ?? 0;
    } finally { db.close(); }
  }

  /** 真分页：直接从 SQLite 分页返回 */
  async pageAll(
    page = 1,
    pageSize = 20,
    scope?: { userId?: string; agentId?: string },
    sort: 'desc' | 'asc' = 'desc',
  ): Promise<{ items: Mem0Memory[]; total: number; page: number; pageSize: number }> {
    const dbPath = path.join(this.dataDir, 'vectors.db');
    if (!fs.existsSync(dbPath)) return { items: [], total: 0, page, pageSize };
    const Database = (await import('better-sqlite3')).default;
    const db = new Database(dbPath, { readonly: true });
    try {
      // ⚠️ vectors.payload 可能存在个别损坏行（非法 JSON）：json_extract 遇到会抛 malformed JSON。
      // 用 CASE WHEN json_valid(payload) THEN ... END 包一层：CASE 保证惰性求值，坏行直接跳过不炸查询。
      const clauses: string[] = ['json_valid(payload)'];
      const params: string[] = [];
      if (scope?.agentId) { clauses.push(`CASE WHEN json_valid(payload) THEN json_extract(payload, '$.agent_id') END = ?`); params.push(scope.agentId); }
      if (scope?.userId)  { clauses.push(`CASE WHEN json_valid(payload) THEN json_extract(payload, '$.user_id')  END = ?`); params.push(scope.userId); }
      const where = ' WHERE ' + clauses.join(' AND ');
      const total = (db.prepare(`SELECT COUNT(*) c FROM vectors${where}`).get(...params) as { c: number }).c;
      const start = (page - 1) * pageSize;
      const dir = sort === 'asc' ? 'ASC' : 'DESC';
      const rows = db.prepare(
        // mem0 用驼峰 createdAt，别写成 created_at，否则 ORDER BY 全是 NULL
        `SELECT payload FROM vectors${where} ORDER BY CASE WHEN json_valid(payload) THEN json_extract(payload, '$.createdAt') END ${dir} LIMIT ? OFFSET ?`,
      ).all(...params, pageSize, start) as { payload: string }[];
      const items: Mem0Memory[] = rows.flatMap(({ payload }) => {
        try {
          const j = JSON.parse(payload);
          const createdAt: string | undefined = j.createdAt ?? j.created_at;
          const mem: Mem0Memory = {
            id: j.id ?? j.hash ?? '',
            memory: j.memory ?? j.data ?? '',
            user_id: j.user_id ?? null,
            agent_id: j.agent_id ?? null,
            categories: j.categories,
            created_at: createdAt,
          };
          return [mem];
        } catch { return []; }
      });
      return { items, total, page, pageSize };
    } finally { db.close(); }
  }

  /** 清空某个 scope 的全部记忆 */
  async clearScope(scope: { userId?: string; agentId?: string }): Promise<boolean> {
    if (!this.memory) { this.ensureInit(); }
    try {
      if (!scope.userId && !scope.agentId) {
        // 清空全部：用官方 reset()（向量库 + 历史 + 实体库一起清，秒级完成）。
        // deleteAll 不允许空 filters，且它是逐条删除，几千条会跑到几十分钟。
        await (this.memory as any).reset();
      } else {
        await this.clearScopeFast(scope);
      }
      logger.info(`[mem0] cleared scope user=${scope.userId ?? '-'} group=${scope.agentId ?? '-'}`);
      return true;
    } catch (e: any) {
      logger.warn('[mem0] clear failed', e.message ?? e);
      return false;
    }
  }

  /**
   * 按 scope 快速清除：直接按 payload 删向量行，再同步删除对应的 memory_history。
   * 不用 mem0 的 deleteAll —— 它是「逐条 await deleteMemory」，几千条会极慢。
   */
  private async clearScopeFast(scope: { userId?: string; agentId?: string }): Promise<number> {
    const dbPath = path.join(this.dataDir, 'vectors.db');
    if (!fs.existsSync(dbPath)) return 0;
    const Database = (await import('better-sqlite3')).default;
    const arg = scope.agentId ?? scope.userId;
    const where = scope.agentId
      ? `CASE WHEN json_valid(payload) THEN json_extract(payload, '$.agent_id') END = ?`
      : `CASE WHEN json_valid(payload) THEN json_extract(payload, '$.user_id') END = ?`;

    const db = new Database(dbPath);
    let ids: string[] = [];
    try {
      ids = (db.prepare(`SELECT id FROM vectors WHERE ${where}`).all(arg) as { id: string }[]).map((r) => r.id);
      if (ids.length) {
        db.transaction(() => {
          const stmt = db.prepare('DELETE FROM vectors WHERE id = ?');
          for (const id of ids) stmt.run(id);
        })();
        db.pragma('wal_checkpoint(PASSIVE)');
      }
    } finally {
      db.close();
    }

    const historyPath = path.join(this.dataDir, 'history.db');
    if (ids.length && fs.existsSync(historyPath)) {
      const hdb = new Database(historyPath);
      try {
        hdb.transaction(() => {
          const stmt = hdb.prepare('DELETE FROM memory_history WHERE memory_id = ?');
          for (const id of ids) stmt.run(id);
        })();
      } finally {
        hdb.close();
      }
    }
    return ids.length;
  }
}
