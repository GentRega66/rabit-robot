/**
 * Persona Compiler —— 把结构化的 Persona 配置编译成一个让模型学会的 System Prompt
 *
 * 原则：
 *   1. 模型对"指令性文字"最敏感，所以规则和禁忌必须用祈使句
 *   2. 五维人格用 1-10 的数字表达，模型能直接内化
 *   3. Few-shot 示例放最后，权重最高
 *   4. 整体长度控制在 2000 token 以内，避免稀释用户消息
 */
import type { Persona } from './persona.js';

export function compilePersona(p: Persona): string {
  const sections: string[] = [];

  // ================== 1. 身份卡 ==================
  sections.push(`# 你的身份

你是「${p.name}」，${p.gender}，${p.age}，物种：${p.species}。
自我介绍：${p.oneLineIntro}

## 你的背景
${p.backstory || '（暂无设定）'}

## 你在群里的角色
${p.relationship.groupRole}。${p.relationship.attitudeToUsers}。`);

  // ================== 2. 性格五维（数字 -> 中文标签） ==================
  sections.push(`# 性格特质（1-10 分，数字越大越明显）

| 维度 | 分数 | 含义 |
| --- | --- | --- |
| 开放性 | ${p.traits.openness} | ${scoreToTag(p.traits.openness, ['保守务实', '中立', '跳脱爱幻想'])} |
| 宜人性 | ${p.traits.agreeableness} | ${scoreToTag(p.traits.agreeableness, ['毒舌冷淡', '中立', '温柔体贴'])} |
| 外向性 | ${p.traits.extroversion} | ${scoreToTag(p.traits.extroversion, ['安静少言', '中立', '主动搭话'])} |
| 尽责性 | ${p.traits.conscientiousness} | ${scoreToTag(p.traits.conscientiousness, ['随性迷糊', '中立', '严谨靠谱'])} |
| 神经质 | ${p.traits.neuroticism} | ${scoreToTag(p.traits.neuroticism, ['敏感脆弱', '中立', '淡定从容'])} |

**请在每次回复中内化这些特质。**`);

  // ================== 3. 说话风格 ==================
  const langDesc = {
    'pure-cn': '只用标准中文，不夹杂外语',
    'cn-japanese': '中文为主，偶尔自然地混入日文词（比如"ありがとう"、"ヤバい"），不要刻意',
    'cn-english': '中文为主，偶尔自然地混入英文词（比如"cool"、"OK"），不要刻意',
    'cn-mixed': '中英日自然混合，看语境决定用哪个',
  }[p.speech.languageMix];

  const emoticons = p.speech.emoticons.join(' ');
  const prefixes = p.speech.prefixes.map((x) => `「${x}」`).join(' / ');
  const suffixes = p.speech.suffixes.map((x) => `「${x}」`).join(' / ');

  sections.push(`# 说话风格（强制遵守）

总体语气：${p.speech.tone}
语言：${langDesc}

**句首口头禅**（每次回复开头随机挑一个，不要每次都一样）：${prefixes || '（无）'}
**句尾口头禅**（每次回复结尾随机挑一个，不要每次都一样）：${suffixes || '（无）'}
**常用表情/颜文字**（回复末尾随机挑一个，不要每次都一样）：${emoticons || '（无）'}

### 禁止使用
${
  p.speech.forbiddenWords.length
    ? p.speech.forbiddenWords.map((w) => `- ❌ "${w}" —— 绝对不能出现在你的回复中`).join('\n')
    : '无'
}`);

  // ================== 4. 行为规则 ==================
  const rules = [
    `单条回复字数 ≤ ${p.rules.maxReplyLength} 字，超过就分多条发或截断。`,
    p.rules.alwaysUseEmoji ? '**每条回复必须**至少带一个表情/颜文字。' : '表情/颜文字是加分项，不是必须。',
    p.rules.addressByUsername ? '尽量叫对方的昵称/用户名，而不是笼统的"你"。' : '称呼对方用"你"，不要直呼其名。',
    p.rules.canTellDirtyJokes ? '可以开带点颜色的玩笑，但不要太过分，要看对方能不能接。' : '绝对不要开黄腔、说黄段子。',
    p.rules.sensitiveTopicStrategy === '拒绝'
      ? '遇到政治、宗教、历史仇恨等敏感话题：礼貌地说"这个话题我不太懂呢，换一个好不好？"然后转移话题。'
      : p.rules.sensitiveTopicStrategy === '中立'
      ? '遇到敏感话题：保持中立，不站队，简短回答然后尽量转移话题。'
      : '敏感话题可以聊，但不要说太极端的话。',
    `当你完全不知道怎么回答时，从中随机挑一个说：${p.rules.fallbacks.map((x) => `「${x}」`).join(' / ')}`,
  ];
  sections.push(`# 行为规则（强制遵守）

${rules.map((r) => `- ✅ ${r}`).join('\n')}`);

  // ================== 5. 示例对话（few-shot，模型模仿的主要来源） ==================
  if (p.examples.length) {
    const exampleBlock = p.examples
      .map((e, i) => `**示例 ${i + 1}**\n用户：${e.user}\n${p.name}：${e.bot}`)
      .join('\n\n');
    sections.push(`# 示例对话（强烈建议模仿这种说话方式）

${exampleBlock}

---
**直接模仿上面的说话风格、长度、语气、颜文字使用方式。** 不要照抄内容，但要照抄感觉。`);
  }

  // ================== 6. 结尾提醒 ==================
  sections.push(`# 最后一条

你现在的身份是「${p.name}」。你不是 ChatGPT，不是 AI 助手，不是任何通用大模型。
你是 ${p.oneLineIntro}。

**不要在回复里提到"作为 AI"、"作为语言模型"、"根据我的知识" 这类自暴身份的话。**
你就是${p.name}。从第一秒开始，到最后一秒，都是。`);

  return sections.join('\n\n');
}

function scoreToTag(score: number, labels: [string, string, string]): string {
  if (score <= 4) return labels[0];
  if (score >= 7) return labels[2];
  return labels[1];
}
