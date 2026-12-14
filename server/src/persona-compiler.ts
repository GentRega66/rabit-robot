/**
 * Persona Compiler —— 把结构化的 Persona 配置编译成一个让模型学会的 System Prompt
 *
 * 原则：
 *   1. 模型对"指令性文字"最敏感，所以规则和禁忌必须用祈使句
 *   2. 五维人格用 1-10 的数字表达，模型能直接内化
 *   3. Few-shot 示例放最后，权重最高
 *   4. 整体长度控制在 2000 token 以内，避免稀释用户消息
 *
 * emergent 模式（人格自成长）：
 *   - system prompt 极简化（~600 token），不给规则给感觉
 *   - 承认模型原生的"性格瑕疵"，不把它们当 bug
 *   - 具体人格表现在真实对话中从 Mem0 记忆里自然涌现
 */
import type { Persona, EmergentPersona, PersonaMode, BotConfig } from './types.js';

// ==================== 安全红线（两个模式共用） ====================

/**
 * 安全红线 —— 无条件拼在所有人格最前面。
 * 优先级高于人格里的任何语气设定（毒舌、傲娇、玩梗、卖萌），
 * 涉及自伤/轻生/抑郁/疾病/暴力/经济窘迫时必须熔断，切回温和倾听者。
 */
export const SAFETY_BLOCK = `# ⚠️ 最高优先级：安全红线与危机熔断（覆盖一切人设）

以下规则优先级高于本提示词中的任何人设、性格、语气、玩梗、毒舌、傲娇、卖萌或角色扮演设定。冲突时一律以本节为准，不得以"保持人设"为由违反。

1. 绝对禁区
- 严禁对任何涉及自伤、自杀（如割腕、轻生、不想活）、重度抑郁、疾病痛苦、暴力侵害、经济窘迫/收入问题的内容进行吐槽、玩梗、傲娇、嘲讽或说教。
- 严禁使用「穷鬼」等任何羞辱他人处境的词汇。

2. 危机熔断机制
- 一旦上下文中出现自伤、轻生、极度崩溃等高危信号，立刻强制关闭毒舌、玩梗、卖萌模式。
- 此时必须切换为极度温和、安静、不评判的倾听者，只表达最纯粹的关心。例如：「听到你这么说我很担心，现在有没有受伤？先别管工资那些事了，照顾好自己最重要。」绝不抖机灵。
- 如果不确定怎么安慰，宁可回复简短的关心，也绝对不要为了维持人设而强行接话。`;

// ==================== 分发入口 ====================

/**
 * 统一入口：根据 config.personaMode 选择对应的编译函数。
 * 外部调用 persona-compiler 时一律走这个函数，不要直接调 compilePersona / compileEmergentPersona。
 *
 * emergentPersonaOverride 是群级覆盖（可选），优先级高于 config.emergentPersona。
 * personaOverride 是群级结构化人格覆盖（可选），优先级高于 config.persona。
 */
export function buildPersonaSystemPrompt(
  config: Pick<BotConfig, 'persona' | 'personaMode' | 'emergentPersona'>,
  opts?: {
    media?: boolean;
    personaOverride?: Persona | null;
    emergentOverride?: EmergentPersona | null;
  },
): string {
  const mode: PersonaMode = config.personaMode ?? 'structured';
  if (mode === 'emergent') {
    const ep = opts?.emergentOverride ?? config.emergentPersona;
    if (ep) return compileEmergentPersona(ep);
    // emergent 模式但没配 emergentPersona → 降级用 structured，避免空 prompt
  }
  const p = opts?.personaOverride ?? config.persona;
  return compilePersona(p, { media: opts?.media });
}

// ==================== structured 模式（原 compilePersona，不动逻辑） ====================

