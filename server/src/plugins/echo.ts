import type { BotContext, BotReply, NewBotPlugin } from '../types.js';

/** 极简 Echo：@机器人 + echo <文字> => 原封不动回你 */
const plugin: NewBotPlugin = {
  id: 'echo',
  name: 'Echo',
  description: '调试用：echo <文字> 原样返回',
  async setup() {},
  async onMessage(msg, ctx) {
    const m = msg.content.match(/^echo\s+(.+)$/i);
    if (m) {
      const reply: BotReply = { channelId: msg.channelId, content: m[1], replyMessageId: msg.id };
      await ctx.sendReply(reply);
      return reply;
    }
    return null;
  },
};

export default plugin;
export { plugin };
