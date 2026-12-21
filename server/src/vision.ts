/**
 * 识图：把消息里的图片下载下来，交给视觉模型生成一段精简描述并判断类型，
 * 再把描述拼进消息正文。这样主模型即使不支持多模态也能"看懂"图片。
 *
 * 视觉 token 比文本贵得多，所以是否启用、用哪个模型、最多识几张、提示词
 * 全部做成配置项（config.vision），默认关闭。
 */
import type { BotConfig, ChatImage } from './types.js';
import { getActiveProvider } from './config.js';
import { visionChat } from './llm-provider.js';
import { logger } from './logger.js';
import { normalizeStickerTags, stickerTagPromptList } from './sticker-tags.js';

const MAX_BYTES = 8 * 1024 * 1024;
/** 素材描述上限：60 字一句话，够用且不占 prompt 上下文（标签另存 tags 字段） */
const MAX_DESC_CHARS = 60;
const CACHE_LIMIT = 300;

/** 同一张图只识一次（QQ 图片链接稳定，重复消息/重试都能命中） */
const cache = new Map<string, VisionResult>();

export interface VisionResult {
  /** 简短描述，一句话（≤60 字） */
  desc: string;
  /** 素材类型：表情包（用于对话中表达情绪） / 普通图片（分享场景/内容） */
  kind: 'sticker' | 'image';
  /** 固定词表标签（kind=sticker 时 1-3 个，kind=image 时为空数组） */
  tags: string[];
}

function normalizeUrl(url: string): string {
  return url.startsWith('//') ? `https:${url}` : url;
}

