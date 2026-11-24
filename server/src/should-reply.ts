import type { ChatMessage, Persona, LLMProvider, TranscriptLine, ReplyConfig } from './types.js';
import { chat } from './llm-provider.js';
import { logger } from './logger.js';

/**
 * 接话判定 —— 让 LLM 自己判断要不要接
 *
 * 三层：
 *   0. 闸门（见 replyGate）：关键词必回 / 潜水模式概率抽样
 *   1. 硬跳过（必不回，零成本）：太短/纯表情/命令/纯链接/机器人自己发的
 *   2. LLM 判定（几乎零成本，只输出 1 token）：REPLY 或 SKIP
 *
 * 为什么只输出 1 token？因为判定不需要生成回复内容，
 * 只是让 LLM 看一眼上下文 + 当前消息，拍板"要不要接"。
 * deepseek-chat 1 token ≈ 0.0001 元，一条判定几乎免费。
 */

export interface ShouldReplyResult {
  reply: boolean;
  reason: string;
}

// ========== 第 0 层：接话闸门 ==========

export type GateDecision =
  | { action: 'reply'; reason: string }
  | { action: 'skip'; reason: string }
  | { action: 'decide'; reason: string };

/**
 * 先过闸门，决定要不要真的花钱调 LLM 判定：
 *   - 硬跳过（太短/表情/命令/链接）→ skip
 *   - 命中人设名字或自定义关键词 → reply（必回）
 *   - active 模式 → decide（每条都交给 LLM）
 *   - diving 模式 → 概率命中才 decide，否则 skip
 */
export function replyGate(msg: ChatMessage, gate: ReplyConfig, persona?: Persona): GateDecision {
  const hs = hardSkip(msg.content);
  if (hs) return { action: 'skip', reason: hs.reason };

  const keywords = [persona?.name, ...(gate.keywords ?? [])]
    .map((k) => k?.trim())
    .filter((k): k is string => !!k);
  const hit = keywords.find((k) => msg.content.includes(k));
  if (hit) return { action: 'reply', reason: `keyword:${hit}` };

  if (gate.mode === 'active') return { action: 'decide', reason: 'mode:active' };

  const p = Math.min(1, Math.max(0, gate.probability ?? 0));
  if (Math.random() < p) return { action: 'decide', reason: `lottery:${p}` };
  return { action: 'skip', reason: `lottery-miss:${p}` };
}

