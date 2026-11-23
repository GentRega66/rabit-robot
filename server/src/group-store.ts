/**
 * 群聊管理 —— 每个群独立的印象/黑话/人格覆盖
 * 用本地 JSON 文件持久化，不引入 DB 依赖
 */
import fs from 'node:fs';
import path from 'node:path';
import type { GroupProfile } from './types.js';
import { logger } from './logger.js';

const DEFAULT_DIR = './data/groups.json';

export class GroupStore {
  private store: Record<string, GroupProfile> = {};
  private filePath: string;

  constructor(filePath?: string) {
    this.filePath = path.resolve(filePath ?? DEFAULT_DIR);
    this.load();
  }

  private load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        this.store = JSON.parse(raw) ?? {};
        logger.info(`[group-store] loaded ${Object.keys(this.store).length} groups from ${this.filePath}`);
      } else {
        this.store = {};
      }
    } catch (e) {
      logger.error('[group-store] load failed', e);
      this.store = {};
    }
  }

  private persist() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.store, null, 2), 'utf-8');
    } catch (e) {
      logger.error('[group-store] persist failed', e);
    }
  }

  /** 列出所有已知群 */
  list(): GroupProfile[] {
    return Object.values(this.store).sort((a, b) => b.lastActiveAt - a.lastActiveAt);
  }

  /** 按 guildId 取，不存在就创建一个空的 profile */
  getOrCreate(guildId: string, partial?: Partial<GroupProfile>): GroupProfile {
    let p = this.store[guildId];
    if (!p) {
      p = {
        guildId,
        name: partial?.name ?? `频道 ${guildId.slice(0, 8)}`,
        impression: partial?.impression ?? '',
        jargon: partial?.jargon ?? {},
        nicknames: partial?.nicknames ?? {},
        personaOverride: partial?.personaOverride ?? null,
        lastActiveAt: Date.now(),
      };
      this.store[guildId] = p;
      this.persist();
      logger.info(`[group-store] + 新建群 profile: ${p.name} (${guildId})`);
    }
    return p;
  }

  get(guildId: string): GroupProfile | undefined {
    return this.store[guildId];
  }

  update(guildId: string, patch: Partial<GroupProfile>): GroupProfile {
    const p = this.getOrCreate(guildId);
    const merged = { ...p, ...patch, lastActiveAt: Date.now() };
    this.store[guildId] = merged;
    this.persist();
    return merged;
  }

  touch(guildId: string) {
    const p = this.get(guildId);
    if (p) {
      p.lastActiveAt = Date.now();
      this.persist();
    }
  }

  remove(guildId: string) {
    delete this.store[guildId];
    this.persist();
  }

  /** 把群的配置编译成一段注入到 System Prompt 的片段 */
  compilePromptSection(guildId: string): string {
    const p = this.get(guildId);
    if (!p) return '';
    const parts: string[] = [];
    if (p.impression) parts.push(`## 这个群（${p.name}）的印象\n${p.impression}`);
    if (Object.keys(p.jargon).length) {
      const dict = Object.entries(p.jargon).map(([k, v]) => `- 「${k}」 = ${v}`).join('\n');
      parts.push(`## 这个群的黑话词典\n${dict}\n（在这个群里聊天时，如果你看到这些黑话，按上面的解释去理解和回应）`);
    }
    if (Object.keys(p.nicknames).length) {
      const dict = Object.entries(p.nicknames).map(([k, v]) => `- 用户 "${k}" 外号/常被称呼为 ${v}`).join('\n');
      parts.push(`## 这个群的昵称映射\n${dict}`);
    }
    if (p.paused) parts.push(`⚠️ **注意：这个群已经暂停回复机器人消息，不要再主动说话。**`);
    return parts.join('\n\n');
  }
}
