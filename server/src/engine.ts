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
import { GroupDigest } from './group-digest.js';
import { Mem0Client } from './mem0-client.js';
import { MoodStore } from './mood.js';
import { ProactiveChatter } from './proactive.js';
import { compilePersona } from './persona-compiler.js';
import { shouldReplyLLM, replyGate } from './should-reply.js';
import { describeImages } from './vision.js';
import { getActiveProvider, getActiveEmbedderProvider } from './config.js';
import { BUILTIN_PLUGIN_DIR } from './paths.js';
import { DshToolBridge } from './dsh-bridge.js';
import { DiaryStore } from './diary.js';
import { EvolutionStore } from './evolution.js';
import { CoreMemoryStore } from './core-memory.js';
import { InnerLife } from './inner-life.js';
import { StatsStore } from './stats.js';
import { KnowledgeBase } from './knowledge.js';
import { logger } from './logger.js';

/**
 * Rabbit Robot 核心引擎：
 *   QQ 网关 → 消息分发 → 插件 → (群配置 + Mem0 + 适配器) → 回复 → 异步存 Mem0
 */
export class NewBotEngine {
  private qq!: QQAdapter;
  public plugins = new PluginManager();
  private adapter!: ChatAdapter;
  private ctx!: BotContext;
  public groupStore = new GroupStore();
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
  /** 记忆整理缓冲：攒够几句再抽事实，避免单句丢上下文 */
  private memBatch = new Map<string, {
    lines: string[];
    scope: { userId?: string; agentId?: string };
    timer?: NodeJS.Timeout;
  }>();

  constructor(private config: BotConfig) {
    // 构造时就准备好知识库，保证控制台在 engine.start() 完成前也能读写
    this.knowledge = new KnowledgeBase(config);
  }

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
    this.coreMemory = new CoreMemoryStore(this.config.inner?.maxCoreMemories ?? 200);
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
      : new LocalLLMAdapter(this.config, this.groupStore, this.mem0, this.mood, this.inner, this.knowledge);
    logger.info(`[engine] run mode = ${this.config.mode}, adapter = ${this.adapter.name}`);

