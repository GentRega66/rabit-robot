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

/** 自动生成的兜底昵称（QQ 没给名字时的占位），不算真实昵称，不参与自动跟随 */
const FALLBACK_NAME_RE = /^群友[0-9a-fA-F]{4}$/;
/** 每个用户最多保留多少个别名，防止无限增长 */
const MAX_ALIASES_PER_USER = 12;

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
        // 老数据（只有 nicknames）首次加载时补出 aliases / nicknameLocked / pendingAliases / kind
        let migrated = 0;
        for (const p of Object.values(clean)) {
          if (this.migrate(p)) migrated++;
        }
        if (dropped > 0) {
          logger.warn(`[group-store] 忽略 ${dropped} 条脏数据（缺 guildId 的条目），已自动清洗`);
        }
        if (migrated > 0 || dropped > 0) {
          this.persist();
          logger.info(`[group-store] 已迁移 ${migrated} 条会话档案（补齐 kind/别名等）`);
        }
        logger.info(`[group-store] loaded ${Object.keys(this.store).length} groups from ${this.filePath}`);
        this.backfillAddresses();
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
        emergentPersonaOverride: partial?.emergentPersonaOverride ?? null,
        lastActiveAt: Date.now(),
      };
      this.store[guildId] = p;
      this.persist();
      logger.info(`[group-store] + 新建群 profile: ${p.name} (${guildId})`);
    }
    return p;
  }

  get(guildId: string): GroupProfile | undefined {
    const p = this.store[guildId];
    if (p) this.migrate(p);
    return p;
  }

  update(guildId: string, patch: Partial<GroupProfile>): GroupProfile {
    const p = this.getOrCreate(guildId);
    const merged = { ...p, ...patch, lastActiveAt: Date.now() };
    this.migrate(merged);
    this.store[guildId] = merged;
    this.persist();
    return merged;
  }

  /**
   * 设置某人的「跨群统一称呼」：写入所有包含该成员的群。
   * QQ 的 author.id 在不同群里指向同一个人，所以在 A 群把他叫作「AA」，
   * 在 B 群也应该叫「AA」，而不是那个群里的显示昵称。
   */
  setAddressGlobal(uid: string, address: string, exceptGuildId?: string) {
    const addr = address.trim();
    let touched = 0;
    for (const [gid, p] of Object.entries(this.store)) {
      if (!p.nicknames[uid]) continue; // 只影响有这个成员的群
      if (gid === exceptGuildId) continue; // 来源群自己已写入
      if (p.addressLocalOnly?.[uid]) continue; // 该群标了「仅本群」，不许被覆盖
      const next = { ...(p.addresses ?? {}) };
      if (addr) next[uid] = addr;
      else delete next[uid];
      p.addresses = next;
      touched++;
    }
    if (touched) this.persist();
    return touched;
  }

  /** 把别名累积到所有包含该成员的群（称呼之外，别名也跨群共享） */
  addAliasEverywhere(uid: string, name: string) {
    const n = name.trim();
    if (!n) return;
    let touched = 0;
    for (const p of Object.values(this.store)) {
      if (!p.nicknames[uid]) continue;
      const before = (p.aliases?.[uid] ?? []).length;
      this.addAlias(p, uid, n);
      if ((p.aliases?.[uid] ?? []).length !== before) touched++;
    }
    if (touched) this.persist();
  }

  /**
   * 启动时把已设置过的称呼一次性补齐到其他包含该成员的群。
   * 用于让"旧数据里只在某个群设过称呼"的情况也变成跨群统一。
   */
  private backfillAddresses() {
    const map = new Map<string, string>();
    for (const p of Object.values(this.store)) {
      for (const [uid, a] of Object.entries(p.addresses ?? {})) {
        const v = a?.trim();
        // 「仅本群」的称呼不作为全局来源
        if (v && !p.addressLocalOnly?.[uid] && !map.has(uid)) map.set(uid, v);
      }
    }
    if (!map.size) return;
    let touched = 0;
    for (const p of Object.values(this.store)) {
      for (const [uid, addr] of map) {
        if (!p.nicknames[uid]) continue;
        if (p.addressLocalOnly?.[uid]) continue; // 本群专属，不填充
        if (p.addresses?.[uid]?.trim()) continue;
        p.addresses = { ...(p.addresses ?? {}), [uid]: addr };
        touched++;
      }
    }
    if (touched) {
      this.persist();
      logger.info(`[group-store] 跨群称呼已对齐 ${touched} 处`);
    }
  }

  /** 找一个成员在其他群已设置过的统一称呼（新群首次登记时继承用） */
  private findAddressAcrossGroups(uid: string, exceptGuildId?: string): string | undefined {
    for (const [gid, p] of Object.entries(this.store)) {
      if (gid === exceptGuildId) continue;
      if (p.addressLocalOnly?.[uid]) continue; // 「仅本群」不外传
      const a = p.addresses?.[uid]?.trim();
      if (a) return a;
    }
    return undefined;
  }

  touch(guildId: string) {
    const p = this.get(guildId);
    if (p) {
      p.lastActiveAt = Date.now();
      this.persist();
    }
  }

  /**
   * 自动登记群成员：
   * - 首次见到 → 登记主昵称；
   * - 未手动锁定时 → 主昵称自动跟随 QQ 最新昵称（解决"改了名还是老名字"）；
   * - 每次见到的真实名字都会收进 aliases（解决"不同人不同称呼"）。
   * 控制台手填过的会置 nicknameLocked，自动跟随不再覆盖。
   */
  rememberMember(guildId: string, userId: string, seenName: string) {
    if (!userId) return;
    const p = this.getOrCreate(guildId);
    this.migrate(p);

    const name = (seenName || '').trim();
    const isFallback = !name || FALLBACK_NAME_RE.test(name);
    const display = name || `群友${userId.slice(-4)}`;

    if (!p.nicknames[userId]) {
      p.nicknames[userId] = display;
      if (!isFallback) this.addAlias(p, userId, name);
      // 新群里第一次见到：如果别的群已经给他设过统一称呼，直接继承
      const inherited = this.findAddressAcrossGroups(userId, guildId);
      if (inherited) p.addresses = { ...(p.addresses ?? {}), [userId]: inherited };
      this.persist();
      logger.info(`[group-store] + 登记群成员 ${display} (${userId.slice(0, 8)}…) @ ${p.name}${inherited ? `，继承称呼「${inherited}」` : ''}`);
      return;
    }
    // 未锁定且拿到真实新昵称 → 自动跟随改名
    if (!isFallback && !p.nicknameLocked?.[userId] && p.nicknames[userId] !== name) {
      const old = p.nicknames[userId];
      p.nicknames[userId] = name;
      this.addAlias(p, userId, name);
      this.persist();
      logger.info(`[group-store] ↻ 跟随昵称 ${old} → ${name} (${userId.slice(0, 8)}…) @ ${p.name}`);
      return;
    }
    // 不更新主名时，也把见过的真实名字收进别名
    if (!isFallback) {
      const before = (p.aliases?.[userId] ?? []).length;
      this.addAlias(p, userId, name);
      if ((p.aliases?.[userId] ?? []).length !== before) this.persist();
    }
  }

  /**
   * 收集一个"别人提到他时用的名字"到别名表（不改变主显示名）。
   * 来源：QQ 消息的 mentions[]（平台告诉我们这个 openid 此刻被叫做什么）、成员 API 同步。
   */
  seeAlias(guildId: string, userId: string, name: string) {
    if (!userId) return;
    const p = this.getOrCreate(guildId);
    this.migrate(p);
    const n = (name || '').trim();
    if (!n || FALLBACK_NAME_RE.test(n) || n.length > 30) return;
    if (!p.nicknames[userId]) p.nicknames[userId] = n;
    const before = (p.aliases?.[userId] ?? []).length;
    this.addAlias(p, userId, n);
    if ((p.aliases?.[userId] ?? []).length !== before) {
      // 别名跨群累积：同一个人在其他群被叫过的名字，这里也记上
      for (const other of Object.values(this.store)) {
        if (other !== p && other.nicknames[userId]) this.addAlias(other, userId, n);
      }
      this.persist();
    }
  }

  /** 按名字（别名/主名，忽略大小写）反查 userId，找不到返回 undefined */
  findUserIdByName(guildId: string, name: string): string | undefined {
    const p = this.get(guildId);
    if (!p) return undefined;
    const target = (name || '').trim().toLowerCase();
    if (!target) return undefined;
    for (const [uid, list] of Object.entries(p.aliases ?? {})) {
      if (list.some((a) => a.trim().toLowerCase() === target)) return uid;
    }
    return undefined;
  }

  /** 人工确认一条别名建议：把它绑定到 userId 的别名表，并从待确认列表移除 */
  confirmPendingAlias(guildId: string, name: string, userId: string): GroupProfile | undefined {
    const p = this.get(guildId);
    if (!p || !userId) return undefined;
    const target = (name || '').trim().toLowerCase();
    if (!target) return undefined;
    const pending = (p.pendingAliases ?? []).filter((a) => a.name.trim().toLowerCase() !== target);
    this.seeAlias(guildId, userId, name); // 加进别名表（内部会持久化）
    // confirm 过的别名也加入忽略池，digest 不再重复建议
    const ignored = this.mergeIgnored(p.ignoredAliasNames, target);
    return this.update(guildId, { pendingAliases: pending, ignoredAliasNames: ignored });
  }

  /** 忽略一条别名建议：仅从待确认列表移除，不写入别名表 */
  ignorePendingAlias(guildId: string, name: string): GroupProfile | undefined {
    const p = this.get(guildId);
    if (!p) return undefined;
    const target = (name || '').trim().toLowerCase();
    if (!target) return undefined;
    const pending = (p.pendingAliases ?? []).filter((a) => a.name.trim().toLowerCase() !== target);
    // ignore 的别名加入忽略池，digest 不再重复建议
    const ignored = this.mergeIgnored(p.ignoredAliasNames, target);
    return this.update(guildId, { pendingAliases: pending, ignoredAliasNames: ignored });
  }

  /** 合并忽略池：统一小写、去掉空串和重复项 */
  private mergeIgnored(prev: string[] | undefined, name: string): string[] {
    const set = new Set((prev ?? []).map((s) => s.trim().toLowerCase()).filter(Boolean));
    const n = name.trim().toLowerCase();
    if (n) set.add(n);
    return [...set];
  }

  /**
   * 把老 profile 补齐 aliases / nicknameLocked / pendingAliases / kind，并用主昵称种子化别名。
   * 返回是否有改动（用于决定是否落盘）。
   */
  private migrate(p: GroupProfile): boolean {
    let dirty = false;
    if (!p.aliases) { p.aliases = {}; dirty = true; }
    if (!p.nicknameLocked) { p.nicknameLocked = {}; dirty = true; }
    if (!p.addressLocalOnly) { p.addressLocalOnly = {}; dirty = true; }
    if (!p.pendingAliases) { p.pendingAliases = []; dirty = true; }
    // 防御：自动整理在模型返回后可能用旧快照回填，导致已确认/忽略的建议又出现。
    // 这里统一把落在忽略池里的建议丢掉，保证界面和忽略池一致。
    if (p.pendingAliases.length && p.ignoredAliasNames?.length) {
      const ignored = new Set(p.ignoredAliasNames.map((s) => s.trim().toLowerCase()).filter(Boolean));
      const kept = p.pendingAliases.filter((a) => !ignored.has(a.name.trim().toLowerCase()));
      if (kept.length !== p.pendingAliases.length) {
        p.pendingAliases = kept;
        dirty = true;
      }
    }
    if (!p.kind) {
      // 老数据没有 kind。私聊的会话键就是对方 openid，且只会登记这一个成员；
      // 群聊的 guildId 是 group_openid，和成员 openid 不同。据此回填。
      const uids = Object.keys(p.nicknames ?? {});
      p.kind = !p.groupInfo && uids.length === 1 && uids[0] === p.guildId ? 'dm' : 'group';
      dirty = true;
    }
    for (const [uid, nick] of Object.entries(p.nicknames ?? {})) {
      if (!nick) continue;
      const list = p.aliases[uid] ?? [];
      if (!list.includes(nick)) {
        p.aliases[uid] = [nick, ...list].slice(0, MAX_ALIASES_PER_USER);
        dirty = true;
      }
    }
    return dirty;
  }

  /** 往某人的别名表加一个名字（去重、主名放最前、限长） */
  private addAlias(p: GroupProfile, uid: string, name: string) {
    if (!p.aliases) p.aliases = {};
    const list = p.aliases[uid] ?? [];
    if (list.includes(name)) return;
    p.aliases[uid] = [name, ...list].slice(0, MAX_ALIASES_PER_USER);
  }

  /** 合并主昵称 + 别名表，去重后返回（主名优先） */
  private mergedAliases(p: GroupProfile, uid: string): string[] {
    const primary = p.nicknames[uid];
    const out: string[] = [];
    if (primary) out.push(primary);
    for (const a of p.aliases?.[uid] ?? []) {
      if (a && !out.includes(a)) out.push(a);
    }
    return out.slice(0, MAX_ALIASES_PER_USER);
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

    const isDm = p.kind === 'dm';
    const impression = p.impression || p.auto?.impression || '';
    if (impression) {
      parts.push(
        isDm
          ? `## 你和「${p.name}」的私聊印象\n${impression}`
          : `## 这个群（${p.name}）的印象\n${impression}`,
      );
    }
    // 官方群资料（群名/简介/分类/标签）：来自 QQ 接口，比从聊天里猜更准（私聊没有）
    const gi = isDm ? undefined : p.groupInfo;
    if (gi) {
      const facts: string[] = [];
      if (gi.memo) facts.push(`- 群简介：${gi.memo}`);
      if (gi.classText) facts.push(`- 群分类：${gi.classText}`);
      if (gi.tags.length) facts.push(`- 群标签：${gi.tags.join('、')}`);
      if (gi.memberNum) facts.push(`- 群成员数：约 ${gi.memberNum} 人`);
      if (facts.length) {
        parts.push(`## 这个群的官方资料（${gi.name}）\n${facts.join('\n')}\n（这些是群的真实信息，可以作为聊天的背景常识，但不要生硬地念出来）`);
      }
    }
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
    const uids = Object.keys(p.nicknames);
    if (uids.length) {
      const dict = uids
        .map((uid) => {
          const list = this.mergedAliases(p, uid);
          const primary = list[0];
          const others = list.slice(1);
          const base = primary ? `主名「${primary}」` : `用户 ${uid.slice(0, 8)}…`;
          const aliasStr = others.length ? `；可能被叫做：${others.join('、')}` : '';
          return `- 用户 "${uid}" ${base}${aliasStr}`;
        })
        .join('\n');
      parts.push(`## 这个群的昵称映射\n${dict}\n（昵称/别名用于分辨"别人在说谁"：聊天里出现这些别名时，对到对应的人。这不一定是你对他的称呼——对他的称呼看上一条"称呼规则"）`);
    }
    if (p.paused) parts.push(`⚠️ **注意：这个群已经暂停回复机器人消息，不要再主动说话。**`);
    return parts.join('\n\n');
  }
}
