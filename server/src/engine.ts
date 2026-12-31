/**
 * NewBotEngine — 消息处理核心（onMessage → 队列 → 闸门 → 回复）
 */

import path from 'node:path';
import type { BotConfig, BotContext, BotReply, ChatAdapter, ChatMessage, TranscriptLine } from './types.js';
import { sessionKeyOf } from './types.js';
import { QQAdapter } from './qq-adapter.js';
import { PluginManager } from './plugin-manager.js';
import { DSHAdapter, LocalLLMAdapter, sanitizeReply } from './adapters.js';
import { chat } from './llm-provider.js';
import { ReminderService } from './reminders.js';
import type { Reminder } from './reminders.js';
import { GroupStore } from './group-store.js';
import { tryAcquire, contentKey } from './group-dedup.js';
import { GroupDigest } from './group-digest.js';
import { Mem0Client } from './mem0-client.js';
import { MoodStore } from './mood.js';
import { ProactiveChatter } from './proactive.js';
import { buildPersonaSystemPrompt, buildPersonaContext } from './persona-compiler.js';
import { shouldReplyLLM, replyGate } from './should-reply.js';
import { describeImageFromBuffer, type VisionResult } from './vision.js';
import { MediaLibrary } from './media-library.js';
import { getActiveProvider, getActiveEmbedderProvider } from './config.js';
import { BUILTIN_PLUGIN_DIR } from './paths.js';
import { DshToolBridge } from './dsh-bridge.js';
import { DiaryStore } from './diary.js';
import { EvolutionStore } from './evolution.js';
import { CoreMemoryStore } from './core-memory.js';
import { InnerLife } from './inner-life.js';
import { StatsStore } from './stats.js';
import { KnowledgeBase } from './knowledge.js';
import { cleanForSpeech, synthesize } from './tts.js';
import { logger } from './logger.js';

/**
 * Rabbit Robot 核心引擎：
 *   QQ 网关 → 消息分发 → 插件 → (群配置 + Mem0 + 适配器) → 回复 → 异步存 Mem0
 */
export class NewBotEngine {
  public qq!: QQAdapter;
  public plugins = new PluginManager();
  private adapter!: ChatAdapter;
  /** 引擎是否处于运行状态（控制台可以单独存活，机器人可以随时启停） */
  private running = false;
  public ctx!: BotContext;
  public groupStore = new GroupStore();
  public mediaLibrary = new MediaLibrary();
  /** 每日统计（@ 次数 / 回复条数） */
  public stats = new StatsStore();
  public mem0!: Mem0Client;
  /** 知识库（文档检索，与情节记忆分开） */
  public knowledge!: KnowledgeBase;
  /** 定时提醒 / 定时任务 */
  public reminders = new ReminderService();
  public mood!: MoodStore;
  private proactive!: ProactiveChatter;
  /** 群资料自动整理（印象 / 黑话） */
  private groupDigest!: GroupDigest;
  /** DeepSeek Harness 工具插件桥接 */
  public dshTools?: DshToolBridge;
  /** 日记 / 自我进化 / 核心记忆 */
  public diary!: DiaryStore;
  public evolution!: EvolutionStore;
  public coreMemory!: CoreMemoryStore;
  public inner!: InnerLife;
  /** 每个会话最近 20 条消息（包含机器人没接的话），用于理解上下文 */
  private transcripts = new Map<string, TranscriptLine[]>();
  /** 复读附和记录：同一波「+1」只跟一次，避免机器人跟着刷屏 */
  private chorus = new Map<string, { sig: string; at: number }>();
  /** 每个会话一个串行队列：正在处理 + 待处理缓冲 */
  private queues = new Map<string, SessionQueueState>();
  /**
   * 彩蛋：大文豪模式 per-session 剩余回复条数计数器。
   * key = sessionKey，value = 还剩多少条要按 writer 风格回复；
   * 每条 writer 回复后自动 -1，归零就从 Map 里移除。
   */
  private writerMode = new Map<string, number>();
  /** 记忆整理缓冲：攒够几句再抽事实，避免单句丢上下文 */
  private memBatch = new Map<string, {
    lines: string[];
    scope: { userId?: string; agentId?: string };
    timer?: NodeJS.Timeout;
  }>();

  constructor(public config: BotConfig) {
    // 构造时就准备好知识库，保证控制台在 engine.start() 完成前也能读写
    this.knowledge = new KnowledgeBase(config);
  }
// ───────────────────────────────────────────────────────
// ╭─ ① 生命周期（初始化所有子模块 → 插件 → QQ 网关 → reminders → proactive）
// ───────────────────────────────────────────────────────

  async start() {
    logger.info('🐰 Rabbit Robot 启动中…');

    // 1. 初始化 Mem0 / 情绪状态机 / 内心生活
    this.mem0 = new Mem0Client(this.config);
    if (this.config.mem0.enabled && !getActiveEmbedderProvider(this.config)) {
      logger.warn('[engine] 已启用记忆但未配置 Embedding 模型，Mem0 不会工作；请到「配置 → Embedding」设置');
    }
    this.knowledge.setConfig(this.config);
    this.mood = new MoodStore(this.config);
    this.diary = new DiaryStore();
    this.evolution = new EvolutionStore();
    this.coreMemory = new CoreMemoryStore();
    this.inner = new InnerLife(this.config, {
      diary: this.diary,
      evolution: this.evolution,
      coreMemory: this.coreMemory,
      transcripts: () => this.transcripts,
    });
    this.groupDigest = new GroupDigest(
      this.groupStore,
      () => this.config,
      (key) => this.transcripts.get(key) ?? [],
      this.knowledge,
    );

    // 2. 选择适配器（注入 groupStore + mem0 + mood + 内心 + 知识库）
    this.adapter = this.config.mode === 'dsh'
      ? new DSHAdapter(this.config, this.groupStore)
      : new LocalLLMAdapter(this.config, this.groupStore, this.mem0, this.mood, this.inner, this.knowledge, this.mediaLibrary, this.plugins);
    logger.info(`[engine] run mode = ${this.config.mode}, adapter = ${this.adapter.name}`);

    // 3. 构造上下文
    this.ctx = {
      config: this.config,
      sendReply: async (reply) => {
        await this.sendReply(reply);
      },
      log: (level, msg, meta) => logger.log(level, msg, meta),
      // 插件直接调用模型（不经过人格对话）。主 provider 失败时自动换备用。
      complete: async (prompt, opts) => {
        const active = getActiveProvider(this.config);
        const list = [active, ...this.config.providers.filter((p) => p !== active && p.apiKey)];
        const messages = [
          ...(opts?.system ? [{ role: 'system' as const, content: opts.system }] : []),
          { role: 'user' as const, content: prompt },
        ];
        for (const p of list) {
          if (!p?.apiKey) continue;
          const model = p === active ? this.config.activeLLM.modelId || p.models[0]?.id : p.models[0]?.id;
          if (!model) continue;
          try {
            return await chat(p, {
              model,
              messages,
              temperature: opts?.temperature ?? 0.9,
              max_tokens: opts?.maxTokens ?? 300,
            });
          } catch (e) {
            logger.warn(`[ctx.complete] ${p.id ?? 'provider'} 失败: ${(e as Error).message}`);
          }
        }
        throw new Error('所有模型均不可用');
      },
      // 插件直接发二进制图片到 QQ（生图用）
      sendImageBuffer: async (channelId, buffer, fileName, opts) => {
        return this.qq.sendMediaBuffer(
          channelId,
          buffer,
          fileName,
          !!opts?.dm,
          opts?.replyMessageId,
          nextReplySeq(),
          1,
        );
      },
    };

    // 挂一个动态 getter：每次访问都返回当前已加载的插件列表
    Object.defineProperty(this.ctx, 'pluginsList', {
      get: () => this.plugins.list.map((p) => ({ id: p.id, name: p.name, description: p.description })),
      enumerable: true,
      configurable: true,
    });

    // 3.5 DSH 工具插件（只加载 tool 型插件）
    await this.loadDshTools();

    // 4. 加载插件
    const builtinDir = BUILTIN_PLUGIN_DIR;
    const externalDir = path.resolve(this.config.plugins.dir);
    await this.plugins.load(this.config.plugins.enable, this.ctx, builtinDir, externalDir);

    // 5. 连接 QQ 网关
    this.qq = new QQAdapter(
      this.config,
      { onMessage: (msg) => this.onMessage(msg) },
      (key, userId) => this.groupStore.get(key)?.nicknames[userId],
    );
    await this.qq.start();

    // 5.5 定时提醒调度（到点用大模型生成文案并主动发送）
    this.reminders.start({
      send: (target, content) => this.sendReply({ channelId: target, content }),
      generate: (r) => this.composeReminderText(r),
    });

    // 6. 主动搭话
    this.proactive = new ProactiveChatter(() => this.config, {
      send: (target, content) => this.sendReply({ channelId: target, content }),
      buildSystemPrompt: (key, transcript) => this.buildProactivePrompt(key, transcript),
    });
    this.proactive.start();
    this.inner.start();

    this.running = true;
    logger.info('✨ Rabbit Robot 就绪，等消息进来啦～');
  }

