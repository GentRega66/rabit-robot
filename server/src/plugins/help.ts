import type { NewBotPlugin } from '../types.js';

/** 帮助指令：help 或 菜单 列出已加载插件 */
const plugin: NewBotPlugin = {
  id: 'help',
  name: '帮助菜单',
  description: '输入 help / 菜单 查看机器人已加载的插件',
  async setup() {},
  async onMessage(msg, ctx) {
    if (!/^(help|菜单|帮助)$/i.test(msg.content.trim())) return null;
    // 从 ctx 拿不到插件列表，这里给出固定提示；真实场景可以把 pluginManager 注入 ctx
    const text = [
      '🌸 当前 Rabbit Robot 插件列表 🌸',
      '─────────────────────',
      '• echo    — echo <文字> 原样返回',
      '• help    — 本菜单',
      '─────────────────────',
      '模式: ' + ctx.config.mode,
      '模型: ' + (ctx.config.mode === 'local'
        ? `${ctx.config.activeLLM.providerId}/${ctx.config.activeLLM.modelId}`
        : 'DSH 侧负责'),
    ].join('\n');
    await ctx.sendReply({ channelId: msg.channelId, content: text, replyMessageId: msg.id });
    return true;
  },
};

export default plugin;
export { plugin };
