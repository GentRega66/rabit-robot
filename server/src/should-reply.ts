/**
 * ReplyGate — 群聊接话闸门（关键词 / 概率 / 模型拍板）
 */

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
  const keywords = [persona?.name, ...(gate.keywords ?? [])]
    .map((k) => k?.trim())
    .filter((k): k is string => !!k);
  const hit = keywords.find((k) => msg.content.includes(k));

  // 叫名字/关键词的消息哪怕很短（如「小爱」）也必须回，优先于「太短」规则
  if (hit) {
    const hs = hardSkip(msg.content);
    if (!hs) return { action: 'reply', reason: `keyword:${hit}` };
  }

  // 太短（≤2 字符）零成本跳过；放在关键词判定之后，避免「小爱」这类呼唤被吞掉
  if (msg.content.trim().length <= 2) return { action: 'skip', reason: 'hard-skip:too-short' };

  const hs = hardSkip(msg.content);
  if (hs) return { action: 'skip', reason: hs.reason };

  if (gate.mode === 'active') return { action: 'decide', reason: 'mode:active' };

  let p = Math.min(1, Math.max(0, gate.probability ?? 0));

  // 外向性从两个可能的路径读：Persona 接口有 traits.extroversion，
  // PersonaContext（engine 传进来的）直接在顶层有 extroversion。
  // 之前只读 traits.extroversion，导致 PersonaContext 场景下读不到 → factor 不应用，
  // probability 永远是配置的原值（0.02）。读对之后，内向人格（ext<5）会进一步压低概率。
  const ext = (persona as any)?.traits?.extroversion ?? (persona as any)?.extroversion;
  let factor = 1;
  if (typeof ext === 'number') {
    // factor: ext=1 时 0.6（最安静），ext=10 时 1.75（最活泼，封顶 1.5）
    factor = Math.min(1.5, Math.max(0.6, 0.5 + ext * 0.125));
    p = Math.min(1, p * factor);
  }

  // 闸门决策轨迹：debug 级别，只在 verbose 时输出完整参数
  const finalP = p;
  logger.debug(
    `[replyGate] mode=${gate.mode} p_raw=${(gate.probability ?? 0).toFixed(3)} ` +
    `ext=${ext ?? 'N/A'} factor=${factor.toFixed(3)} p_final=${finalP.toFixed(4)}`,
  );

  if (Math.random() < p) return { action: 'decide', reason: `lottery:${p.toFixed(2)}` };
  return { action: 'skip', reason: `lottery-miss:${p.toFixed(2)}` };
}

