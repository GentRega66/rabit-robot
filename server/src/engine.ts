import path from 'node:path';
import type { BotConfig, BotContext, BotReply, ChatAdapter, ChatMessage } from './types.js';
import { QQAdapter } from './qq-adapter.js';
import { PluginManager } from './plugin-manager.js';
import { DSHAdapter, LocalLLMAdapter } from './adapters.js';
import { GroupStore } from './group-store.js';
import { Mem0Client } from './mem0-client.js';
import { shouldReplyLLM } from './should-reply.js';
import { getActiveProvider } from './config.js';
import { logger } from './logger.js';

/**
 * NewBot 核心引擎：
 *   QQ 网关 → 消息分发 → 插件 → (群配置 + Mem0 + 适配器) → 回复 → 异步存 Mem0
 */
export class NewBotEngine {
  private qq!: QQAdapter;
  public plugins = new PluginManager();
  private adapter!: ChatAdapter;
  private ctx!: BotContext;
  public groupStore = new GroupStore();
  public mem0!: Mem0Client;

  constructor(private config: BotConfig) {}

  async start() {
    logger.info('🐰 New Bot 启动中…');

    // 1. 初始化 Mem0
    this.mem0 = new Mem0Client(this.config);

    // 2. 选择适配器（注入 groupStore + mem0）
    this.adapter = this.config.mode === 'dsh'
      ? new DSHAdapter(this.config, this.groupStore)
      : new LocalLLMAdapter(this.config, this.groupStore, this.mem0);
    logger.info(`[engine] run mode = ${this.config.mode}, adapter = ${this.adapter.name}`);

    // 3. 构造上下文
    this.ctx = {
      config: this.config,
      sendReply: (reply) => this.sendReply(reply),
      log: (level, msg, meta) => logger.log(level, msg, meta),
    };

    // 4. 加载插件
    const builtinDir = path.resolve('src/plugins');
    const externalDir = path.resolve(this.config.plugins.dir);
    await this.plugins.load(this.config.plugins.enable, this.ctx, builtinDir, externalDir);

    // 5. 连接 QQ 网关
    this.qq = new QQAdapter(this.config, { onMessage: (msg) => this.onMessage(msg) });
    await this.qq.start();

    logger.info('✨ New Bot 就绪，等消息进来啦～');
  }

  async stop() {
    await this.plugins.destroyAll();
    await this.qq?.stop();
    logger.info('🛑 New Bot 已停止');
  }

  async reloadConfig(next: BotConfig) {
    this.config = next;
    this.mem0 = new Mem0Client(next);
    await this.plugins.destroyAll();
    const builtinDir = path.resolve('src/plugins');
    const externalDir = path.resolve(next.plugins.dir);
    await this.plugins.load(next.plugins.enable, this.ctx, builtinDir, externalDir);

    this.adapter = next.mode === 'dsh'
      ? new DSHAdapter(next, this.groupStore)
      : new LocalLLMAdapter(next, this.groupStore, this.mem0);
    logger.info(`[engine] 已热重载配置，当前模式: ${next.mode}`);
  }

  private async onMessage(msg: ChatMessage) {
    // ===== 1. 所有消息都 touch 群（记录活跃时间 + 自动建 profile） =====
    if (msg.guildId) this.groupStore.getOrCreate(msg.guildId);

    // ===== 2. 被动阅读：不被 @ 的消息也进 Mem0 =====
    // 机器人虽然只在被 @ 时说话，但默默"看"到群里所有对话，抽事实建长期记忆
    // 被 @ 的消息留给 adapter 存完整 user+assistant 对话对（质量更高）
    if (!msg.atBot && this.mem0?.enabled && this.config.mem0.autoStore) {
      void this.mem0.storeMessages(
        [{ role: 'user', content: msg.content }],
        { userId: msg.userId, agentId: msg.guildId || undefined },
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
    const reply = await this.adapter.handle(msg, this.ctx);
    if (reply) await this.sendReply(reply);
  }

  private async sendReply(reply: BotReply) {
    await this.qq.send(reply.channelId, reply.content, reply.replyMessageId);
  }
}