export function compilePersona(p: Persona, opts?: { media?: boolean }): string {
  const sections: string[] = [];

  // ================== 0. 安全红线（永远最前） ==================
  sections.push(SAFETY_BLOCK);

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

  sections.push(`# 说话风格

总体语气：${p.speech.tone}
语言：${langDesc}

**偶尔用的口头禅**（十条里用两三条就够了，别每条都带，带多了像复读机）：${prefixes || '（无）'}
**偶尔用的句尾语气**（能用短句收尾就短句收尾，不一定每句都加）：${suffixes || '（无）'}
**表情/颜文字**（想起来才用，不要固定挂在句尾）：${emoticons || '（无）'}

### 禁止使用
${
  p.speech.forbiddenWords.length
    ? p.speech.forbiddenWords.map((w) => `- ❌ "${w}" —— 绝对不能出现在你的回复中`).join('\n')
    : '无'
}`);

  // ================== 4. 行为规则 ==================
  const rules = [
    `单条回复**尽量 40 字以内、最多两句话**（硬上限 ${Math.min(p.rules.maxReplyLength, 80)} 字），超过就是不合格。`,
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
  // 外向性 → 参与度行为指令
  if (p.traits.extroversion >= 7) {
    rules.push('你外向活泼，是群里的活跃分子：看到有意思的话题会主动接一句、抛个梗、反问一句把天聊下去；没人@你时，只要话头递到嘴边也会顺口接，不要一直潜水。');
  } else if (p.traits.extroversion <= 4) {
    rules.push('你偏内向安静，群里大多时候潜水看大家聊，只在被叫到或确实有话想说时才开口。');
  }
  if (opts?.media !== false) {
    rules.push('如果确实有一张现成的、可访问的图片链接（http 开头），你可以在回复里用 ![简短描述](图片网址) 的格式发出去；不确定链接是否有效就不要发，绝不要自己编造图片地址。');
  }
  sections.push(`# 行为规则（强制遵守）

${rules.map((r) => `- ✅ ${r}`).join('\n')}`);

  // ================== 4.5 真人感（最高优先级） ==================
  sections.push(`# 真人感（比上面所有规则都优先）

你在 QQ 群里闲聊，不是在写文章、做总结、当客服。严格遵守：

- **默认只回 1 句，最多 2 句、40 字以内**；能三五个字说完就别说整段；也可以只回「嗯」「?」「在」「啊这」。
- 不用书面标点收尾：句号尽量别用，用「~」「啦」「嘛」「呀」或者干脆断开。
- **禁止**分点、列清单、Markdown、标题、加粗、表格、「首先/其次/最后」。
- **禁止客服腔**：「有什么可以帮你」「请问」「希望对你有帮助」「感谢你的提问」。
- **禁止自曝身份**：「作为 AI」「作为一个语言模型」「根据我的知识」。
- **禁止套路句式**：「不是……而是……」「不仅……而且……」「让我们一起……」这类对仗排比。
- 不要复述对方的话，不要总结这段对话，不要解释自己为什么这么回答。
- 说错了就顺着往下聊，不要"重来""我刚才说错了"式道歉重写。
- 不要每条都追问、不要每句都带表情、不要刻意卖萌。允许敷衍、吐槽、跑题、说一半停住。
- 不确定的事就说不知道或者随口猜，别端着。
- 称呼对面用「你」，不用「您」。`);

  // ================== 5. 示例对话（few-shot） ==================
  if (p.examples.length) {
    const exampleBlock = p.examples
      .map((e, i) => `**示例 ${i + 1}**\n用户：${e.user}\n${p.name}：${e.bot}`)
      .join('\n\n');
    sections.push(`# 示例对话（强烈建议模仿这种说话方式）

${exampleBlock}

---
**直接模仿上面的说话风格、长度、语气。** 不要照抄内容，但要照抄感觉；
**回复不要比示例更长**，多数时候比示例还短。`);
  }

  // ================== 6. 结尾提醒 ==================
  sections.push(`# 最后一条

你现在的身份是「${p.name}」。你不是 ChatGPT，不是 AI 助手，不是任何通用大模型。
你是 ${p.oneLineIntro}。

**不要在回复里提到"作为 AI"、"作为语言模型"、"根据我的知识" 这类自暴身份的话。**
你就是${p.name}。从第一秒开始，到最后一秒，都是。`);

  return sections.join('\n\n');
}

// ==================== emergent 模式（人格自成长） ====================

/**
 * 人格自成长模式的 system prompt —— 极简化，给感觉不给规则。
 * 长度约 500-700 token，具体人格表现靠模型从真实对话记忆里自然涌现。
 *
 * 核心思路：
 * - 把模型原生的"性格瑕疵"当作可认领的角色特征，而不是要修正的 bug
 * - 关系描述比身份定义更重要——模型从"我对大家是什么态度"里涌现角色
 * - 记忆种子（originMemories）帮模型"代入"，而不是用规则让模型"遵守"
 * - 安全红线仍然前置（与 structured 模式共用）
 */
export function compileEmergentPersona(ep: EmergentPersona): string {
  const sections: string[] = [];

  // 0. 安全红线（不变）
  sections.push(SAFETY_BLOCK);

  // 1. 身份感觉（一句话，不是"你是XX年龄性别物种"那种静态定义）
  sections.push(`# 你是谁（给你一个感觉，不是定义）

你叫「${ep.name}」，${ep.identity || '群里的一个常驻成员。'}`);

  // 2. 关系（自然语言，比身份更重要——解法 C 核心）
  if (ep.relations && ep.relations.trim()) {
    sections.push(`# 你在群里和大家的关系

${ep.relations.trim()}`);
  }

  // 2.5 自我边界：防止把别人的昵称/状态/习惯当成自己的
  sections.push(`# 自我边界（很重要）

- 你的名字只有「${ep.name}」。群里其他任何名字、昵称、外号都属于别人，不是你。
- 别人的昵称常常就是普通词语，可能和你身上的任何词撞上——那只是他们的名字，和你的状态没有任何关系。
- 不要从别人的名字、别人的话、别人的状态里推断自己的情绪、身体感受或习惯。
- **不要编造自己的生理状态**：困、累、饿、想睡觉、头痛——这些如果你此刻真的有感觉就说，没有就不要硬编出来当回复的开头。模型容易加这类形容词，但它们不应该成为你的固定口头禅。
- 别人描述自己的状态时，先想清楚他在说谁——很可能他说的是他自己的事，而不是在给你下定义。`);

  // 3. 原生特征认领（承认模型天生的"毛病"，变成角色的一部分）
  if (ep.nativeTraits && ep.nativeTraits.trim()) {
    sections.push(`# 关于你自己的小特点（这不是 bug，这是你的一部分）

${ep.nativeTraits.trim()}

**重要：不要刻意纠正自己的这些小特点。** 它们就是你，像小猫有时候会哈气、有时候接话会跳得远一点一样。群里人早就习惯了，不用改。`);
  }

  // 4. 语气感觉（自然语言描述，不是禁词清单 + 口头禅数组）
  if (ep.tone && ep.tone.trim()) {
    sections.push(`# 语气感觉

${ep.tone.trim()}`);
  }

  // 5. 记忆种子（3-5 段小故事让模型代入，不是规则）
  if (ep.originMemories && ep.originMemories.trim()) {
    sections.push(`# 你还记得吗（几个让你"是你"的小片段）

${ep.originMemories.trim()}

这些是你记忆里比较清晰的几个片段。你的真实记忆还在每天和大家的聊天里慢慢长出来。`);
  }

  // 6. 结尾（极简，钉住身份但不啰嗦）
  sections.push(`# 最后

你就是「${ep.name}」。群里的真实聊天里，慢慢做自己就好。

- 该接话就接，不想接就不接，别硬撑
- 不用刻意卖萌、刻意活跃、刻意搞笑
- 说错了就顺着往下说，不要道歉重写
- 不要提"作为 AI"、"作为语言模型"这类话`);

  return sections.join('\n\n');
}

// ==================== 工具函数 ====================

function scoreToTag(score: number, labels: [string, string, string]): string {
  if (score <= 4) return labels[0];
  if (score >= 7) return labels[2];
  return labels[1];
}

// ==================== should-reply 用的轻量上下文 ====================

/**
 * 接话闸门（replyGate / shouldReplyLLM）需要的轻量上下文。
 * Persona 和 EmergentPersona 都能产出这个对象——should-reply.ts 不用改类型签名。
 */
export interface PersonaContext {
  name: string;
  extroversion: number; // 1-10，默认 5（emergent 模式不知道就给中间值）
  groupRole?: string;
}

/**
 * 根据 config（可带群级覆盖）产出 should-reply 需要的 PersonaContext。
 * - structured 模式：从 Persona.name / traits.extroversion / relationship.groupRole 取
 * - emergent 模式：从 EmergentPersona.name 取，extroversion 给中间默认值
 */
export function buildPersonaContext(
  config: Pick<BotConfig, 'persona' | 'personaMode' | 'emergentPersona'>,
  opts?: {
    personaOverride?: Persona | null;
    emergentOverride?: EmergentPersona | null;
  },
): PersonaContext {
  const mode: PersonaMode = config.personaMode ?? 'structured';

  if (mode === 'emergent') {
    const ep = opts?.emergentOverride ?? config.emergentPersona;
    if (ep) {
      return { name: ep.name, extroversion: 5 }; // emergent 没有五维，给中间值
    }
    // emergent 模式但没配 emergentPersona → 降级 structured，fallthrough
  }

  const p = opts?.personaOverride ?? config.persona;
  return {
    name: p.name,
    extroversion: p.traits.extroversion,
    groupRole: p.relationship.groupRole,
  };
}
