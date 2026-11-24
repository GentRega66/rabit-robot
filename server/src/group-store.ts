/**
 * 群聊管理 —— 每个群独立的印象/黑话/人格覆盖
 * 用本地 JSON 文件持久化，不引入 DB 依赖
 */
import fs from 'node:fs';
import path from 'node:path';
import type { GroupProfile } from './types.js';
import { DATA_DIR } from './paths.js';
import { logger } from './logger.js';

const DEFAULT_DIR = path.join(DATA_DIR, 'groups.json');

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
        const parsed = JSON.parse(raw) ?? {};
        // 只接受 { guildId: profile } 形状的扁平映射。
        // 历史上同步导入曾把导出包装 { exportedAt, count, groups } 直接写进来，
        // 导致 metadata 被当成群列出来，这里做一次清洗。
        const clean: Record<string, GroupProfile> = {};
        for (const [key, value] of Object.entries(parsed as Record<string, any>)) {
          if (value && typeof value === 'object' && typeof value.guildId === 'string' && value.guildId) {
            clean[key] = value as GroupProfile;
          }
        }
        const dropped = Object.keys(parsed).length - Object.keys(clean).length;
        this.store = clean;
        if (dropped > 0) {
          logger.warn(`[group-store] 忽略 ${dropped} 条脏数据（缺 guildId 的条目），已自动清洗`);
          this.persist();
        }
        logger.info(`[group-store] loaded ${Object.keys(this.store).length} groups from ${this.filePath}`);
      } else {
        this.store = {};
      }
    } catch (e) {
      logger.error('[group-store] load failed', e);
      this.store = {};
    }
  }

  /** 重新从磁盘加载（Git 拉取恢复后调用） */
  reload() {
    this.load();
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
        topics: partial?.topics ?? [],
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

  /**
   * 自动登记群成员：每个 userId 只需一个昵称条目，之后由用户在控制台编辑。
   * 已存在的条目（尤其是用户改过的）绝不覆盖。
   */
  rememberMember(guildId: string, userId: string, seenName: string) {
    if (!userId) return;
    const p = this.getOrCreate(guildId);
    if (p.nicknames[userId]) return;

    const name = (seenName || '').trim() || `群友${userId.slice(-4)}`;
    p.nicknames[userId] = name;
    this.persist();
    logger.info(`[group-store] + 登记群成员 ${name} (${userId.slice(0, 8)}…) @ ${p.name}`);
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

    // 称呼规则优先级最高：人格卡 / 这里的称呼 > 昵称 > 不确定就不点名
    const addrEntries = Object.entries(p.addresses ?? {}).filter(([, v]) => v?.trim());
    if (addrEntries.length) {
      const lines = addrEntries
        .map(([uid, alias]) => {
          const nick = p.nicknames[uid];
          return `- ${nick ? `昵称「${nick}」` : `用户 ${uid.slice(0, 8)}…`}（id ${uid}）：必须称呼为「${alias}」${nick ? `，不要叫「${nick}」` : ''}`;
        })
        .join('\n');
      parts.push(`## 称呼规则（优先级最高，高于昵称）
${lines}

上面这些人有专属称呼，说话时用称呼，不要用昵称。人格卡里写明的称呼同样优先于昵称。
没有被指定称呼的人，直接叫他的昵称；连昵称都不确定时不要硬起名字，用「你」或者尽量不点名。`);
    }

    const impression = p.impression || p.auto?.impression || '';
    if (impression) parts.push(`## 这个群（${p.name}）的印象\n${impression}`);
    // 手填的黑话优先，自动整理的作为补充
    const jargon = { ...(p.auto?.jargon ?? {}), ...p.jargon };
    if (Object.keys(jargon).length) {
      const dict = Object.entries(jargon).map(([k, v]) => `- 「${k}」 = ${v}`).join('\n');
      parts.push(`## 这个群的黑话词典\n${dict}\n（在这个群里聊天时，如果你看到这些黑话，按上面的解释去理解和回应）`);
    }
    if (p.topics?.length) {
      parts.push(`## 这个群常聊的话题
${p.topics.map((t) => `- ${t}`).join('\n')}
（聊到这些话题时，优先使用知识库里对应的设定，不要凭空编造）`);
    }
    if (Object.keys(p.nicknames).length) {
      const dict = Object.entries(p.nicknames).map(([k, v]) => `- 用户 "${k}" 外号/常被称呼为 ${v}`).join('\n');
      parts.push(`## 这个群的昵称映射\n${dict}\n（昵称用于分辨"别人在说谁"，不一定是你对他的称呼）`);
    }
    if (p.paused) parts.push(`⚠️ **注意：这个群已经暂停回复机器人消息，不要再主动说话。**`);
    return parts.join('\n\n');
  }
}
