/**
 * 群资料自动整理 —— 参考 AstrBot 的群画像/黑话自动归档
 *
 * 每累计 30 条群消息，用当前激活的模型把最近的聊天总结成：
 *   - 群印象（这个群在聊什么、氛围如何）
 *   - 黑话词典（缩写/梗/群内术语 → 含义）
 * 结果写入 profile.auto，并把每次结果留一份到 profile.archive 归档。
 * 手动填写的 impression / jargon 优先级更高，自动结果只做补充。
 */
import type { BotConfig, PendingAlias, TranscriptLine } from './types.js';
import { getActiveProvider } from './config.js';
import { chat } from './llm-provider.js';
import { logger } from './logger.js';
import type { KnowledgeBase } from './knowledge.js';
import type { GroupStore } from './group-store.js';

const EVERY_MESSAGES = 30;
const WINDOW = 60;
const ARCHIVE_MAX = 10;

const SYSTEM_PROMPT = `你在帮一个群聊机器人整理群资料。根据最近的群聊记录，总结这个群。

只输出 JSON，不要任何其他内容：
{"impression":"2~3 句话：这个群最近在聊什么、大家的关系和氛围如何","jargon":{"词":"它在这个群里的意思"},"aliases":[{"name":"群里有人被称呼的外号/简称","refersTo":"你觉得指的是谁（写那个人当前的名字，不确定就留空字符串）","evidence":"原文里哪句话提到的"}]}

要求：
- impression 写成给机器人看的背景资料，不要编造没出现的事。
- jargon 只收这个群里确实反复出现、或有明确群内含义的词（缩写、梗、昵称、暗号），最多 12 条；不确定的不要写。
- aliases 只收"某个人被别人用不同于他显示名的方式称呼"的情况（如大家叫他「老王」但他显示名是「王小明」），最多 8 条；不确定指谁就把 refersTo 留空；不要把本人的当前显示名当成别名。
- 不要收录普通词、语气词、脏话本身。
- 全部用中文写。`;

export class GroupDigest {
  private busy = new Set<string>();
  private lastTry = new Map<string, number>();

  constructor(
    private store: GroupStore,
    private getConfig: () => BotConfig,
    private getRecent: (key: string) => TranscriptLine[],
    private knowledge?: KnowledgeBase,
  ) {}

  /** 每条群消息调用一次，累计到阈值就异步整理；不阻塞回复 */
  observe(key: string) {
    const p = this.store.get(key);
    if (!p) return;
    p.digestPending = (p.digestPending ?? 0) + 1;
    // 失败后 5 分钟内不再重试，避免模型不可用时每条消息都打一次请求
    if (p.digestPending >= EVERY_MESSAGES && Date.now() - (this.lastTry.get(key) ?? 0) > 5 * 60_000) {
      void this.run(key);
    }
  }

  /** 立即整理一次（也供控制台手动触发） */
  async run(key: string): Promise<boolean> {
    if (this.busy.has(key)) return false;
    const p = this.store.get(key);
    if (!p) return false;

    const cfg = this.getConfig();
    const provider = getActiveProvider(cfg);
    const modelId = cfg.activeLLM.modelId;
    if (!provider?.apiKey || !modelId) return false;

    const lines = this.getRecent(key).slice(-WINDOW);
    if (lines.length < 10) return false;

    this.busy.add(key);
    this.lastTry.set(key, Date.now());
    try {
      const transcript = lines
        .map((l) => `[${p.nicknames[l.userId] || l.username}] ${l.content.slice(0, 150)}`)
        .join('\n');

      const raw = await chat(provider, {
        model: modelId,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: `群名：${p.name}\n最近聊天：\n${transcript}` },
        ],
        max_tokens: 600,
        temperature: 0.3,
      });

