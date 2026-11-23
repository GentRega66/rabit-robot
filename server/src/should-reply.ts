import type { ChatMessage, Persona } from './types.js';
import { logger } from './logger.js';

/**
 * 接话判定器 —— 决定机器人要不要对群里某条非 @ 消息接话
 *
 * 三层策略：
 *   1. 硬跳过（必不回）：太短、纯表情、命令、刷屏
 *   2. 关键词/情感触发（大概率回）：提到名字、爱好、疑问句、情感宣泄
 *   3. 概率触发（小概率回）：热闹场合凑一句
 */

export interface ShouldReplyResult {
  reply: boolean;
  reason: string;
}

// ---- 硬跳过 ----
const SKIP_PATTERNS = [
  /^[\s\S]{0,2}$/,             // 太短（≤2字符）
  /^[哈嗯啊哦呃呵]+[哈嗯啊哦呃呵~！。.]*$/,  // 纯语气词
  /^[\p{Emoji_Presentation}\p{Extended_Pictographic}]+$/u, // 纯表情
  /^[!/\\].+/,                 // 命令/指令消息
  /^https?:\/\/\S+$/,          // 纯链接
  /^\[CQ:/,                    // 酷Q 码（OneBot 遗留）
];

// ---- 关键词（命中大概率回） ----
// 名字 / 身份类 —— 被点名了
const NAME_KEYWORDS = ['爱弥斯', 'aimisi', '爱米斯', '幽灵少女', '电子幽灵'];

// 兴趣 / 人设类 —— 聊到爱弥斯熟悉的东西
const INTEREST_KEYWORDS = [
  '海豹', '幽灵', '电子', '魔法少女', 'AI',
  '老爸', '养父', '冰原', '纸飞机',
  '音乐', '写歌', 'demo',
];

// 通用触发 —— 任何机器人/AI 相关
const GENERAL_KEYWORDS = [
  '机器人', 'bot', '你在吗', '你是谁', '自我介绍',
  '在不在', '有没有人', '有没有活人',
];

// 情感触发 —— 人在情绪里，接一下比较暖
const EMOTION_PATTERNS = [
  /[？?]$|什么|怎么|为啥|为什么|如何|哪/,  // 疑问句
  /好(难过|伤心|emo|烦|累|困|无聊)/,
  /太(可爱|好笑|搞笑|牛|棒|厉害了)/,
  /笑死|呜呜|555|啊啊啊|卧槽|我靠/,
];

// ---- 连续沉默计数（某个群连续几条消息都没接，递增沉默值，提高概率） ----
const silenceCounter = new Map<string, number>();
const LAST_SPEAK_TIME = new Map<string, number>();

function getGroupKey(msg: ChatMessage): string {
  return msg.groupOpenid || msg.guildId || msg.channelId || 'unknown';
}

function skip(msg: ChatMessage): ShouldReplyResult | null {
  const content = msg.content.trim();
  for (const p of SKIP_PATTERNS) {
    if (p.test(content)) {
      return { reply: false, reason: `skip:matched/${p}` };
    }
  }
  return null;
}

function keywordHit(msg: ChatMessage, persona: Persona | undefined): ShouldReplyResult | null {
  const content = msg.content.toLowerCase();

  // 名字
  for (const kw of NAME_KEYWORDS) {
    if (content.includes(kw.toLowerCase())) {
      return { reply: true, reason: `keyword/name:${kw}` };
    }
  }
  // 如果 persona.name 被提到了
  if (persona?.name && content.includes(persona.name.toLowerCase())) {
    return { reply: true, reason: `keyword/persona-name:${persona.name}` };
  }

  // 兴趣
  for (const kw of INTEREST_KEYWORDS) {
    if (content.includes(kw.toLowerCase())) {
      return { reply: true, reason: `keyword/interest:${kw}` };
    }
  }

  // 通用
  for (const kw of GENERAL_KEYWORDS) {
    if (content.includes(kw.toLowerCase())) {
      return { reply: true, reason: `keyword/general:${kw}` };
    }
  }

  return null;
}

function emotionHit(msg: ChatMessage): ShouldReplyResult | null {
  const content = msg.content;
  for (const p of EMOTION_PATTERNS) {
    if (p.test(content)) {
      return { reply: true, reason: `emotion:${p}` };
    }
  }
  return null;
}

function probability(msg: ChatMessage): ShouldReplyResult {
  const key = getGroupKey(msg);
  const silence = silenceCounter.get(key) ?? 0;

  // 基础 15%，连续沉默每条 +5%，封顶 60%
  const rate = Math.min(0.6, 0.15 + silence * 0.05);

  if (Math.random() < rate) {
    return { reply: true, reason: `probability:${(rate * 100).toFixed(0)}% silence=${silence}` };
  }
  return { reply: false, reason: `probability:miss/${(rate * 100).toFixed(0)}% silence=${silence}` };
}

export function shouldReply(msg: ChatMessage, persona?: Persona): ShouldReplyResult {
  // === 1. 硬跳过 ===
  const s = skip(msg);
  if (s) {
    logger.debug(`[should-reply] 跳过 ${s.reason}: "${msg.content.slice(0, 30)}"`);
    return s;
  }

  // === 2. 关键词 ===
  const k = keywordHit(msg, persona);
  if (k) {
    silenceCounter.set(getGroupKey(msg), 0);
    logger.info(`[should-reply] ✅ 接 ${k.reason}: "${msg.content.slice(0, 50)}"`);
    return k;
  }

  // === 3. 情感 ===
  const e = emotionHit(msg);
  if (e) {
    silenceCounter.set(getGroupKey(msg), 0);
    logger.info(`[should-reply] ✅ 接 ${e.reason}: "${msg.content.slice(0, 50)}"`);
    return e;
  }

  // === 4. 概率 ===
  const p = probability(msg);
  if (p.reply) {
    silenceCounter.set(getGroupKey(msg), 0);
    logger.info(`[should-reply] ✅ 概率中 ${p.reason}: "${msg.content.slice(0, 50)}"`);
  } else {
    silenceCounter.set(getGroupKey(msg), (silenceCounter.get(getGroupKey(msg)) ?? 0) + 1);
    logger.debug(`[should-reply] ❌ 不接 ${p.reason}: "${msg.content.slice(0, 50)}"`);
  }
  return p;
}