  /** 加载 / 重载 DSH 工具插件（只支持 tool 型） */
  private async loadDshTools() {
    this.dshTools?.dispose();
    this.dshTools = undefined;
    delete this.ctx.dshTools;

    const cfg = this.config.dshPlugins;
    if (!cfg?.enabled) return;

    const bridge = new DshToolBridge();
    await bridge.load(cfg.packages, path.resolve(cfg.dir));
    this.dshTools = bridge;
    this.ctx.dshTools = bridge;
    logger.info(`[engine] DSH 工具桥接已启用，共 ${bridge.toolInfos.length} 个工具`);
  }

  /** 给控制台展示的 DSH 工具状态 */
  dshToolStatus() {
    return {
      enabled: this.config.dshPlugins?.enabled ?? false,
      ...(this.dshTools?.status ?? { loaded: [], errors: {}, tools: [] }),
    };
  }

  async stop() {
    if (!this.running) return;
    this.running = false;
    // 退出前把没整理的记忆写掉，避免重启丢最后几句
    await this.flushAllMemory();
    this.reminders?.stop();
    this.proactive?.stop();
    this.inner?.stop();
    await this.plugins.destroyAll();
    await this.qq?.stop();
    logger.info('🛑 Rabbit Robot 已停止');
  }
// ───────────────────────────────────────────────────────
// ╭─ ② 配置热重载
// ───────────────────────────────────────────────────────

  async reloadConfig(next: BotConfig) {
    const prevQQ = { ...this.config.qq };
    this.config = next;
    // 机器人处于停止状态时只更新配置，不重新拉起定时/主动搭话/QQ 连接
    if (!this.running) {
      this.knowledge.setConfig(next);
      logger.info('[engine] 机器人处于停止状态，仅更新配置（点「启动」后生效）');
      return;
    }
    this.mem0 = new Mem0Client(next);
    this.knowledge.setConfig(next);
    this.mood?.setConfig(next);
    this.inner?.setConfig(next);
    await this.plugins.destroyAll();
    const builtinDir = BUILTIN_PLUGIN_DIR;
    const externalDir = path.resolve(next.plugins.dir);
    await this.plugins.load(next.plugins.enable, this.ctx, builtinDir, externalDir);
    await this.loadDshTools();

    this.adapter = next.mode === 'dsh'
      ? new DSHAdapter(next, this.groupStore)
      : new LocalLLMAdapter(next, this.groupStore, this.mem0, this.mood, this.inner, this.knowledge, this.mediaLibrary, this.plugins);

    this.proactive.stop();
    this.proactive.start();

    // QQ 凭证变了必须重连：运行中的连接还持有旧 AppID/Secret，
    // 否则会一直报 invalid appid or secret (code=100016)，直到重启进程
    const credsChanged =
      prevQQ.appId !== next.qq.appId ||
      prevQQ.appSecret !== next.qq.appSecret ||
      prevQQ.sandbox !== next.qq.sandbox;
    if (credsChanged) {
      logger.info('[engine] QQ 凭证已变更，重连网关…');
      try {
        await this.qq?.stop();
      } catch (e: any) {
        logger.warn(`[engine] 停止旧 QQ 连接失败: ${e?.message ?? e}`);
      }
      this.qq = new QQAdapter(
        next,
        { onMessage: (msg) => this.onMessage(msg) },
        (key, userId) => this.groupStore.get(key)?.nicknames[userId],
      );
      await this.qq.start();
    }

    logger.info(`[engine] 已热重载配置，当前模式: ${next.mode}`);
  }

  /** 主动搭话用的 System Prompt：人设 + 当前情绪 + 最近聊天 */
// ───────────────────────────────────────────────────────
// ╭─ ③ 主动搭话 prompt & 群资料 API（digest / sync / state）
// ───────────────────────────────────────────────────────
  private buildProactivePrompt(key: string, transcript: string): string {
    const profile = this.groupStore.get(key);
    const parts = [buildPersonaSystemPrompt(this.config, {
      personaOverride: profile?.personaOverride ?? null,
      emergentOverride: profile?.emergentPersonaOverride ?? null,
    })];
    const groupBlock = this.groupStore.compilePromptSection(key);
    const maxGroup = this.config.group?.maxBlockChars ?? 1500;
    if (groupBlock) parts.push(groupBlock.length > maxGroup ? groupBlock.slice(0, maxGroup - 15) + '\n…（群块太长已截断）' : groupBlock);
    const moodBlock = this.mood.compilePrompt(key);
    if (moodBlock) parts.push(moodBlock);
    parts.push(`# 最近群里的聊天\n${transcript}`);
    parts.push(`# 现在
群里已经安静了一会儿。你想主动说句话，就一到两句，像随手发的。
不要@任何人，不要总结上面的聊天，不要连续追问，不要说自己在主动找人聊天，也不要提"刚刚""之前"这种具体时间。`);
    return parts.join('\n\n');
  }

  /** 手动触发某个群的资料整理（控制台按钮用） */
  async digestGroup(key: string): Promise<boolean> {
    return this.groupDigest.run(key);
  }

  /** 从 QQ 拉取群成员列表，批量刷新主昵称与别名（控制台「从 QQ 同步」按钮用） */
  async syncGroupMembers(key: string): Promise<{ ok: boolean; count: number; error?: string }> {
    try {
      const members = await this.qq.fetchGroupMembers(key);
      let count = 0;
      for (const m of members) {
        if (!m.name) continue;
        this.groupStore.rememberMember(key, m.id, m.name);
        count++;
      }
      logger.info(`[engine] 同步群成员 ${key.slice(0, 8)}…：更新 ${count} 人`);
      return { ok: true, count };
    } catch (e: any) {
      const msg = String(e?.message ?? e);
      logger.warn(`[engine] 同步群成员失败: ${msg}`);
      return { ok: false, count: 0, error: msg };
    }
  }

  /** 机器人在群内的实时状态（控制台诊断用） */
  async getGroupState(key: string) {
    return this.qq.fetchBotState(key);
  }