    // 3. 构造上下文
    this.ctx = {
      config: this.config,
      sendReply: async (reply) => {
        await this.sendReply(reply);
      },
      log: (level, msg, meta) => logger.log(level, msg, meta),
    };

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
    // 退出前把没整理的记忆写掉，避免重启丢最后几句
    await this.flushAllMemory();
    this.reminders?.stop();
    this.proactive?.stop();
    this.inner?.stop();
    await this.plugins.destroyAll();
    await this.qq?.stop();
    logger.info('🛑 Rabbit Robot 已停止');
  }

  async reloadConfig(next: BotConfig) {
    this.config = next;
    this.mem0 = new Mem0Client(next);
    this.knowledge.setConfig(next);
    this.mood.setConfig(next);
    this.inner?.setConfig(next);
    await this.plugins.destroyAll();
    const builtinDir = BUILTIN_PLUGIN_DIR;
    const externalDir = path.resolve(next.plugins.dir);
    await this.plugins.load(next.plugins.enable, this.ctx, builtinDir, externalDir);
    await this.loadDshTools();

    this.adapter = next.mode === 'dsh'
      ? new DSHAdapter(next, this.groupStore)
      : new LocalLLMAdapter(next, this.groupStore, this.mem0, this.mood, this.inner, this.knowledge);

    this.proactive.stop();
    this.proactive.start();
    logger.info(`[engine] 已热重载配置，当前模式: ${next.mode}`);
  }

  /** 主动搭话用的 System Prompt：人设 + 当前情绪 + 最近聊天 */
  private buildProactivePrompt(key: string, transcript: string): string {
    const parts = [compilePersona(this.config.persona)];
    const groupBlock = this.groupStore.compilePromptSection(key);
    if (groupBlock) parts.push(groupBlock);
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

  private async onMessage(msg: ChatMessage) {
    const key = sessionKeyOf(msg);

    // ===== 1. 所有消息都 touch 群（记录活跃时间 + 自动建 profile） =====
    // QQ 群没有 guild_id，用 group_openid 作为群标识，否则群聊管理永远不会生效
    if (key) {
      this.groupStore.getOrCreate(key, msg.groupOpenid ? { name: `QQ群 ${msg.groupOpenid.slice(-6)}` } : undefined);
      // 自动登记发言人，生成可编辑的昵称条目（已有则不覆盖）
      if (msg.groupOpenid && msg.userId) {
        this.groupStore.rememberMember(key, msg.userId, msg.username);
      }
    }

    // ===== 1.5 识图：把图片转成文字描述拼进正文 =====
    // 视觉 token 比文本贵，config.vision.enabled 才走视觉模型；
    // 关闭时只留一个占位，至少让模型知道"对方发过图"。
    if (msg.images?.length) {
      const v = this.config.vision;
      if (v?.enabled && v.mode === 'native') {
        // 图片直传：原图交给 adapter 随主模型请求发出（最准），这里只补个占位文本
        if (!msg.content.trim()) msg.content = '（发了一张图片）';
      } else {
        const descs = await describeImages(this.config, msg.images);
        const block = descs.length
          ? descs.map((d, i) => `[图片${descs.length > 1 ? i + 1 : ''}：${d}]`).join(' ')
          : '（发了一张图片）';
        msg.content = `${msg.content} ${block}`.trim();
        msg.images = undefined; // 已消化，后续流程只看 content
      }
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
    const hit = await this.plugins.dispatch(msg, this.ctx);
    if (hit) return;

    // ===== 4. 主动回复 =====
    //   - 被 @ 必回
    //   - 没被 @ → 先过闸门（关键词必回 / 潜水概率抽样），通过了才让 LLM 判定
    let willReply = msg.atBot;
    let replyReason = msg.atBot ? 'atBot' : '';

    if (!willReply) {
      const gate = replyGate(msg, this.config.reply, this.config.persona);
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
          this.config.persona,
          recent,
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

    logger.info(`[engine] 接话 (${replyReason}) ← ${msg.username}: "${msg.content.slice(0, 60)}"`);
    const reply = await this.adapter.handle(msg, this.buildMsgContext(msg, key), recent);
    if (reply) {
      await this.sendReply(reply);
      this.stats.incReply();
      this.proactive?.noteBotReply(key);
      this.noteBotForMemory(key, reply.content);
      // 内心生活：反思这轮对话，决定要不要写日记 / 进化草稿 / 核心记忆（异步，不阻塞）
      this.inner?.observeExchange(key || 'dm', msg, reply.content);
    }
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
      this.sendReply({ channelId: target, content, replyMessageId: msg.id });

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
  private noteUserForMemory(key: string, msg: ChatMessage) {
    if (!key || !this.mem0?.enabled || !this.config.mem0.autoStore) return;
    const text = msg.content.trim();
    if (!text || text.startsWith('/')) return;
    const line = (msg.groupOpenid ? `${msg.username}：` : '') + text.slice(0, 300);
    this.pushMemoryLine(key, line, msg.groupOpenid ? { agentId: key } : { userId: msg.userId });
  }

  /** 她自己说的话也入缓冲，这样"她说过什么"也能被整理出来 */
  private noteBotForMemory(key: string, reply: string) {
    if (!key || !this.mem0?.enabled || !this.config.mem0.autoStore) return;
    const batch = this.memBatch.get(key);
    if (!batch) return;
    const text = reply.trim();
    if (text) this.pushMemoryLine(key, `她：${text.slice(0, 300)}`, batch.scope);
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
  private buildMsgContext(msg: ChatMessage, key: string): BotContext {
    const target = msg.groupOpenid || msg.channelId;
    if (!key || !target) return this.ctx;
    const name = this.groupStore.get(key)?.name || (msg.groupOpenid ? 'QQ 群' : '频道');
    return {
      ...this.ctx,
      builtinTools: this.reminders.buildTools({
        key,
        target,
        name,
        userId: msg.userId,
        userName: msg.username,
      }),
    };
  }

  /** 到点提醒的文案：用当前人格生成，失败退回朴素文案 */
  private async composeReminderText(r: Reminder): Promise<string> {
    const fallback = `⏰ ${r.userName}，${r.content} 的时间到啦。`;
    const provider = getActiveProvider(this.config);
    const modelId = this.config.activeLLM.modelId || provider?.models[0]?.id;
    if (!provider?.apiKey || !modelId) return fallback;

    const persona = this.config.persona;
    const system = `${compilePersona(persona)}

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

  private async sendReply(reply: BotReply): Promise<boolean> {
    // 参考 AstrBot 的分段回复：按句末标点拆成几条，带打字延迟地连着发，更像真人
    const segments = segmentReply(reply.content);
    let allOk = true;
    for (let i = 0; i < segments.length; i++) {
      if (i > 0) await sleep(typingDelay(segments[i]));
      // 每段都带上 msg_id：QQ 群里不带 msg_id 会被当成主动消息，没权限会直接失败
      // msg_seq 必须逐段递增，否则 QQ 会以「消息被去重」拒掉第 2 段之后的内容
      const ok = await this.qq.send(reply.channelId, segments[i], reply.replyMessageId, i + 1);
      if (!ok) {
        allOk = false;
        break;
      }
    }
    return allOk;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
