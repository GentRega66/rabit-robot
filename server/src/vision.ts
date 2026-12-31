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
  /** 细分类型：sticker/meme/illustration/photo/screenshot/other */
  subtype?: string;
}

export interface VisionOverride {
  providerId?: string;
  modelId?: string;
}

/** subtype → kind 映射：只有 sticker/meme 算表情包，其余都是普通图片 */
const SUBTYPE_KIND: Record<string, 'sticker' | 'image'> = {
  sticker: 'sticker', meme: 'sticker',
  illustration: 'image', photo: 'image', screenshot: 'image', other: 'image',
};

function resolveVisionTarget(cfg: BotConfig, override?: VisionOverride) {
  const vision = cfg.vision;
  const provider =
    (override?.providerId ? cfg.providers.find((p) => p.id === override.providerId) : undefined) ??
    (vision.providerId ? cfg.providers.find((p) => p.id === vision.providerId) : undefined) ??
    getActiveProvider(cfg);
  const modelId = override?.modelId || vision.modelId || cfg.activeLLM.modelId || provider?.models?.[0]?.id || '';
  return { provider, modelId };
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
export function parseVisionOutput(raw: string): VisionResult {
  try {
    const match = raw.match(/\{[\s\S]*\}/);
    if (match) {
      const obj = JSON.parse(match[0]);
      const subtypeRaw = String(obj.subtype ?? '').trim().toLowerCase();
      // 优先用 subtype 推导 kind；没有 subtype 的旧格式回退到 obj.kind（兼容旧输出）
      const kind: 'sticker' | 'image' = SUBTYPE_KIND[subtypeRaw] ??
        (String(obj.kind ?? '').toLowerCase() === 'sticker' ? 'sticker' : 'image');
      const desc = String(obj.desc ?? obj.description ?? '').trim();
      if (desc) {
        let tags = normalizeStickerTags(obj.tags);
        if (kind === 'sticker' && !tags.length) tags = ['日常'];
        if (kind === 'image') tags = [];
        return { kind, desc: sanitizeText(desc), tags, subtype: subtypeRaw || undefined };
      }
    }
  } catch { /* JSON 格式不对，保守降级 */ }
  // Fallback：描述为空也返回 image + 原始文本（至少能让消息正文有描述）
  return { kind: 'image', desc: sanitizeText(raw), tags: [] };
}

/**
 * 识图提示词：先让模型细分 subtype，再由 subtype 推导 kind。
 * 二选一（sticker/image）实测误判太多，先分类再映射能显著降低普通图片被误判成表情包。
 */
function buildVisionPrompt(originalPrompt: string): string {
  return [
    '请用纯 JSON 格式返回，不要输出任何 JSON 以外的文字。格式严格如下：',
    '{"subtype":"sticker|meme|illustration|photo|screenshot|other","desc":"简短描述","tags":["开心"]}',
    '',
    '═══ 第一步：判断 subtype（只能从下面 6 个里选一个）═══',
    '- sticker：表情包。单个/少数角色的脸部或上半身夸张表情特写、Q版小人、卡通动物、emoji 式表情；画面简洁（纯色或简单背景），适合在聊天里单独甩出来表达情绪。',
    '- meme：梗图/斗图表情。带配字的搞笑图，图+文字一起玩梗（如角色表情配「血压飙升」「智商↓」、影视/游戏画面加一句吐槽字）。',
    '- illustration：插画、立绘、海报、壁纸、带完整场景的动漫图、多格漫画（超过 1 格分镜）。',
    '- photo：实拍照片（真人、物品、风景、拍屏幕）。',
    '- screenshot：截图——游戏界面、商店/购买/体力弹窗、结算界面、App/网页/播放器界面、聊天记录、长图/成绩单/年度总结。',
    '- other：其他。',
    '',
    '═══ 第二步：kind 由 subtype 决定 ═══',
    '- subtype 是 sticker 或 meme → kind = "sticker"',
    '- 其余（illustration / photo / screenshot / other）→ kind = "image"',
    '',
    '═══ 很容易误判成表情包的情况（必须判为 image）═══',
    '- 画面里有任何 UI 元素（按钮、数值、菜单、进度条、血条、购买选项、弹窗、播放控件）→ screenshot',
    '- 实拍照片（机械键盘、车内导航屏幕、医院病房、真人照片、物品特写）→ photo',
    '- 人物全身、有明显场景背景、没有夸张表情的动漫图 → illustration',
    '- 多格漫画/四格 → illustration（除非是单格 + 配字玩梗）',
    '- 长图、年度总结、成绩单 → screenshot',
    '- 实在拿不准 → other（即 image，宁可漏收也不要误收）',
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

/** 调视觉模型识别一张图（内部共用）：传入 dataUrl，返回结构化结果；失败返回 null */
async function classifyImageDataUrl(cfg: BotConfig, dataUrl: string): Promise<VisionResult | null> {
  const vision = cfg.vision;
  if (!vision?.enabled) return null;
  const { provider, modelId } = resolveVisionTarget(cfg);
  if (!provider?.apiKey || !modelId) {
    logger.warn('[vision] 没有可用的视觉 provider/model，跳过识图');
    return null;
  }
  try {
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
      return null;
    }
    logger.info(`[vision] ${provider.id}:${modelId} 识图完成 [${result.kind}${result.subtype ? '/' + result.subtype : ''}] → ${result.desc.slice(0, 60)}`);
    return result;
  } catch (e: any) {
    logger.warn('[vision] 识图失败（不影响回复）', e?.message ?? e);
    return null;
  }
}

/**
 * 逐张识图，返回带 kind 的结构化结果（失败/超限的会被跳过，永远不抛错）。
 */
export async function describeImages(cfg: BotConfig, images?: ChatImage[]): Promise<VisionResult[]> {
  const vision = cfg.vision;
  if (!vision?.enabled) return [];
  if (!images?.length) return [];

  const { provider, modelId } = resolveVisionTarget(cfg);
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
      const result = await classifyImageDataUrl(cfg, dataUrl);
      if (!result) continue;
      remember(img.url, result);
      out.push(result);
    } catch (e: any) {
      logger.warn('[vision] 识图失败（不影响回复）', e?.message ?? e);
    }
  }

  return out;
}