  /**
   * 首次遇到某个群（或资料过期）时，从 QQ 拉官方群资料，自动补真实群名/分类/标签。
   * 异步执行、失败静默，绝不阻塞消息处理。12 小时内不重复拉。
   */
  private async ensureGroupInfo(key: string) {
    try {
      const p = this.groupStore.get(key);
      if (!p) return;
      if (Date.now() - (p.groupInfo?.updatedAt ?? 0) < 12 * 3600_000) return;
      const info = await this.qq.fetchGroupInfo(key);
      if (!info.name) return;
      const patch: any = { groupInfo: { ...info, updatedAt: Date.now() } };
      // 只在群名还是占位时覆盖，用户手改过的名字不动
      if (/^(QQ群|频道)\s/.test(p.name)) patch.name = info.name;
      this.groupStore.update(key, patch);
      logger.info(`[engine] 已同步群资料「${info.name}」，成员 ${info.memberNum} 人`);
    } catch (e: any) {
      logger.debug(`[engine] 拉群资料失败（非致命）: ${String(e?.message ?? e).slice(0, 120)}`);
    }
  }
// ───────────────────────────────────────────────────────
// ╭─ ④ 消息入口 onMessage —— transcripts → 记忆 → 插件 → 闸门 → 队列
// ───────────────────────────────────────────────────────

  private async onMessage(msg: ChatMessage) {
    const key = sessionKeyOf(msg);
    // 识图会把描述拼进 content，这里先记住「原消息是不是图片」，复读判定不能用它
    const hasImage = !!msg.images?.length;

    // ===== 1. 所有消息都 touch 群（记录活跃时间 + 自动建 profile） =====
    // QQ 群没有 guild_id，用 group_openid 作为群标识，否则群聊管理永远不会生效
    if (key) {
      // 群聊 / 频道 / 私聊都建一条会话档案，私聊用于管理称呼和关系印象
      const isDm = !msg.groupOpenid && !msg.guildId;
      this.groupStore.getOrCreate(
        key,
        isDm
          ? { name: msg.username || '私聊', kind: 'dm' }
          : msg.groupOpenid
            ? { name: `QQ群 ${msg.groupOpenid.slice(-6)}`, kind: 'group' }
            : { kind: 'group' },
      );
      // 自动补真实群名/群资料（不 await，绝不拖慢回复）
      if (msg.groupOpenid) void this.ensureGroupInfo(key);
      // 自动登记发言人：主昵称自动跟随 QQ 最新昵称，见过的名字都收进别名表
      // 群聊和私聊都登记发言人：私聊时这里就是"对方"，称呼/昵称同样适用
      if (msg.userId) {
        this.groupStore.rememberMember(key, msg.userId, msg.username);
      }
      // 历史会话可能没标 kind（早期私聊被当成群），收到私聊时立即纠正
      if (isDm && this.groupStore.get(key)?.kind !== 'dm') {
        this.groupStore.update(key, { kind: 'dm' });
      }
      // 别人 @ 谁，QQ 就告诉我们那个 openid 此刻被叫做什么 → 收进别名表（解决"不同人不同称呼"）
      if (msg.groupOpenid && msg.mentions?.length) {
        for (const m of msg.mentions) {
          this.groupStore.seeAlias(key, m.id, m.name);
        }
      }
    }

    // ===== 1.5 识图：把图片转成文字描述拼进正文 =====
    // 视觉 token 比文本贵，config.vision.enabled 才走视觉模型；
    // 关闭时只留一个占位，至少让模型知道"对方发过图"。
    if (msg.images?.length) {
      const v = this.config.vision;
      const visionOn = !!v?.enabled;
      const native = visionOn && v!.mode === 'native';
      const needCollect = this.config.media.enabled && this.config.media.stickers && this.config.media.autoCollect;

      if (native) {
        // 图片直传：原图交给 adapter 随主模型请求发出（最准），这里只补个占位文本
        if (!msg.content.trim()) msg.content = '（发了一张图片）';
        // 只在需要自动收集素材时，才额外走「本地哈希预检 → 模型判定 → 入库」
        if (needCollect && visionOn) {
          for (const img of msg.images) {
            if (!img.url) continue;
            const info = await this.fetchImageBuffer(img.url);
            if (!info) continue;
            // ① 先本地比哈希：库中已有同图 → 跳过模型判断
            const dup = await this.mediaLibrary.findDuplicateByBuffer(info.buf);
            if (dup) {
              logger.debug(`[media] 命中已有素材 ${dup.id}（本地哈希），跳过模型判断`);
              continue;
            }
            // ② 未命中 → 交给视觉模型判断类型（只收表情包）
            const r = await describeImageFromBuffer(this.config, img.url, info.buf, info.mime);
            if (!r || r.kind !== 'sticker') continue;
            await this.mediaLibrary.add(
              { buf: info.buf, ext: info.ext, description: r.desc, kind: r.kind, tags: r.tags, groupId: msg.groupOpenid, senderName: msg.username, source: 'vision-auto' },
              this.config.media,
            );
          }
        }
      } else {
        // 非 native：需要模型描述拼进消息正文。
        // 每张图流程：下载一次 → 本地 dHash 查重（命中则复用库里描述、不调模型）→ 未命中才交模型判断 → 表情包才入库
        const results: VisionResult[] = [];
        if (visionOn) {
          for (const img of msg.images) {
            if (!img.url) continue;
            const info = await this.fetchImageBuffer(img.url);
            if (!info) continue;
            // ① 先本地比哈希：库中已有同图 → 直接用已有描述，不再调视觉模型
            const dup = await this.mediaLibrary.findDuplicateByBuffer(info.buf);
            if (dup) {
              logger.debug(`[media] 命中已有素材 ${dup.id}（本地哈希），跳过模型调用`);
              results.push({ desc: dup.description, kind: dup.kind ?? 'sticker', tags: dup.tags ?? [] });
              continue;
            }
            // ② 未命中 → 交给视觉模型判断（类型 + 描述 + 标签）
            const r = await describeImageFromBuffer(this.config, img.url, info.buf, info.mime);
            if (!r) continue;
            results.push(r);
            // ③ 只收录表情包（kind=sticker），普通图片跳过不入库
            if (needCollect && r.kind === 'sticker') {
              await this.mediaLibrary.add(
                { buf: info.buf, ext: info.ext, description: r.desc, kind: r.kind, tags: r.tags, groupId: msg.groupOpenid, senderName: msg.username, source: 'vision-auto' },
                this.config.media,
              );
            }
          }
        }
        const block = results.length
          ? results.map((r, i) => `[图片${results.length > 1 ? i + 1 : ''}：${r.desc}]`).join(' ')
          : '（发了一张图片）';
        msg.content = `${msg.content} ${block}`.trim();
        msg.images = undefined; // 已消化，后续流程只看 content
      }
    }

    // 原始消息里有没有图片（识图占位后这个信息丢失，processSingleMessage 里复读判定要用）
    const hadImages = hasImage;

    // ===== 1.5 自我认知：@的是别的机器人就完全不响应 =====
    // 多机器人同群时，一条 @ 别人机器人的消息也会推到本机器人这里。
    // Adapter 层用官方 mentions[].is_you 判断「这条 @ 是不是给我的」：
    // mentionsOtherBot=true 且 atBot=false → 明确 @ 的是别的机器人。
    // 直接跳过，不进插件 dispatch、不进 replyGate、不让 LLM 瞎接话。
    if (msg.mentionsOtherBot && !msg.atBot) {
      logger.info(
        `[engine] 🙈 @的是别的机器人，跳过：${msg.username}: "${msg.content.slice(0, 60)}" ` +
          `(mentionedBotIds=${msg.mentionedBotIds?.join(',')})`,
      );
      return;
    }

    // ===== 1.6 日记命令：/read note [关键词]（日记只在聊天里看，控制台不直接展示） =====
    if (await this.handleDiaryCommand(msg)) return;

    // 情绪状态机：默默读空气（异步判定情绪，不阻塞回复）
    if (key) this.mood?.observe(key, msg);
    // 主动搭话：记录活跃时间和最近的聊天上下文
    this.proactive?.noteUserMessage(msg, key);

    // 每日统计：只算群/频道里真正 @ 到她的消息（私聊的 atBot 是内部标记，不计入）
    if (msg.atBot && (msg.groupOpenid || msg.guildId)) this.stats.incAt();

    // 最近群聊快照（不含当前这条），用于接话判定和回复上下文
    const recent = (key ? this.transcripts.get(key) : undefined) ?? [];
    if (key) {
      const line: TranscriptLine = {
        userId: msg.userId,
        username: msg.username,
        content: msg.content,
        at: msg.timestamp,
        hasImage,
      };
      this.transcripts.set(key, [...recent, line].slice(-20));
      // 群资料自动整理：累计到阈值后异步更新印象/黑话并归档
      this.groupDigest.observe(key);
    }

    // ===== 2. 被动阅读：所有消息都进记忆，按会话攒几句再一起整理 =====
    // 单句直接抽取容易丢上下文（前几句没进记忆，回头就召回不到），
    // 所以这里只入缓冲，攒够 8 句或静默 3 分钟再交给 Mem0 抽事实。
    // 被 @ 的消息另外还会由 adapter 存一对完整问答（质量更高）。
    this.noteUserForMemory(key, msg);

    // ===== 3. 插件优先（插件拦截了就不再走默认管线） =====
    // 跨 engine 去重：同一个群的插件响应（help/what-to-eat/hell-joke/生图 等）
    // 两个机器人都在监听同一群消息时，5 秒内只让一个触发。
    //
    // ⚠️ 之前的 bug：tryAcquire 在 dispatch 之前调用 → 抢到锁但插件全返回 null
    // （消息不是命令）时，锁依然被持有 → 同群后续消息被另一个进程白白挡掉。
    // 正确顺序：先 dispatch，只在插件真拦截成功时才标记锁。
    const hit = await this.plugins.dispatch(msg, this.ctx);
    if (hit) {
      // 锁必须精确到「这一条消息」：只按群加锁会让本机器人在窗口内挡掉自己后续的消息
      if (!tryAcquire(key, `plugin:${contentKey(msg.content)}`)) {
        // 极罕见竞态：另一个进程刚好也拦截了同一条命令 → 去重掉我们这一次
        logger.debug(`[engine] 插件拦截了消息，但跨进程去重锁被他人持有，本次跳过`);
        return;
      }
      return;
    }

    // ===== 4. 消息节奏控制 =====
    // 每个会话一个串行队列：模型慢消息多时自动合并，避免刷屏。
    const qcfg = this.config.reply?.queue;
    if (qcfg?.enabled && key) {
      this.enqueueMessage(key, msg, recent, hadImages);
    } else {
      // 未开启队列：直接处理（和旧行为一致）
      void this.processSingleMessage(msg, recent, key, hadImages);
    }
  }

