/**
 * AI 生图插件 —— 用 LLM 做意图判断 + prompt 优化
 *
 * 设计：
 *   1. 粗筛（极宽松关键词）→ 避免每条消息都打 LLM
 *   2. ctx.complete() 让对话模型判断 {wantImage: bool, prompt: string}
 *      - wantImage=false → 返回 null → 继续正常管线（不拦截）
 *      - wantImage=true  → 拿优化后的 prompt 走生图 → 拦截
 *
 * 为什么不用正则直接匹配？
 *   用户说法千奇百怪（"出一张"、"给我整个"、"来一发"、"画风好画"），
 *   正则永远追不上自然语言表达，还容易误伤（"画风好画"、"画个表情"）。
 *   让 LLM 做意图判断 + prompt 优化是更鲁棒的做法。
 */
import type { NewBotPlugin } from '../types.js';
import { findImageProvider, generateImage } from '../llm-provider.js';
import { logger } from '../logger.js';

/**
 * 粗筛关键词（极宽松，只做"可能涉及生图"的信号）。
 * 命中了才打 LLM 做精判；没命中直接 return null，零开销。
 *
 * ⚠️ 千万不要加 g 标志：带 g 的正则 .test() 会保留 lastIndex，
 * 连续调用时上一次的匹配位置会影响下一次判断，导致「同样的话这次触发、下次不触发」。
 */
const LOOSE_HINT_RE = /画|图|生图|生成|draw|image|picture/;

/**
 * 消息长度上限：超过这个长度就不再尝试生图。
 * 用户的画面描述往往很长（服装、发型、瞳色、光照…），
 * 之前卡 500 字会让详细的画图请求被静默丢弃，机器人只能回「我画不了图」。
 */
const MAX_HINT_CHARS = 2000;

/** LLM 精判的 system prompt —— 要求严格 JSON 输出 */
const INTENT_SYSTEM = `你是一个意图判断器。用户可能是在请求生成图片，也可能只是闲聊中提到"画"或"图"这个字。

请判断以下用户消息是否真的在请求生成一张图片（AI 生图），并输出严格的 JSON：

{"wantImage": true|false, "prompt": "把用户的画面描述翻成自然的英文，适合文生图模型用"}

判断规则：
- 用户明确要求"生成/画/出/做"一张图像、插画、图 → wantImage=true
- 用户只是在聊天中提到"画风好看"/"画得真好"/"截图"/"表情包"/"这张图" → wantImage=false
- 用户描述的画面要翻译成英文 prompt：包含主体、动作、场景、风格、光照、画质关键词（masterpiece, best quality, highly detailed）
- prompt 必须包含安全性关键词：sfw, safe, wholesome, no nsfw
- 不要生成任何可能涉及裸露、性感、暴力、血腥、药物的画面，遇到这类请求时 wantImage=false
- prompt 为空字符串时 wantImage 必须为 false`;

/**
 * 给 prompt 追加安全关键词（保底层，不管 LLM 有没有加过）。
 * 用关键词集合做一次 contains 检测，避免重复追加。
 * keywords 是逗号分隔字符串，默认 'sfw, safe, wholesome, no nsfw'
 */
function enforceSafe(prompt: string, keywords = 'sfw, safe, wholesome, no nsfw'): string {
  const words = keywords.split(',').map((w) => w.trim().toLowerCase()).filter(Boolean);
  const lower = prompt.toLowerCase();
  const already = words.some((k) => lower.includes(k));
  if (already) return prompt;
  return `${prompt}, ${words.join(', ')}`;
}

/** 从 LLM 回复里安全提取 JSON */
function extractJson(text: string): { wantImage: boolean; prompt: string } | null {
  if (!text) return null;
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]);
    if (typeof j.wantImage !== 'boolean' || typeof j.prompt !== 'string') return null;
    return j;
  } catch {
    return null;
  }
}

/** 去掉开头的 @mention（QQ cleanContent 已把 <qqbot-at-user> 还原成 @昵称 ） */
function stripLeadingMentions(text: string): string {
  return text.replace(/^(?:@[^\s@]+\s+)+/g, '').trim();
}

function targetOf(msg: { channelId: string; groupOpenid?: string; userId: string }): string {
  return msg.groupOpenid || msg.channelId || msg.userId;
}
function isDm(msg: { channelId: string; groupOpenid?: string }): boolean {
  return !msg.groupOpenid && !!msg.channelId && msg.channelId.startsWith('c2c_');
}