/**
 * 对已下载的图片 Buffer 识图（同一 URL 走缓存）。
 * 供调用方先做本地 dHash 预检：命中素材库就不调这个方法，未命中才交给模型判断类型/描述。
 */
export async function describeImageFromBuffer(
  cfg: BotConfig,
  url: string,
  buf: Buffer,
  mime = 'image/jpeg',
): Promise<VisionResult | null> {
  const hit = cache.get(url);
  if (hit) return hit;
  const dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
  const result = await classifyImageDataUrl(cfg, dataUrl);
  if (!result) return null;
  remember(url, result);
  return result;
}

/** 对本地 Buffer 跑一次识图（不走 URL 缓存）；重识别接口用 */
export async function describeImageBuffer(
  cfg: BotConfig,
  buf: Buffer,
  mime = 'image/jpeg',
  override?: VisionOverride,
): Promise<VisionResult | null> {
  if (!cfg.vision?.enabled) return null;
  const { provider, modelId } = resolveVisionTarget(cfg, override);
  if (!provider?.apiKey || !modelId) { logger.warn('[vision] 没有可用的视觉 provider/model，跳过识图'); return null; }
  try {
    const dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
    const raw = await visionChat(provider, { model: modelId, prompt: buildVisionPrompt(cfg.vision.prompt), dataUrls: [dataUrl], max_tokens: 200 });
    const result = parseVisionOutput(raw);
    logger.info(`[vision] ${provider.id}:${modelId} 重识别完成 [${result.kind}${result.subtype ? '/' + result.subtype : ''}] → ${result.desc.slice(0, 60)}`);
    return result;
  } catch (e: any) {
    logger.warn('[vision] 重识别失败（不影响回复）', e?.message ?? e);
    return null;
  }
}