  /**
   * 串行队列入口：把一条消息放进对应会话的队列，由后台 worker 串行执行。
   * 正在处理期间进来的消息会被缓冲；被 @ 的消息强制标记为"优先级高"，
   * 合并时一定保留完整内容。
   */
  private enqueueMessage(key: string, msg: ChatMessage, recent: TranscriptLine[], hadImages: boolean) {
    const state = this.queues.get(key) ?? {
      busy: false,
      pending: [],
      timer: null,
      lastFinish: 0,
    };
    this.queues.set(key, state);

    // 进缓冲。atBot 的消息标记为优先级，确保合并时不丢失
    state.pending.push({ msg, recent, urgent: !!msg.atBot, hadImages });

    if (state.busy) {
      logger.debug(`[queue] ${key.slice(0, 8)}… 正在处理，缓冲 +1（共 ${state.pending.length}）`);
      return;
    }
    // 立即开跑 worker
    void this.runQueueWorker(key);
  }

  /** 一个会话的队列 worker：串行处理 pending，跑不完就继续下一轮 */
  private async runQueueWorker(key: string) {
    const state = this.queues.get(key);
    if (!state) return;
    state.busy = true;
    try {
      while (state.pending.length > 0) {
        // 取走当前缓冲的所有消息
        const batch = state.pending.splice(0);

        if (batch.length === 1) {
          // 只有一条，直接处理
          await this.processSingleMessage(batch[0].msg, batch[0].recent, key, batch[0].hadImages);
        } else {
          // 多条 → 先等一个小窗口，看看还会不会再来（让消息批次更完整）
          const qcfg = this.config.reply?.queue;
          const waitMs = Math.min(qcfg?.mergeWindowMs ?? 0, 2000);
          if (waitMs > 0 && !batch.some((b) => b.urgent)) {
            await new Promise((r) => setTimeout(r, waitMs));
            // 这期间可能又进了新消息，合并
            const more = state.pending.splice(0);
            batch.push(...more);
          }

          // 超过 maxMergeCount 就分批：前 N 条合并，剩下的继续排队
          const maxN = qcfg?.maxMergeCount ?? 5;
          const head = batch.slice(0, maxN);
          const tail = batch.slice(maxN);
          state.pending.unshift(...tail);

          // 合成一条"多消息合并"的 ChatMessage
          const merged = this.mergeMessages(head, qcfg?.maxMergeChars ?? 800);
          logger.info(`[queue] ${key.slice(0, 8)}… 合并处理 ${head.length} 条消息`);
          // 合并消息的 hasImages = 任意一条有图片
          const mergedHasImages = head.some((b) => b.hadImages);
          await this.processSingleMessage(merged, head[head.length - 1].recent, key, mergedHasImages);
        }
        state.lastFinish = Date.now();
      }
    } finally {
      state.busy = false;
      // 队列为空就从 Map 里移除（防止内存泄漏；冷会话不会无限堆积）
      if (state.pending.length === 0) this.queues.delete(key);
    }
  }

  /** 把多条消息合成一条：用"[时间] 用户名：内容"拼起来，保留第一条的上下文元信息 */
  private mergeMessages(items: { msg: ChatMessage; urgent: boolean }[], maxChars: number): ChatMessage {
    if (items.length === 0) throw new Error('空 batch');
    const first = items[0].msg;

    const lines = items.map((it) => {
      const m = it.msg;
      const t = m.timestamp ? new Date(m.timestamp).toLocaleTimeString('zh-CN', { hour12: false }) : '';
      const sender = m.username || '匿名';
      const content = m.content.trim().replace(/\s+/g, ' ').slice(0, 200);
      return `${t} ${sender}：${content}`;
    });

    let mergedContent = lines.join('\n');
    if (mergedContent.length > maxChars) {
      // 保留最前面的（先到的上下文更重要），加上截断提示
      mergedContent = mergedContent.slice(0, maxChars - 40) + `\n…（后 ${items.length} 条合并，已截断）`;
    }

    // 合成消息的 atBot = 只要有一条被 @ 就算（确保重要消息不被漏掉）
    const anyAt = items.some((it) => it.msg.atBot || it.urgent);
    // ⚠️ 合并消息的 id 必须是 QQ 原始消息 id（用于被动回复的 msg_id）：
    // 之前写成 `${first.id}_merged_${Date.now()}`，QQ 会直接返回 40034024
    // 「请求参数 msg_id 无效或越权」，导致所有合并批次的回复全部发送失败。
    // 取批次里最新一条的 id：最不容易过期（msg_id 有 5 分钟有效期）。
    const last = items[items.length - 1].msg;

    return {
      ...first,
      id: last.id,
      content: mergedContent,
      atBot: anyAt,
      // images 保留第一张
      images: first.images,
      timestamp: last.timestamp,
    };
  }