export async function imageToDataUrl(url: string): Promise<string> {
  const resp = await fetch(normalizeUrl(url), {
    headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) RabbitRobot/0.1' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!resp.ok) throw new Error(`下载图片失败 HTTP ${resp.status}`);
  const mime = (resp.headers.get('content-type') ?? 'image/jpeg').split(';')[0].trim() || 'image/jpeg';
  const buf = Buffer.from(await resp.arrayBuffer());
  if (buf.byteLength > MAX_BYTES) throw new Error(`图片太大（${(buf.byteLength / 1024 / 1024).toFixed(1)}MB）`);
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function remember(url: string, result: VisionResult) {
  cache.set(url, result);
  if (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
}

function sanitizeText(text: string): string {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > MAX_DESC_CHARS ? `${one.slice(0, MAX_DESC_CHARS)}…` : one;
}

/**
 * 把模型输出解析成 VisionResult。
 * 解析失败时保守降级为 image（错判成 image 只是漏收一个表情包，
 * 错判成 sticker 会污染素材库导致模型滥用不合适的素材）。
 */
function parseVisionOutput(raw: string): VisionResult {
  try {
    const match = raw.match(/\{[\s\S]*\}/);
    if (match) {
      const obj = JSON.parse(match[0]);
      // 严格判断：只有明确写了 sticker 才认，其他一律 image
      const kind = String(obj.kind ?? '').toLowerCase() === 'sticker' ? 'sticker' : 'image';
      const desc = String(obj.desc ?? obj.description ?? '').trim();
      if (desc) {
        let tags = normalizeStickerTags(obj.tags);
        if (kind === 'sticker' && !tags.length) tags = ['日常'];
        if (kind === 'image') tags = [];
        return { kind, desc: sanitizeText(desc), tags };
      }
    }
  } catch { /* JSON 格式不对，保守降级 */ }
  // Fallback：描述为空也返回 image + 原始文本（至少能让消息正文有描述）
  return { kind: 'image', desc: sanitizeText(raw), tags: [] };
}

/**
 * 识图提示词：让模型输出精简 JSON，同时精准判断类型。
 * 判断标准严格——表情包必须同时满足"用于回复情绪"和"有明显情绪表达"。
 */
function buildVisionPrompt(originalPrompt: string): string {
  return [
    '请用纯 JSON 格式返回，不要输出任何 JSON 以外的文字。格式严格如下：',
    '{"kind":"sticker 或 image","desc":"简短描述","tags":["开心"]}',
    '',
    '═══ kind 判断规则（非常重要，仔细看正反例）═══',
    '',
    '判为 sticker 的充要条件（必须同时满足）：',
    '① 画面主体是一个或少数几个角色的脸部/上半身特写，重点在表情或夸张姿势',
    '② 有明显的情绪表达（震惊、无语、得意、崩溃、搞怪脸、狗头、滑稽等）',
    '③ 适合在聊天中"单独发送来表达情绪"，不需要搭配上下文就能懂',
    '',
    '【sticker 正面例子】：',
    '- 极简线条画一个脸 + 配字"awsl""淦""离谱"',
    '- 卡通人物捂着脸崩溃、翻白眼、震惊脸的特写',
    '- 狗头、滑稽、流泪猫猫头等 meme 脸',
    '- 有幽默配字的梗图（表情包 + 文字组合）',
    '',
    '【判为 image 的反面例子（这些绝对不是表情包）】：',
    '- 完整场景/背景的插画（即使画面里有人物）',
    '- 人物全身立绘、半身海报（没有夸张表情）',
    '- 风景照片、物品照片、键盘照片、室内照片',
    '- 游戏截图、网页截图、手机截图',
    '- 有故事性的多格漫画（不是单格梗图）',
    '- Q 版但没有夸张表情/配字的角色画',
    '',
    '简单记：能在群里单独甩出来表达情绪 ≈ sticker；其他一律 image。',
    '',
    '═══ desc 要求═══',
    '- 一句话、不超过 30 字',
    '- 说清画面主体 + 表情/情绪',
    '- 图中配字可精简引用',
    '- 不要编号、不要 Markdown、不要「这是一张…」套话',
    '',
    '═══ tags 要求═══',
    '- kind 为 sticker 时，从下面的固定词表里选 1-3 个最贴切的标签（只能从词表里选，不要自创）',
    '- kind 为 image 时 tags 必须是空数组 []',
    '',
    '固定词表（格式「标签：含义」）：',
    stickerTagPromptList(),
  ].join('\n');
}

/**
 * 逐张识图，返回带 kind 的结构化结果（失败/超限的会被跳过，永远不抛错）。
 */
export async function describeImages(cfg: BotConfig, images?: ChatImage[]): Promise<VisionResult[]> {
  const vision = cfg.vision;
  if (!vision?.enabled) return [];
  if (!images?.length) return [];

  const provider =
    (vision.providerId ? cfg.providers.find((p) => p.id === vision.providerId) : undefined) ?? getActiveProvider(cfg);
  const modelId = vision.modelId || cfg.activeLLM.modelId || provider?.models?.[0]?.id || '';
  if (!provider?.apiKey || !modelId) {
    logger.warn('[vision] 没有可用的视觉 provider/model，跳过识图');
    return [];
  }

  const picked = images.slice(0, Math.max(1, vision.maxImages));
  const out: VisionResult[] = [];

  for (const img of picked) {
    if (!img?.url) continue;
    const hit = cache.get(img.url);
    if (hit) {
      out.push(hit);
      continue;
    }
    try {
      const dataUrl = await imageToDataUrl(img.url);
      const raw = await visionChat(provider, {
        model: modelId,
        prompt: buildVisionPrompt(vision.prompt),
        dataUrls: [dataUrl],
        // JSON 输出不需要太长
        max_tokens: 200,
      });
      const result = parseVisionOutput(raw);
      if (!result.desc) {
        logger.warn('[vision] 模型返回空描述，已跳过');
        continue;
      }
      remember(img.url, result);
      logger.info(`[vision] ${provider.id}:${modelId} 识图完成 [${result.kind}] → ${result.desc.slice(0, 60)}`);
      out.push(result);
    } catch (e: any) {
      logger.warn('[vision] 识图失败（不影响回复）', e?.message ?? e);
    }
  }

  return out;
}
