import path from 'node:path';
import type { BotConfig, BotContext, BotReply, ChatAdapter, ChatMessage, TranscriptLine } from './types.js';
import { sessionKeyOf } from './types.js';
import { QQAdapter } from './qq-adapter.js';
import { PluginManager } from './plugin-manager.js';
import { DSHAdapter, LocalLLMAdapter } from './adapters.js';
import { GroupStore } from './group-store.js';
import { GroupDigest } from './group-digest.js';
import { Mem0Client } from './mem0-client.js';
import { MoodStore } from './mood.js';
import { ProactiveChatter } from './proactive.js';
import { compilePersona } from './persona-compiler.js';
import { shouldReplyLLM } from './should-reply.js';
import { getActiveProvider } from './config.js';
import { BUILTIN_PLUGIN_DIR } from './paths.js';
import { DshToolBridge } from './dsh-bridge.js';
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
  public mem0!: Mem0Client;
  public mood!: MoodStore;
  private proactive!: ProactiveChatter;
  /** 群资料自动整理（印象 / 黑话） */
  private groupDigest!: GroupDigest;
  /** DeepSeek Harness 工具插件桥接 */
  public dshTools?: DshToolBridge;
  /** 每个会话最近 20 条消息（包含机器人没接的话），用于理解上下文 */
  private transcripts = new Map<string, TranscriptLine[]>();

  constructor(private config: BotConfig) {}

  async start() {
    logger.info('🐰 Rabbit Robot 启动中…');

    // 1. 初始化 Mem0 / 情绪状态机
    this.mem0 = new Mem0Client(this.config);
    this.mood = new MoodStore(this.config);
    this.groupDigest = new GroupDigest(
      this.groupStore,
      () => this.config,
      (key) => this.transcripts.get(key) ?? [],
    );

    // 2. 选择适配器（注入 groupStore + mem0 + mood）
    this.adapter = this.config.mode === 'dsh'
      ? new DSHAdapter(this.config, this.groupStore)
      : new LocalLLMAdapter(this.config, this.groupStore, this.mem0, this.mood);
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

    // 6. 主动搭话
    this.proactive = new ProactiveChatter(() => this.config, {
      send: (target, content) => this.sendReply({ channelId: target, content }),
      buildSystemPrompt: (key, transcript) => this.buildProactivePrompt(key, transcript),
    });
    this.proactive.start();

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
    this.proactive?.stop();
    await this.plugins.destroyAll();
    await this.qq?.stop();
    logger.info('🛑 Rabbit Robot 已停止');
  }

  async reloadConfig(next: BotConfig) {
    this.config = next;
    this.mem0 = new Mem0Client(next);
    this.mood.setConfig(next);
    await this.plugins.destroyAll();
    const builtinDir = BUILTIN_PLUGIN_DIR;
    const externalDir = path.resolve(next.plugins.dir);
    await this.plugins.load(next.plugins.enable, this.ctx, builtinDir, externalDir);
    await this.loadDshTools();

    this.adapter = next.mode === 'dsh'
      ? new DSHAdapter(next, this.groupStore)
      : new LocalLLMAdapter(next, this.groupStore, this.mem0, this.mood);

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

    // 情绪状态机：默默读空气（异步判定情绪，不阻塞回复）
    if (key) this.mood?.observe(key, msg);
    // 主动搭话：记录活跃时间和最近的聊天上下文
    this.proactive?.noteUserMessage(msg, key);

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

    // ===== 2. 被动阅读：不被 @ 的消息也进 Mem0 =====
    // 机器人虽然只在被 @ 时说话，但默默"看"到群里所有对话，抽事实建长期记忆
    // 被 @ 的消息留给 adapter 存完整 user+assistant 对话对（质量更高）
    if (!msg.atBot && this.mem0?.enabled && this.config.mem0.autoStore) {
      const content = msg.groupOpenid ? `${msg.username}：${msg.content}` : msg.content;
      void this.mem0.storeMessages(
        [{ role: 'user', content }],
        { userId: msg.userId, agentId: msg.groupOpenid ? key : msg.guildId || undefined },
      );
    }

    // ===== 3. 插件优先（插件拦截了就不再走默认管线） =====
    const hit = await this.plugins.dispatch(msg, this.ctx);
    if (hit) return;

    // ===== 4. 主动回复 =====
    //   - 被 @ 必回
    //   - 没被 @ → 让 LLM 判断要不要接（硬跳过 + LLM 极简判定，只输出 REPLY/SKIP）
    let willReply = msg.atBot;
    let replyReason = msg.atBot ? 'atBot' : '';

    if (!willReply) {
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

    if (!willReply) return;
    if (!replyReason) replyReason = 'atBot';

    logger.info(`[engine] 接话 (${replyReason}) ← ${msg.username}: "${msg.content.slice(0, 60)}"`);
    const reply = await this.adapter.handle(msg, this.ctx, recent);
    if (reply) {
      await this.sendReply(reply);
      this.proactive?.noteBotReply(key);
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
