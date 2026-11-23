import type { NewBotPlugin } from '../types.js';

/** 天气（示例占位）：weather <城市> — 真实接入时替换为你自己的天气 API */
const plugin: NewBotPlugin = {
  id: 'weather',
  name: '天气查询',
  description: 'weather <城市> 查询天气（示例，需自行接入 API）',
  async setup() {},
  async onMessage(msg, ctx) {
    const m = msg.content.match(/^weather\s+(.+)$/i);
    if (!m) return null;
    const city = m[1].trim();
    await ctx.sendReply({
      channelId: msg.channelId,
      content: `🌤️ [示例] ${city} 今天 22°C 晴，记得自己接入真实天气 API 哦 (｡•̀ᴗ-)✧`,
      replyMessageId: msg.id,
    });
    return true;
  },
};

export default plugin;
export { plugin };
