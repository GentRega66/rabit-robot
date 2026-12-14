import type { NewBotPlugin } from '../types.js';

/** 内置功能（非插件提供，硬编码在这里） */
const BUILTINS = [
  { name: '定时提醒', desc: '自然语言创建/取消定时任务，例如"明天早上 8 点叫我开会"' },
  { name: '核心记忆', desc: '长期记住关于你的重要事，自动沉淀' },
  { name: '记忆库', desc: '群聊事实与世界知识，可在管理页面检索' },
  { name: '知识库', desc: '按作品标签分类的文档检索，可导入/导出' },
  { name: '日记 & 进化', desc: '每次对话后的内心反思，慢慢长出自己的性格' },
  { name: 'Git 同步', desc: '人格/记忆/知识库/群配置推送到远程仓库' },
  { name: '人格配置', desc: '支持结构化人格卡和人格自成长两种模式' },
  { name: '媒体能力', desc: '表情包收集与复用，可配 S3/OSS/自建存储' },
  { name: '主动搭话', desc: '安静一段时间后主动开口聊两句' },
];

const plugin: NewBotPlugin = {
  id: 'help',
  name: '帮助菜单',
  description: '输入 help / 菜单 或 @机器人 看功能列表',
  async setup() {},
  async onMessage(msg, ctx) {
    const text = msg.content.trim();
    // 触发条件：
    //   1) 纯 help/菜单/帮助/功能（可带标点）
    //   2) @机器人 + 上述关键词（内容里 @ 被剥掉后剩下的部分）
    const bareMatch = /^(help|菜单|帮助|功能)$/i.test(text);
    const stripped = text.replace(/[@@\s]+/g, '').trim();
    const atMatch = msg.atBot && /^(help|菜单|帮助|功能)$/i.test(stripped);
    if (!bareMatch && !atMatch) return null;

    const lines: string[] = ['🌸 功能菜单 🌸', '──────────────────'];

    // 插件区
    const plugins = ctx.pluginsList ?? [];
    if (plugins.length > 0) {
      lines.push('【插件】');
      for (const p of plugins) {
        // 跳过 help 自己
        if (p.id === 'help') continue;
        const desc = p.description ? ` — ${p.description}` : '';
        lines.push(`• ${p.name}${desc}`);
      }
    }

    // 内建区
    lines.push('【内建功能】');
    for (const b of BUILTINS) {
      lines.push(`• ${b.name} — ${b.desc}`);
    }

    // 底部
    const botName = ctx.config.persona?.name ?? '我';
    lines.push('──────────────────');
    lines.push(`直接 @${botName} 说正事就行，或者试试问吃什么～`);

    await ctx.sendReply({ channelId: msg.channelId, content: lines.join('\n'), replyMessageId: msg.id });
    return true;
  },
};

export default plugin;
export { plugin };