  /**
   * 处理**一条**消息（或合并消息）的完整回复管线：闸门 → 复读 → should-reply → adapter.handle → sendReply。
   * 被队列和直接调用两条路径共用。
   */
// ───────────────────────────────────────────────────────
// ╭─ ⑤ 单条回复管线 —— 闸门 → 复读 → should-reply → adapter.handle → sendReply
// ───────────────────────────────────────────────────────
  private async processSingleMessage(msg: ChatMessage, recent: TranscriptLine[], key: string, hasImage: boolean) {
    // ===== 主动回复管线 =====
    //   - 被 @ 必回
    //   - 没被 @ → 先过闸门（关键词必回 / 潜水概率抽样），通过了才让 LLM 判定
    let willReply = msg.atBot;
    let replyReason = msg.atBot ? 'atBot' : '';

    // 群级人格覆盖（structured 的 personaOverride / emergent 的 emergentPersonaOverride）
    const profile = key ? this.groupStore.get(key) : undefined;
    const personaCtx = buildPersonaContext(this.config, {
      personaOverride: profile?.personaOverride ?? null,
      emergentOverride: profile?.emergentPersonaOverride ?? null,
    });

    const gate = msg.atBot ? null : replyGate(msg, this.config.reply, personaCtx as any);

    // ===== 群聊复读：不同的人紧接着说几乎一样的话（队形）→ 跟一句「+1」 =====
    // 别让模型对着同一句话挨个生成正经回复；同一波复读只跟一次，之后保持安静。
    // 只处理「正常聊天被概率漏掉」或「活跃模式」的情况；纯表情/太短/命令等硬跳过不跟风
    // 注意：plusOneReply 内部还有 per-engine 的 chorus 去重，这里再加跨 engine 去重
    if (gate && (gate.action === 'decide' || gate.reason.startsWith('lottery-miss'))) {
      let plus: string | null = null;
      // 窗口 30 秒：should-reply 的 LLM 判定可能耗时十几秒，
      // 两个进程处理同一条消息的时间差很容易超过 5 秒，窗口太短等于没锁
      // ⚠️ 锁 key 必须带上「这一条消息」的内容，只按群加锁会把自己的后续消息一起挡掉
      if (!tryAcquire(key, `repeat:${contentKey(msg.content)}`, 30_000)) {
        logger.debug(`[engine] 复读去重跳过（群内另一个机器人刚复读过）`);
      } else {
        plus = hasImage ? null : this.plusOneReply(key, msg, recent);
      }
      if (plus) {
        logger.info(`[engine] 复读 +1 ← ${msg.username}: "${msg.content.slice(0, 40)}"`);
        await this.sendReply({
          channelId: msg.groupOpenid || msg.channelId,
          content: plus,
          replyMessageId: msg.id,
          dm: false,
        });
        this.stats.incReply();
        this.proactive?.noteBotReply(key);
        return;
      }
    }

    if (!willReply && gate) {
      if (gate.action === 'reply') {
        willReply = true;
        replyReason = gate.reason;
      } else if (gate.action === 'skip') {
        logger.debug(`[engine] 闸门跳过 (${gate.reason}): "${msg.content.slice(0, 40)}"`);
      } else {
        const provider = getActiveProvider(this.config) ?? undefined;
        const decision = await shouldReplyLLM(
          provider,
          this.config.activeLLM.modelId,
          msg,
          personaCtx as any,
          recent,
          this.config.activeLLM.reasoningEffort || undefined,
        );
        if (decision.reply) {
          willReply = true;
          replyReason = decision.reason;
        } else {
          logger.debug(`[engine] 判定不接话 (${decision.reason}): "${msg.content.slice(0, 40)}"`);
        }
      }
    }

    if (!willReply) return;
    if (!replyReason) replyReason = 'atBot';

    // ===== 彩蛋：大文豪模式（仅 Gemini 模型） =====
    // 判断是不是 Gemini：原生 Gemini API（protocol=gemini-generate）或走 openai-compatible 中转站但 modelId 包含 gemini
    let writerMode = false;
    const wmcfg = this.config.reply?.writerMode;
    if (wmcfg?.enabled) {
      const triggerRe = new RegExp(wmcfg.trigger ?? '启动?大文豪模式|大文豪模式|文豪模式|进入大文豪');
      if (triggerRe.test(msg.content)) {
        const provider = getActiveProvider(this.config);
        const modelId = this.config.activeLLM.modelId;
        // 判断是不是 Gemini：原生 Gemini API（protocol=gemini-generate）
        // 或走 openai-compatible 中转站但模型名本身包含 gemini
        // ⚠️ 不用 provider.id 别名判断，那只是本地配置名，跟实际模型无关
        const isGemini = provider?.protocol === 'gemini-generate'
          || (modelId && /gemini/i.test(modelId));
        if (isGemini) {
          const n = Math.min(10, Math.max(1, wmcfg.replies ?? 2));
          this.writerMode.set(key, n);
          logger.info(`[writerMode] ✨ 触发！会话 ${key.slice(0, 8)}… 接下来 ${n} 条回复走大文豪风格（model=${modelId}）`);
        } else {
          logger.debug(`[writerMode] 触发词命中但当前模型不是 Gemini（model=${modelId}, protocol=${provider?.protocol}），忽略`);
        }
      }
      writerMode = (this.writerMode.get(key) ?? 0) > 0;
    }

    logger.info(`[engine] 接话 (${replyReason}${writerMode ? ' · 文豪' : ''}) ← ${msg.username}: "${msg.content.slice(0, 60)}"`);

    // 跨 engine 去重：同一个群的**同一条消息**，30 秒内只让一个机器人触发
    // 窗口必须大于 shouldReplyLLM 的耗时（实测 3~14 秒）——否则后处理完的那个
    // 进程会看到锁已过期，照样抢到，导致群里同一句话被两个机器人各回一遍
    // ⚠️ 锁 key 必须带上消息内容：只按群加锁会把自己 30 秒内的后续回复全部挡掉
    //   （表现为「没过多久就提示另一个机器人刚回复过」，其实另一个机器人根本没运行）
    // 如果消息里明确 @ 了本机器人（atBot=true），保留——两个机器人被同时 @ 时各自回复
    const isAtBot = msg.atBot || replyReason === 'atBot';
    if (!isAtBot && !tryAcquire(key, `reply:${contentKey(msg.content)}`, 30_000)) {
      logger.info(`[engine] 正常回复去重跳过（群内另一个机器人刚回复过同一条消息）`);
      return;
    }

    const reply = await this.adapter.handle(
      msg,
      this.buildMsgContext(msg, key),
      recent,
      { writerMode },
    );

    if (reply) {
      // 私聊走 C2C 接口；群/频道维持原逻辑
      reply.dm = !msg.groupOpenid && !msg.guildId;
      // 语音：被叫（@ / 私聊 / 昵称关键词）且抽中概率时才发，避免每条都吵
      reply.voice = this.shouldSpeak(msg, replyReason.startsWith('keyword'));
      await this.sendReply(reply);
      this.stats.incReply();
      this.proactive?.noteBotReply(key);
      // 内心生活：反思这轮对话，决定要不要写日记 / 进化草稿 / 核心记忆（异步，不阻塞）
      this.inner?.observeExchange(key || 'dm', msg, reply.content);

      // writerMode 计数器 -1（只有 adapter 真给出了回复才算数；should-reply 那条 writer 不算）
      if (writerMode) {
        const left = (this.writerMode.get(key) ?? 1) - 1;
        if (left <= 0) {
          this.writerMode.delete(key);
          logger.info(`[writerMode] ${key.slice(0, 8)}… 文豪模式结束，恢复正常`);
        } else {
          this.writerMode.set(key, left);
        }
      }
    }
  }