// ========== 第一层：硬跳过（零成本） ==========
const SKIP_PATTERNS: RegExp[] = [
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

/** 外向性（1-10）→ 默认接话倾向：分数越高越主动参与对话 */
function extroversionBias(ext: number): string {
  if (ext >= 7) {
    return '**你性格外向活泼，是群里的活跃分子**：看到大家聊天就会忍不住想接一句、抛个梗、反问一句把天聊下去。' +
      '**默认倾向 REPLY**——只要话头递到嘴边、没有明显不该插嘴的理由，就顺口接一句，不要一直潜水。';
  }
  if (ext <= 4) {
    return '**你偏内向安静**：群里大多时候潜水看大家聊。' +
      '**默认不接**，只在有人叫你、话题你特别想接、或确实冷场需要你救场时才 REPLY。';
  }
  return '你在群里不算特别话多，但也不闷。**默认先看看**，有人叫你或话头明显递给你时 REPLY，其余 SKIP。';
}

/** 接话判定的 system prompt：默认倾向由人格外向性决定，但"别刷屏/别插嘴私密对话"对所有人都成立 */
function buildDecideSystemPrompt(persona?: Persona): string {
  const name = persona?.name ?? '机器人';
  const ext = persona?.traits?.extroversion ?? 5;
  const role = persona?.relationship?.groupRole?.trim();
  return `你是群里的常驻成员「${name}」${role ? `，群里的角色是「${role}」` : ''}，一直在看大家聊天。

判断：这条消息，你要不要顺口接一句？

${extroversionBias(ext)}

**这些情况 REPLY**：
- 有人叫你的名字、昵称，或明显在跟你说话
- 有人在向你提问
- 话题正好是你熟悉/喜欢/想聊的，你有具体的话想说
- 气氛冷场，你能自然接一句把场子暖起来

**这些情况一定要 SKIP**（哪怕你很想说话）：
- 别人之间明显的私密对话，或有人说"别管""不是问你"
- 消息里 @ 的是别人而不是你
- 纯链接、纯表情、纯命令、系统消息
- 你刚刚已经连着说了好几条（别刷屏，等别人接）
- 你实在拿不准说什么，硬接会显得突兀或尴尬

拿不准时：外向的你倾向接一句，内向的你倾向继续潜水。

只输出一个单词：REPLY 或 SKIP。不要解释，不要加别的。`;
}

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
  reasoningEffort?: string,
): Promise<ShouldReplyResult> {
  // --- 0. provider 不可用 → 退化为必接（不要误杀） ---
  if (!provider || !provider.apiKey) {
    return { reply: true, reason: 'fallback:no-llm-configured' };
  }

  // --- 1. 硬跳过 ---
  const hs = hardSkip(msg.content);
  if (hs) return hs;

  // --- 2. 构建 prompt ---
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
      content: buildDecideSystemPrompt(persona) + personaHints,
    },
    {
      role: 'user' as const,
      content: `${contextBlock}\n当前消息 [${msg.username}]: ${msg.content}\n\n输出 REPLY 或 SKIP：`,
    },
  ];

  // --- 3. 调 LLM，只出 1 token（带 timeout 防卡推理模型）---
  const t0 = Date.now();
  const DECIDE_TIMEOUT_MS = 15_000; // 判定只需要 1 token，15s 足够了
  try {
    const raw = await Promise.race([
      chat(provider, {
        model: modelId,
        messages,
        // 推理模型会先花 token 思考：4 个 token 会被思考吃光导致正文为空，这里给足
        max_tokens: reasoningEffort ? 256 : 4,
        temperature: 0.1,     // 判定要稳定，不要随机
        reasoning_effort: reasoningEffort || undefined,
      }),
      new Promise<string>((_, reject) =>
        setTimeout(() => reject(new Error(`timeout after ${DECIDE_TIMEOUT_MS}ms`)), DECIDE_TIMEOUT_MS),
      ),
    ]);
    const dt = Date.now() - t0;

    const decision = raw.trim().toUpperCase();
    const isReply = decision.includes('REPLY') && !decision.includes('SKIP');

    const reason = `llm:${isReply ? 'REPLY' : 'SKIP'} (${dt}ms "${raw.trim()}")`;
    logger.info(`[should-reply-llm] ${isReply ? '✅ REPLY' : '❌ SKIP'} ${reason}: "${msg.content.slice(0, 50)}"`);
    return { reply: isReply, reason };
  } catch (err: any) {
    const dt = Date.now() - t0;
    if (err?.message?.includes('timeout')) {
      // timeout → 保守策略：跳过（潜水模式不该主动，timeout 大概率是推理模型在瞎想）
      logger.warn(`[should-reply-llm] ⏱ timeout ${dt}ms，默认 SKIP: "${msg.content.slice(0, 50)}"`);
      return { reply: false, reason: `llm-timeout:${dt}ms` };
    }
    // LLM 其他错误 → 保守策略：接话（不要漏掉该回的）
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
      if (typeof t.extroversion === 'number') hints.push(`- 外向度：${t.extroversion}/10（越高越爱主动插话、接梗、抛话题）`);
      if (t.hobbies?.length) hints.push(`- 爱好：${t.hobbies.slice(0, 5).join('、')}`);
      if (t.loves?.length) hints.push(`- 喜欢：${t.loves.slice(0, 5).join('、')}`);
    }
  }
  if (persona.relationship?.groupRole) hints.push(`- 群里角色：${persona.relationship.groupRole}`);
  if (persona.backstory) {
    const short = persona.backstory.replace(/\s+/g, ' ').slice(0, 100);
    hints.push(`- 背景：${short}…`);
  }
  return hints.join('\n');
}

// 保留函数名向后兼容（engine.ts 里 import 的 shouldReply）
export const shouldReply = shouldReplyLLM;