const plugin: NewBotPlugin = {
  id: 'image-gen',
  name: 'AI 生图',
  description: 'LLM 意图判断 + 文生图：用户说要生成图片时自动触发（受 media.image.enabled 控制）',

  async setup() {},

  async onMessage(msg, ctx) {
    // 基线能力开关：media.image.enabled 关掉就整条链路短路
    const imgCfg = ctx.config.media?.image;
    if (!imgCfg?.enabled) return null;

    // 去掉开头的 @ 后：空消息/超长消息直接跳过（超长只做截断，不整条丢弃）
    const stripped = stripLeadingMentions(msg.content).slice(0, MAX_HINT_CHARS);
    if (!stripped) return null;

    // ① 粗筛：没有任何图像相关关键词就直接 pass
    if (!LOOSE_HINT_RE.test(stripped)) return null;

    const target = targetOf(msg);
    const dm = isDm(msg);

    // ② LLM 精判：判断 wantImage + 生成优化 prompt
    if (!imgCfg.llmJudge) return null; // 关掉 LLM 意图判断就整条链路不跑

    let decision: { wantImage: boolean; prompt: string } | null = null;
    try {
      const raw = await ctx.complete!(stripped, {
        system: INTENT_SYSTEM,
        temperature: 0.1, // 低温度，判断性输出要稳定
        maxTokens: 300,
      });
      decision = extractJson(raw);
    } catch (e: any) {
      logger.warn(`[image-gen] LLM 意图判断失败: ${e?.message ?? e}`);
      return null;
    }

    if (!decision || !decision.wantImage) {
      logger.debug(`[image-gen] LLM 判定非生图请求: "${stripped.slice(0, 50)}"`);
      return null;
    }

    const prompt = decision.prompt.trim();
    if (prompt.length < 5) {
      logger.debug(`[image-gen] prompt 太短（${prompt.length}字），静默拦截不让 LLM 接着跑`);
      return true;
    }

    // ③ 找生图 provider（优先用用户显式配置的）
    const found = findImageProvider(ctx.config.providers, imgCfg.providerId || undefined, imgCfg.modelId || undefined);
    if (!found) {
      logger.warn(`[image-gen] 无可用生图 provider，静默拦截消息（不让 LLM 管线接着瞎说话）`);
      return true;
    }

    logger.info(`[image-gen] 命中生图意图 raw="${stripped.slice(0, 40)}" → prompt="${prompt.slice(0, 60)}"`);

    // ⚠️ 文案只给通用反馈，不暴露 provider 名称、中转站、prompt 内容、内部错误
    await ctx.sendReply({
      channelId: target,
      content: '好嘞~ 马上给你画出来 🎨',
      replyMessageId: msg.id,
    });

    // ④ 调文生图（安全词来自 config.media.image.safeKeywords）
    const safePrompt = enforceSafe(prompt, imgCfg.safeKeywords);
    const t0 = Date.now();
    try {
      const { buffer, fileName } = await generateImage(found.provider, found.modelId, safePrompt, { timeoutMs: 120_000 });

      const MAX_BYTES = 5 * 1024 * 1024;
      if (buffer.length > MAX_BYTES) {
        await ctx.sendReply({
          channelId: target,
          content: '啊呀~ 这张图太大了发不出去，换个简单点的描述试试？',
          replyMessageId: msg.id,
        });
        return true;
      }

      // ⚠️ 图片不传 replyMessageId（传了会触发 QQ 40054005 去重）
      const ok = await ctx.sendImageBuffer?.(target, buffer, fileName, { dm, replyMessageId: undefined });
      if (!ok) {
        await ctx.sendReply({
          channelId: target,
          content: '诶？图片好像没发出去，再试一次吧~',
          replyMessageId: msg.id,
        });
      } else {
        logger.info(`[image-gen] OK ${buffer.length}B ${Date.now() - t0}ms prompt="${safePrompt.slice(0, 60)}"`);
      }
    } catch (e: any) {
      // 生图 API 挂了、超时等内部异常 → 日志里记一下，用户侧只给通用提示
      logger.warn(`[image-gen] 失败: ${e?.message ?? e}`);
      await ctx.sendReply({
        channelId: target,
        content: '呜哇~ 画失败了，再试一次吧~',
        replyMessageId: msg.id,
      });
    }
    return true;
  },
};

export default plugin;
export { plugin };
