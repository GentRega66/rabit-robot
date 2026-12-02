import type { BotReply, NewBotPlugin } from '../types.js';

/**
 * 地狱笑话插件：开启后
 * 1) 群友要求讲地狱笑话时，直接调用模型现编（不消耗固定段子库）
 * 2) 能听懂群友的地狱笑话，点出梗和笑点
 * 尺度偏重口，但保留基本底线（不针对群友、不碰近期真实灾难等）
 */
const JOKE_PROMPT = `你是群聊里的黑色幽默段子手。请现写一个中文地狱笑话。
要求：
- 2~3 句，短、有反转、有笑点。
- 可以偏重口：历史人物与历史事件（例如「路易十六最讨厌前方一百米请掉头」这类）、经典地狱梗、谐音、双关、自嘲、荒诞反差都可以。
- 不要照抄网络上流传的原句，尽量自己现编一个新的。
- 不要涉及色情、未成年人，不要针对现实中的具体普通人。
- 只输出笑话本身，不要解释、不要加引号、不要写「笑话：」。`;

const plugin: NewBotPlugin = {
  id: 'hell-joke',
  name: '地狱笑话',
  description: '开启后可以现编地狱笑话，也能听懂群友的地狱笑话',
  systemPrompt: `# 地狱笑话模式（已开启）
- 当群友要求讲地狱笑话 / 黑暗笑话时，直接现编一个，不要重复固定段子。
- 尺度可以偏重口：允许历史人物与历史事件的黑色幽默（例如「路易十六最讨厌的一句话：前方一百米请掉头」）、经典地狱梗、谐音双关、自嘲、荒诞反差。
- 群友讲地狱笑话时，你要能听懂：点出梗和笑点在哪（比如路易十六的梗在于断头台/掉头），一两句话说完，语气轻松，别上纲上线，也别装听不懂。
- 底线：不针对群内具体成员；不拿近期真实灾难、具体逝者家属、重病儿童开玩笑；不涉及色情与未成年人；不煽动地域、民族、性别仇恨。
- 一次只讲一个；讲完可以补一句「地狱笑话，别当真」，但不要连续输出多个。`,
  async setup() {},
  async onMessage(msg, ctx) {
    const text = msg.content.trim();
    const asks =
      /^(来|讲|说|整|再|有)/.test(text) &&
      /(地狱|黑暗)笑话/.test(text) &&
      text.length <= 24;
    const bare = /^(地狱|黑暗)笑话[。！!~～ ]*$/.test(text);
    if (!asks && !bare) return null;

    // 直接调用大模型现编，避免固定笑话库被消耗完
    if (!ctx.complete) return null;
    try {
      const joke = (await ctx.complete(JOKE_PROMPT, { temperature: 1.05, maxTokens: 200 })).trim();
      if (!joke) return null;
      const content = joke.replace(/^["「『]|["」』]$/g, '').trim();
      const reply: BotReply = { channelId: msg.channelId, content, replyMessageId: msg.id };
      await ctx.sendReply(reply);
      return reply;
    } catch (e) {
      ctx.log('warn', `[hell-joke] 模型生成失败: ${(e as Error).message}`);
      return null;
    }
  },
};

export default plugin;
export { plugin };