  /**
   * 检测群聊「复读」：上一条是别人说的、90 秒内、内容几乎一样 → 用「+1」附和。
   * 同一波复读只跟一次；短时间内也不反复刷「+1」。返回要发的内容，不构成复读返回 null。
   */
// ───────────────────────────────────────────────────────
// ╭─ ⑥ 群聊复读检测（队形附和 + chorus per-engine 去重）
// ───────────────────────────────────────────────────────
  private plusOneReply(key: string, msg: ChatMessage, recent: TranscriptLine[]): string | null {
    if (!key || (!msg.groupOpenid && !msg.guildId)) return null;
    const content = normalizeRepeat(msg.content);
    if (content.length < 4 || content.length > 60) return null;

    const now = msg.timestamp || Date.now();
    // 只看紧挨着的上一条（90 秒内）；同一个人自己重复不算复读，中间插了别的话也不再算
    const prev = [...recent].reverse().find((l) => now - l.at <= 90_000);
    if (!prev || prev.userId === msg.userId) return null;
    // 图片消息（含识图后的文字描述）不算复读，避免把两张图的描述当成同一句话
    if (prev.hasImage || /[\[［]图片|发了一张图片/.test(prev.content)) return null;
    if (!isRepeat(content, normalizeRepeat(prev.content))) return null;

    const last = this.chorus.get(key);
    if (last && (now - last.at < 45_000 || (last.sig === content && now - last.at < 180_000))) return null;
    this.chorus.set(key, { sig: content, at: now });

    // 「+1」就是直接把上一条复读一遍，不加任何后缀
    return prev.content.trim();
  }

  /**
   * 聊天里的日记命令：/read note [关键词]
   * 私聊默认可用；群里需要在 config.inner.readerIds 里登记 QQ openid。
   */
  private async handleDiaryCommand(msg: ChatMessage): Promise<boolean> {
    const m = /^\/read\s+note(?:\s+([\s\S]*))?$/i.exec(msg.content.trim());
    if (!m) return false;

    const target = msg.groupOpenid || msg.channelId;
    const reply = (content: string) =>
      this.sendReply({
        channelId: target,
        content,
        replyMessageId: msg.id,
        dm: !msg.groupOpenid && !msg.guildId,
      });

    const isPrivate = !msg.groupOpenid && !msg.guildId;
    const allowed = isPrivate || (this.config.inner?.readerIds ?? []).includes(msg.userId);
    if (!allowed) {
      await reply('这本日记是带锁的，只有主人能翻哦。');
      return true;
    }
    if (this.config.inner?.diary === false) {
      await reply('日记本现在锁起来了（功能没开）。');
      return true;
    }

    const q = (m[1] ?? '').trim();
    const entries = q ? this.diary.search(q, 3) : this.diary.list(3);
    if (!entries.length) {
      await reply(q ? `没找到和「${q}」有关的日记…` : '日记本还是空的，等遇到值得记的事才会写。');
      return true;
    }

    const body = entries
      .map((e) => {
        const day = new Date(e.at).toLocaleDateString('zh-CN');
        const lines = [`【${day}】${e.trigger}`];
        if (e.feeling) lines.push(`当时：${e.feeling}`);
        if (e.takeaway) lines.push(`→ ${e.takeaway}`);
        return lines.join('\n');
      })
      .join('\n\n');
    await reply(body);
    return true;
  }

  /** 把一条用户消息放进记忆缓冲（命令、空消息不进） */
// ───────────────────────────────────────────────────────
// ╭─ ⑦ 记忆管线 —— Mem0 只存用户消息，掐断"自我强化"循环
// ───────────────────────────────────────────────────────
  private noteUserForMemory(key: string, msg: ChatMessage) {
    if (!key || !this.mem0?.enabled || !this.config.mem0.autoStore) return;
    const text = msg.content.trim();
    if (!text || text.startsWith('/')) return;
    const line = (msg.groupOpenid ? `${msg.username}：` : '') + text.slice(0, 300);
    this.pushMemoryLine(key, line, msg.groupOpenid ? { agentId: key } : { userId: msg.userId });
  }

  private pushMemoryLine(key: string, line: string, scope: { userId?: string; agentId?: string }) {
    let batch = this.memBatch.get(key);
    if (!batch) {
      batch = { lines: [], scope };
      this.memBatch.set(key, batch);
    }
    batch.lines.push(line);
    if (batch.lines.length >= 8) {
      void this.flushMemory(key);
      return;
    }
    if (!batch.timer) {
      batch.timer = setTimeout(() => { void this.flushMemory(key); }, 3 * 60_000);
      batch.timer.unref?.();
    }
  }

  /** 把一个会话攒下的对话一起交给 Mem0 抽事实（批量比单句准得多） */
  private async flushMemory(key: string) {
    const batch = this.memBatch.get(key);
    if (!batch) return;
    this.memBatch.delete(key);
    if (batch.timer) clearTimeout(batch.timer);
    if (!batch.lines.length || !this.mem0) return;
    try {
      const n = await this.mem0.storeMessages(
        [{ role: 'user', content: batch.lines.join('\n') }],
        batch.scope,
      );
      if (n > 0) logger.debug(`[engine] 记忆整理完成 ${n} 条（${key.slice(0, 8)}…）`);
    } catch (e: any) {
      logger.warn('[engine] 记忆整理失败', e?.message ?? e);
    }
  }

  private async flushAllMemory() {
    const jobs = [...this.memBatch.keys()].map((k) => this.flushMemory(k));
    // 退出时别被记忆整理卡住太久
    await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, 3000))]);
  }

  /** 每条消息的上下文：在基础 ctx 上挂当前会话的定时提醒工具 */