// ========== 第一层：硬跳过（零成本） ==========
const SKIP_PATTERNS: RegExp[] = [
  /^[\s\S]{0,2}$/,                                                     // 太短（≤2字符）
  /^[哈嗯啊哦呃呵诶呀]+[哈嗯啊哦呃呵诶呀~！。.!?]*$/,                 // 纯语气词
  /^[\p{Emoji_Presentation}\p{Extended_Pictographic}]+$/u,            // 纯表情
  /^[!/\\].+/,                                                          // 命令/指令
  /^https?:\/\/\S+$/,                                                   // 纯链接
  /^\[CQ:/,                                                             // 酷Q 码
];

function hardSkip(content: string): ShouldReplyResult | null {
  const c = content.trim();
  for (const p of SKIP_PATTERNS) {
    if (p.test(c)) return { reply: false, reason: `hard-skip:${p}` };
  }
  return null;
}

// ========== 第二层：LLM 判定（极简 prompt，1 token 输出） ==========

const DECIDE_SYSTEM_PROMPT = `你是群里的常驻成员「{{persona_name}}」，一直在看大家聊天。

判断：这条消息，你要不要顺口接一句？

**默认不接**：你只是群里的普通成员，不是每条消息的客服。没人叫你、话题跟你无关时，安静看着就好。

**只有这些情况才 REPLY**：
- 有人叫你的名字、昵称，或明显在跟你说话
- 话题正好是你熟悉/喜欢的领域，而且你有具体想说的
- 有人在向你提问，或气氛冷场且你确实能自然接一句

**其余一律 SKIP**，尤其是：
- 别人之间的私密对话，或有人说"别管""不是问你"
- 消息里 @ 的是别人而不是你
- 纯链接、纯表情、纯命令、系统消息
- 你拿不准该说什么、硬接会显得突兀
- 你刚刚已经连着说了好几条

只输出一个单词：REPLY 或 SKIP。不要解释，不要加别的。`;

/**
 * 调 LLM 做接话判定
 * @param provider 当前使用的 LLM provider
 * @param model 当前 model
 * @param msg 当前这条消息
 * @param persona 你的人设（用来注入名字/兴趣等）
 * @param recentHistory 最近几条群消息（可选，帮助判断上下文是否冷场）
 */
export async function shouldReplyLLM(
  provider: LLMProvider | undefined,
  modelId: string,
  msg: ChatMessage,
  persona?: Persona,
  recentHistory?: TranscriptLine[],
): Promise<ShouldReplyResult> {
  // --- 0. provider 不可用 → 退化为必接（不要误杀） ---
  if (!provider || !provider.apiKey) {
    return { reply: true, reason: 'fallback:no-llm-configured' };
  }

  // --- 1. 硬跳过 ---
  const hs = hardSkip(msg.content);
  if (hs) return hs;

  // --- 2. 构建 prompt ---
  const personaName = persona?.name ?? '机器人';
  const personaHints = buildPersonaHints(persona);

  let contextBlock = '';
  if (recentHistory && recentHistory.length > 0) {
    contextBlock = '\n最近群聊：\n' + recentHistory
      .slice(-8)
      .map((m) => `  [${m.username}] ${m.content.slice(0, 120)}`)
      .join('\n') + '\n';
  }

  const messages = [
    {
      role: 'system' as const,
      content: DECIDE_SYSTEM_PROMPT.replaceAll('{{persona_name}}', personaName) + personaHints,
    },
    {
      role: 'user' as const,
      content: `${contextBlock}\n当前消息 [${msg.username}]: ${msg.content}\n\n输出 REPLY 或 SKIP：`,
    },
  ];

  // --- 3. 调 LLM，只出 1 token ---
  const t0 = Date.now();
  try {
    const raw = await chat(provider, {
      model: modelId,
      messages,
      max_tokens: 4,       // 4 足够输出 REPLY 或 SKIP，同时省 token
      temperature: 0.1,     // 判定要稳定，不要随机
    });
    const dt = Date.now() - t0;

    const decision = raw.trim().toUpperCase();
    const isReply = decision.includes('REPLY') && !decision.includes('SKIP');

    const reason = `llm:${isReply ? 'REPLY' : 'SKIP'} (${dt}ms "${raw.trim()}")`;
    logger.info(`[should-reply-llm] ${isReply ? '✅ REPLY' : '❌ SKIP'} ${reason}: "${msg.content.slice(0, 50)}"`);
    return { reply: isReply, reason };
  } catch (err: any) {
    // LLM 判定失败 → 保守策略：接话（不要漏掉该回的）
    logger.warn(`[should-reply-llm] LLM 判定失败，默认接话: ${err?.message ?? err}`);
    return { reply: true, reason: `llm-error:${err?.message ?? 'unknown'}` };
  }
}

/** 从 persona 里摘几个关键信息塞进 system prompt，帮助 LLM 判断"这条消息跟机器人有没有关系" */
function buildPersonaHints(persona?: Persona): string {
  if (!persona) return '';
  const hints: string[] = [];
  hints.push(`\n\n关于"${persona.name}"的提示（帮你判断是否提到了你）：`);

  if (persona.species) hints.push(`- 身份/种族：${persona.species}`);
  if (persona.oneLineIntro) hints.push(`- 你平时是这样的人：${persona.oneLineIntro}`);
  if (persona.traits) {
    const t = persona.traits as any;
    if (typeof t === 'object') {
      if (t.hobbies?.length) hints.push(`- 爱好：${t.hobbies.slice(0, 5).join('、')}`);
      if (t.loves?.length) hints.push(`- 喜欢：${t.loves.slice(0, 5).join('、')}`);
    }
  }
  if (persona.backstory) {
    const short = persona.backstory.replace(/\s+/g, ' ').slice(0, 100);
    hints.push(`- 背景：${short}…`);
  }
  return hints.join('\n');
}

// 保留函数名向后兼容（engine.ts 里 import 的 shouldReply）
export const shouldReply = shouldReplyLLM;