      const parsed = parseJson(raw);
      const impression = String(parsed?.impression ?? '').trim().slice(0, 300);
      if (!impression) {
        logger.warn(`[group-digest] 模型没有返回有效印象: ${raw.slice(0, 80)}`);
        return false;
      }
      const jargon = await this.enrichJargon(sanitizeJargon(parsed?.jargon), p.topics ?? []);
      // D：抽取非正式别名建议，只写入 pendingAliases 待人工确认，绝不自动合并身份。
      // 关键：模型调用可能持续几十秒，期间用户可能在控制台确认 / 忽略建议。
      // 这里必须基于「最新档案」重新合并，否则会用调用前的旧快照把用户的点击结果覆盖回去
      // （表现就是点了忽略，过一会儿建议又冒出来）。
      const current = this.store.get(key) ?? p;
      const ignored = new Set([
        ...(current.ignoredAliasNames ?? []).map((s) => s.trim().toLowerCase()).filter(Boolean),
        ...Object.values(current.aliases ?? {}).flat().map((a) => a.trim().toLowerCase()).filter(Boolean),
      ]);
      const byName = new Map<string, PendingAlias>();
      for (const a of current.pendingAliases ?? []) {
        const name = a.name.trim().toLowerCase();
        if (name && !ignored.has(name)) byName.set(name, a);
      }
      for (const a of sanitizeAliases(parsed?.aliases)) {
        const name = a.name.trim().toLowerCase();
        if (name && !ignored.has(name)) byName.set(name, a);
      }
      const pendingAliases = [...byName.values()].sort((a, b) => b.at - a.at).slice(0, 20);
      const at = Date.now();

      const archive = [
        ...(current.archive ?? []),
        { at, impression, jargon },
      ].slice(-ARCHIVE_MAX);

      this.store.update(key, {
        auto: { impression, jargon, updatedAt: at },
        archive,
        pendingAliases,
        digestPending: 0,
      });
      logger.info(`[group-digest] 已整理「${p.name}」: 黑话 ${Object.keys(jargon).length} 条`);
      return true;
    } catch (e: any) {
      logger.warn(`[group-digest] 整理失败: ${e?.message ?? e}`);
      return false;
    } finally {
      this.busy.delete(key);
    }
  }

  /**
   * 用知识库给黑话补全释义：自动整理只写「词 = 一句话」，
   * 如果知识库里有对应设定，把原文摘要附在后面，避免模型自己瞎猜。
   */
  private async enrichJargon(
    jargon: Record<string, string>,
    tags: string[],
  ): Promise<Record<string, string>> {
    if (!this.knowledge?.enabled) return jargon;
    const out: Record<string, string> = { ...jargon };
    for (const [word, meaning] of Object.entries(jargon)) {
      if (meaning.includes('知识库')) continue;
      const hit = await this.knowledge.lookup(word, tags);
      if (!hit) continue;
      // 向量模式要求较高相似度；关键词降级模式命中即可（lookup 已过滤空命中）
      if (hit.mode === 'vector' && hit.score < 0.72) continue;
      const brief = hit.text.replace(/\s+/g, ' ').trim().slice(0, 60);
      out[word] = `${meaning}（知识库：${brief}…）`;
    }
    return out;
  }
}

function parseJson(text: string): { impression?: unknown; jargon?: unknown; aliases?: unknown } | null {
  const cleaned = text.replace(/```(?:json)?/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

function sanitizeJargon(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const word = String(k).trim().slice(0, 20);
    const meaning = String(v ?? '').trim().slice(0, 80);
    if (!word || !meaning) continue;
    out[word] = meaning;
    if (Object.keys(out).length >= 12) break;
  }
  return out;
}

function sanitizeAliases(raw: unknown): PendingAlias[] {
  if (!Array.isArray(raw)) return [];
  const out: PendingAlias[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const name = String((item as any).name ?? '').trim().slice(0, 20);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const likelyName = String((item as any).refersTo ?? '').trim().slice(0, 20) || undefined;
    out.push({
      name,
      likelyName,
      evidence: String((item as any).evidence ?? '').trim().slice(0, 80),
      at: Date.now(),
    });
    if (out.length >= 8) break;
  }
  return out;
}