// ───────────────────────────────────────────────────────
// ╭─ ⑧ LLM 上下文构建 —— BotContext / MemoryTool 注入
// ───────────────────────────────────────────────────────
  private buildMsgContext(msg: ChatMessage, key: string): BotContext {
    const target = msg.groupOpenid || msg.channelId;
    if (!key || !target) return this.ctx;
    const isDm = !msg.groupOpenid && !msg.guildId;
    const name = this.groupStore.get(key)?.name || (isDm ? '私聊' : msg.groupOpenid ? 'QQ 群' : '频道');
    const reminderTools = this.reminders.buildTools({
      key,
      target,
      name,
      userId: msg.userId,
      userName: msg.username,
    });
    const memTool = this.mem0?.enabled ? this.buildMemoryTool(msg, key) : null;
    const builtinTools = memTool
      ? {
          toolInfos: [...reminderTools.toolInfos, ...memTool.toolInfos],
          has: (n: string) => memTool.has(n) || reminderTools.has(n),
          call: (n: string, a: any) => (memTool.has(n) ? memTool.call(n, a) : reminderTools.call(n, a)),
        }
      : reminderTools;
    return { ...this.ctx, builtinTools };
  }

  /**
   * 记忆检索工具：让她在「你还记得…吗」时自己去库里翻，而不是只依赖自动注入的 top-5。
   * query 留空 → 按时间从最早翻，专门应付「更久远的事」。
   */
  private buildMemoryTool(msg: ChatMessage, key: string) {
    const scope = { userId: msg.userId, agentId: key || undefined };
    return {
      toolInfos: [
        {
          name: 'search_memory',
          description:
            '检索长期记忆库。对方问「你还记得…吗」「以前说过什么」「更早的事」，或需要回忆某个人/某件事时调用。' +
            'query 填人名、事件或关键词；想按时间翻更早的事就把 query 留空，会返回最早的记忆。',
          parameters: {
            type: 'object',
            properties: {
              query: { type: 'string', description: '检索关键词（人名/事件/地点）；留空表示按时间从最早翻' },
              limit: { type: 'number', description: '返回条数，默认 8，最多 20' },
            },
            required: [],
          },
        },
      ],
      has: (name: string) => name === 'search_memory',
      call: async (_name: string, args: any) => {
        const q = typeof args?.query === 'string' ? args.query : '';
        const limit = Number.isFinite(Number(args?.limit)) ? Number(args.limit) : 8;
        const rows = await this.mem0!.searchForTool(q, scope, limit);
        logger.info(`[mem0-tool] search_memory q="${q.slice(0, 30)}" → ${rows.length} 条`);
        if (!rows.length) return '没有检索到相关记忆。';
        return rows
          .map((r, i) => {
            const d = r.created_at ? new Date(r.created_at).toISOString().slice(0, 10) : '未知日期';
            return `${i + 1}. [${d}] ${r.memory}`;
          })
          .join('\n');
      },
    };
  }

  /** 到点提醒的文案：用当前人格生成，失败退回朴素文案 */
  private async composeReminderText(r: Reminder): Promise<string> {
    const fallback = `⏰ ${r.userName}，${r.content} 的时间到啦。`;
    const provider = getActiveProvider(this.config);
    const modelId = this.config.activeLLM.modelId || provider?.models[0]?.id;
    if (!provider?.apiKey || !modelId) return fallback;

    const profile = r.sessionKey ? this.groupStore.get(r.sessionKey) : undefined;
    const system = `${buildPersonaSystemPrompt(this.config, {
      personaOverride: profile?.personaOverride ?? null,
      emergentOverride: profile?.emergentPersonaOverride ?? null,
    })}

# 定时提醒
现在是 ${r.time}，你要提醒「${r.userName}」一件事：${r.content}。
只输出一到两句要发到群里的提醒，直接叫他的名字，语气符合你的人设。
不要解释，不要用引号、Markdown 或表情包占位符。`;

    try {
      const raw = await chat(provider, {
        model: modelId,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: `提醒他：${r.content}` },
        ],
        max_tokens: 80,
        temperature: 0.8,
      });
      return sanitizeReply(raw) || fallback;
    } catch (e: any) {
      logger.warn(`[reminders] 生成提醒文案失败，用兜底文案：${e?.message ?? e}`);
      return fallback;
    }
  }

  /** 今日已发语音计数（防刷屏；重启归零可接受） */
  private ttsSentToday = { day: '', count: 0 };

  private ttsQuotaLeft(): number {
    const t = this.config.tts;
    if (!t?.enabled) return 0;
    const day = new Date().toISOString().slice(0, 10);
    if (this.ttsSentToday.day !== day) this.ttsSentToday = { day, count: 0 };
    return Math.max(0, t.maxPerDay - this.ttsSentToday.count);
  }

  /** 是否给这条回复配语音：被叫 +（概率 或 对方明确要语音）+ 每日额度 */
