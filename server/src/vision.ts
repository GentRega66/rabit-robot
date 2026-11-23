/**
 * 识图：把消息里的图片下载下来，交给视觉模型生成一段文字描述，
 * 再把描述拼进消息正文。这样主模型即使不支持多模态也能"看懂"图片。
 *
 * 视觉 token 比文本贵得多，所以是否启用、用哪个模型、最多识几张、提示词
 * 全部做成配置项（config.vision），默认关闭。
 */
import type { BotConfig, ChatImage } from './types.js';
import { getActiveProvider } from './config.js';
import { visionChat } from './llm-provider.js';
import { logger } from './logger.js';

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_DESC_CHARS = 800;
const CACHE_LIMIT = 300;

/** 同一张图只识一次（QQ 图片链接稳定，重复消息/重试都能命中） */
const cache = new Map<string, string>();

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

function remember(url: string, text: string) {
  cache.set(url, text);
  if (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
}

/** 把模型输出压成一行，避免把换行带进聊天记录 */
function sanitize(text: string): string {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > MAX_DESC_CHARS ? `${one.slice(0, MAX_DESC_CHARS)}…` : one;
}

/**
 * 逐张识图，返回描述列表（失败/超限的会被跳过，永远不抛错）。
 */
export async function describeImages(cfg: BotConfig, images?: ChatImage[]): Promise<string[]> {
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
  const out: string[] = [];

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
        prompt: vision.prompt,
        dataUrls: [dataUrl],
        // 描述要足够细才准（文字/表情包/截图信息都靠这一轮提取）
        max_tokens: 600,
      });
      const desc = sanitize(raw);
      if (!desc) {
        logger.warn('[vision] 模型返回空描述，已跳过');
        continue;
      }
      remember(img.url, desc);
      logger.info(`[vision] ${provider.id}:${modelId} 识图完成 → ${desc.slice(0, 60)}`);
      out.push(desc);
    } catch (e: any) {
      logger.warn('[vision] 识图失败（不影响回复）', e?.message ?? e);
    }
  }

  return out;
}