// ───────────────────────────────────────────────────────
// ╭─ ⑨ 主动搭话（安静多久才开口 / 每天次数上限 / 是否被禁）
// ───────────────────────────────────────────────────────
  private shouldSpeak(msg: ChatMessage, byKeyword = false): boolean {
    const t = this.config.tts;
    if (!t?.enabled) return false;
    // 群里的“@”有时只是文本，QQ 不会发 GROUP_AT 事件；按昵称关键词叫到也算被叫
    const wantsVoice = /发.{0,4}语音|用语音|语音.{0,3}(说|回|发|念|唱)|说给我听|念给我听|想听你(说|唱)/.test(msg.content);
    if (!msg.atBot && !byKeyword && !wantsVoice) return false;
    if (this.ttsQuotaLeft() <= 0) return false;
    // 对方明确要语音时不抽概率，直接发，否则会出现“说给你听”却只有文字
    if (wantsVoice) return true;
    const p = Math.max(0, Math.min(1, t.probability ?? 0));
    return Math.random() < p;
  }

  /** 今日已发图计数（不再需要，移除） */
  // private mediaSentToday = { day: '', count: 0 };

  /** 下载一张群图片为 Buffer（每张图只下一次：后续本地哈希预检、模型识图、入库共用同一份 Buffer） */
  private async fetchImageBuffer(url: string): Promise<{ buf: Buffer; ext: string; mime: string } | null> {
    try {
      const target = url.startsWith('//') ? `https:${url}` : url;
      const res = await fetch(target, {
        headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) RabbitRobot/0.1' },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      if (!buf.length || buf.length > 5 * 1024 * 1024) return null;
      const mime = (res.headers.get('content-type') ?? 'image/jpeg').split(';')[0].trim() || 'image/jpeg';
      const ext = mime.includes('gif') ? 'gif' : mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
      return { buf, ext, mime };
    } catch {
      return null; // 下载失败跳过，不影响回复
    }
  }

  /** 媒体发送配额：只受 maxPerReply 单条回复上限约束，不再有每日总量限制 */
  private mediaQuotaLeft(): number {
    const m = this.config.media;
    if (!m.enabled) return 0;
    return 9999; // 无每日限制
  }
// ───────────────────────────────────────────────────────
// ╭─ ⑩ 统一发送管线 —— sendReply → TTS 合成 → 语音发失败降级文字 → 图片补发
// ───────────────────────────────────────────────────────

  private async sendReply(reply: BotReply): Promise<boolean> {
    // ===== 最后防线：发送层内容级跨进程去重 =====
    // 上面各条路径（插件 / 复读 / LLM 回复 / 提醒 / 主动搭话）都有各自的锁，
    // 但只要任何一条漏网（比如队列延迟、LLM 耗时差、将来新加路径），群里就会出现两条一样的话。
    // 这里以「群 + 归一化后的正文」为键，60 秒内只允许发送一次——
    // 不管上游是哪条路径、是哪个进程，同一句话在这个群里最多出现一次。
    // 私聊不参与（用户点名的单人会话，重复概率低且不该吞消息）。
    if (!reply.dm && reply.content) {
      const ck = contentKey(reply.content);
      if (!tryAcquire(reply.channelId, `send:${ck}`, 60_000)) {
        logger.info(`[engine] 发送层去重跳过（同内容 60 秒内已发过）: "${reply.content.slice(0, 30)}"`);
        return false;
      }
    }

    const mediaCfg = this.config.media;
    // 媒体能力关闭时不发图；开启时受「单条上限」约束（不再有每日总量限制）
    const maxImages = mediaCfg.enabled ? mediaCfg.maxPerReply : 0;
    // 先从正文里抽出图片标记（![描述](url) / [img:url] / [sticker:id]），剩下的纯文本照常分段
    const { text, images } = extractImages(reply.content, maxImages);
    // 不拆段：不管 structured 还是 emergent，一条回复就是一条消息
    // 早期 AstrBot 风格的分段回复（短文本按标点拆成多条连发）会让短回复看起来像重复，
    // 反而给用户造成"机器人在复读"的观感，统一单段发送
    const segments = text ? [text] : [];

    // 每段都带上 msg_id：QQ 群里不带 msg_id 会被当成主动消息，没权限会直接失败
    // ⚠️ msg_seq 必须全局递增：QQ 群消息的 raw.id 会复用（不同消息可能拿到同一个 id），
    // 如果每次都从 1 开始，用复用 id 回复时会撞上「该 msg_id 的 seq=1 已用过」→ 40054005，
    // 表现为语音永远发不出去、退回文字，或者同一句话被重发两条。
    const sendSegments = async (): Promise<boolean> => {
      for (let i = 0; i < segments.length; i++) {
        if (i > 0) await sleep(typingDelay(segments[i]));
        const seq = nextReplySeq();
        const ok = reply.dm
          ? await this.qq.sendPrivate(reply.channelId, segments[i], reply.replyMessageId, seq)
          : await this.qq.send(reply.channelId, segments[i], reply.replyMessageId, seq);
        if (!ok) return false;
      }
      return true;
    };

    // 解析图片 token：表情包从素材库拿本地 Buffer，远程图片（生图结果）也走二进制直传
    const resolveImage = async (token: string): Promise<{ buf?: Buffer; fileName?: string; stickerId: string }> => {
      // sticker 后面可以是素材 id，也可以是标签名（如 [sticker:开心]）：先按 id 找，找不到按标签挑一张
      const ref = token.startsWith('sticker:') ? token.slice(8) : '';
      if (ref) {
        const it = this.mediaLibrary.get(ref) ?? this.mediaLibrary.pickByTag(ref) ?? null;
        const local = it ? this.mediaLibrary.localBuffer(it) : null;
        return { buf: local?.data, fileName: local?.fileName, stickerId: it?.id ?? '' };
      }
      // 远程图片（生图 API 返回的 URL）：fetch 拿 Buffer 再二进制直传
      try {
        const res = await fetch(token, { signal: AbortSignal.timeout(8000) });
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          const ct = res.headers.get('content-type') ?? '';
          const ext = ct.includes('gif') ? 'gif' : ct.includes('png') ? 'png' : 'jpg';
          return { buf, fileName: `gen-${Date.now()}.${ext}`, stickerId: '' };
        }
      } catch { /* 远程图也拉不到就算了 */ }
      return { stickerId: '' };
    };

    const sendImages = async () => {
      for (let j = 0; j < images.length; j++) {
        await sleep(300);
        const { buf, fileName, stickerId } = await resolveImage(images[j]);
        if (!buf || !fileName) { logger.warn(`[media] 图片不可用，跳过: ${images[j].slice(0, 40)}`); continue; }
        if (buf.length > 5 * 1024 * 1024) { logger.warn(`[media] 图片超过 5MB，跳过`); continue; }
        try {
          // QQ 对同一个 replyMessageId 的第二次回复会报 40054005 去重（image-gen 插件同样处理），
          // 图片不传 replyMessageId，作为主动消息发
          const ok = await this.qq.sendMediaBuffer(
            reply.channelId,
            buf,
            fileName,
            !!reply.dm,
            undefined,
            nextReplySeq(),
            1,
          );
          if (!ok) continue;
          if (stickerId) this.mediaLibrary.markUsed(stickerId);
          logger.info(`[media] 已发送${stickerId ? `表情包 ${stickerId}` : '图片'}（二进制 ${Math.round(buf.length / 1024)}KB）`);
        } catch (e: any) {
          logger.warn(`[media] 发图失败（跳过）：${e?.message ?? e}`);
        }
      }
    };

    // 先合成语音：成功就只发语音，不再发文字（图片仍照常发）
    // 超过 maxChars 的回复语音会念不全，这种情况直接发文字，避免内容丢失
    const speakText = text ? cleanForSpeech(text) : '';
    const tooLong = !!speakText && speakText.length > this.config.tts.maxChars;
    if (tooLong) logger.info(`[tts] 回复 ${speakText.length} 字，超过上限 ${this.config.tts.maxChars}，改发文字`);
    let audio: Awaited<ReturnType<typeof synthesize>> = null;
    if (reply.voice && speakText && !tooLong && this.ttsQuotaLeft() > 0) {
      const t0 = Date.now();
      logger.info(`[tts] 合成中… ${speakText.length} 字（engine=${this.config.tts.engine}）`);
      audio = await synthesize(text, this.config.tts, this.config.providers);
      logger.info(`[tts] 合成${audio ? '完成' : '失败'} ${Date.now() - t0}ms`);
    }
    if (audio) {
      if (images.length) await sendImages();
      const ok = await this.qq.sendVoice(
        reply.channelId,
        audio.data,
        audio.fileName,
        !!reply.dm,
        reply.replyMessageId,
        nextReplySeq(),
      );
      if (ok) {
        this.ttsSentToday.count++;
        logger.info(`[tts] 已发送语音 ${Math.round(audio.data.length / 1024)}KB（跳过文字）`);
        return true;
      }
      // 语音没发出去时退回文字，避免这条回复彻底消失
      logger.warn('[tts] 语音发送失败，改发文字');
      return await sendSegments();
    }

    // 没有语音：正常发文字、再补图片（二进制直传做不了 Markdown 图文合并，因为 QQ Markdown 需要公网 URL）
    const allOk = await sendSegments();
    if (allOk && images.length) await sendImages();
    return allOk;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * 被动回复序号（msg_seq）全局自增。
 *
 * QQ 群消息的 raw.id 在机器人视角下会复用——不同消息可能拿到同一个 id。
 * 如果用固定 seq（每段都从 1 开始），一旦复用的 id 撞上之前的 seq，QQ 会返回
 * 40054005「消息被去重」，表现为语音发不出去、被迫退回文字，甚至重复发送。
 * 这里保证每个进程内每次发送都拿到一个不同的序号（1~90 循环），
 * 同一个 msg_id 下的多次回复也永远不会重复。
 */
let replySeqCounter = 0;
function nextReplySeq(): number {
  replySeqCounter = (replySeqCounter % 90) + 1;
  return replySeqCounter;
}

/**
 * 远程图片是否超过 QQ 二进制直传的 5MB 上限。
 * 用 HEAD 探 Content-Length；探测失败或拿不到长度时放行，交给 QQ 侧校验。
 */
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
async function isImageTooLarge(url: string): Promise<boolean> {
  try {
    const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
    const len = Number(r.headers.get('content-length') ?? 0);
    return len > MAX_IMAGE_BYTES;
  } catch {
    return false;
  }
}

/**
 * 从回复正文中抽出图片标记：
 *   ![描述](https://...png) 或 [img:https://...png] 或 [sticker:素材id或标签名]
 * 返回去掉标记后的纯文本，以及待发送的 token 列表（受 max 限制）。
 * max=0 时只清理标记、不发送——用于「媒体能力关闭」。
 */
function extractImages(content: string, max: number): { text: string; images: string[] } {
  const images: string[] = [];
  const re = /!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)|\[img:\s*(https?:\/\/[^\s\]]+)\]|\[sticker:\s*([^\s\]]+)\]/gi;
  const text = content
    .replace(re, (_m, a: string, b: string, c: string) => {
      if (max > 0 && images.length < max) {
        const token = c ? `sticker:${c}` : a || b;
        if (token && !images.includes(token)) images.push(token);
      }
      return '';
    })
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return { text, images };
}

/** 短文本按句末标点切分；长文本不分段，避免刷屏 */
function segmentReply(content: string): string[] {
  const text = content.trim();
  if (!text) return [];
  if (text.length > 160) return [text];

  const parts = (text.match(/.*?[。？！~…!?]+|.+$/gs) ?? [])
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length <= 1) return [text];
  if (parts.length > 4) return [parts.slice(0, 3).join(''), parts.slice(3).join('')].filter(Boolean);
  return parts;
}

/** 按字数模拟打字耗时，350~1800ms */
function typingDelay(segment: string): number {
  return Math.min(1800, 350 + segment.length * 45 + Math.random() * 300);
}

/** 复读检测前先归一化：去掉空白、标点、符号和表情，统一大小写 */
function normalizeRepeat(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}\p{Extended_Pictographic}]/gu, '')
    .slice(0, 80);
}

/** 两句话是否算「同一句」：完全一致，或短的那句被长的那句包含且长度接近 */
function isRepeat(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 4 && long.includes(short) && short.length / long.length >= 0.7;
}

/** 一个会话的串行队列状态 */
interface SessionQueueState {
  busy: boolean;
  pending: {
    msg: ChatMessage;
    recent: TranscriptLine[];
    urgent: boolean;
    hadImages: boolean;
  }[];
  timer: NodeJS.Timeout | null;
  lastFinish: number;
}
