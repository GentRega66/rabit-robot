/**
 * 表情包批量打标：用当前激活的 LLM 给素材库里的表情包补固定词表标签 + 简短描述。
 * 供管理页「重新打标」接口调用（主库 + 子 bot 库）。
 */
import type { BotConfig, MediaItem } from './types.js';
import { getActiveProvider } from './config.js';
import { chat } from './llm-provider.js';
import { logger } from './logger.js';
import { normalizeStickerTags, stickerTagPromptList } from './sticker-tags.js';

export interface StickerClassifyResult {
  tags: string[];
  desc: string;
}

/** 可选：覆盖打标用的 provider/model（activeLLM 不可用时用备用模型） */
export interface StickerModelOverride {
  providerId?: string;
  modelId?: string;
}

const BATCH_SIZE = 10;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 用当前激活的 LLM（或 override 指定的 provider/model）批量给表情包打标签 + 写简短描述（每批 10 条） */
export async function classifyStickers(
  cfg: BotConfig,
  items: MediaItem[],
  override?: StickerModelOverride,
): Promise<Map<string, StickerClassifyResult>> {
  const out = new Map<string, StickerClassifyResult>();
  if (!items.length) return out;

  const provider =
    (override?.providerId ? cfg.providers.find((p) => p.id === override.providerId) : undefined) ?? getActiveProvider(cfg);
  const modelId = override?.modelId || cfg.activeLLM?.modelId || provider?.models?.[0]?.id || '';
  if (!provider?.apiKey || !modelId) {
    logger.warn('[sticker-tagger] 没有可用的 LLM provider/model，跳过批量打标');
    return out;
  }

  const systemPrompt = [
    '你是表情包分类助手。根据每条表情包的画面描述，从固定词表里选出 1-3 个最贴切的标签（只能从词表里选，不要自创），并给出一句不超过 20 字的简短描述（说清画面主体 + 表情/情绪；不要编号、不要 Markdown）。',
    '',
    '固定词表（格式「标签：含义」）：',
    stickerTagPromptList(),
    '',
    '只输出严格的 JSON 数组，不要输出任何 JSON 以外的文字，格式如下：',
    '[{"i":1,"tags":["开心"],"desc":"..."}]',
    'i 是条目序号（对应输入里的编号 1、2、3…）。',
  ].join('\n');

  for (let start = 0; start < items.length; start += BATCH_SIZE) {
    if (start > 0) await sleep(200); // 防限流
    const batch = items.slice(start, start + BATCH_SIZE);
    const userContent = batch
      .map((it, idx) => `${idx + 1}. ${String(it.description ?? '').slice(0, 300)}`)
      .join('\n');
    try {
      const raw = await chat(provider, {
        model: modelId,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent },
        ],
        max_tokens: 1200,
        temperature: 0,
      });
      const a = raw.indexOf('[');
      const b = raw.lastIndexOf(']');
      if (a < 0 || b <= a) {
        logger.warn(`[sticker-tagger] 模型返回不是 JSON 数组，跳过这一批: ${raw.slice(0, 120)}`);
        continue;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw.slice(a, b + 1));
      } catch (e: any) {
        logger.warn(`[sticker-tagger] JSON 解析失败，跳过这一批: ${e?.message ?? e}`);
        continue;
      }
      if (!Array.isArray(parsed)) {
        logger.warn('[sticker-tagger] 模型返回的不是数组，跳过这一批');
        continue;
      }
      for (let k = 0; k < parsed.length; k++) {
        try {
          const x = parsed[k] as any;
          if (!x || typeof x !== 'object') continue;
          const i = Number(x.i);
          const it = Number.isFinite(i) && i >= 1 && i <= batch.length ? batch[i - 1] : batch[k];
          if (!it) continue;
          const tags = normalizeStickerTags(x.tags);
          if (!tags.length) continue;
          const desc = String(x.desc ?? '').trim().slice(0, 60);
          out.set(it.id, { tags, desc });
        } catch (e: any) {
          logger.debug(`[sticker-tagger] 单条解析失败（忽略）: ${e?.message ?? e}`);
        }
      }
    } catch (e: any) {
      logger.warn(`[sticker-tagger] 这一批调用失败，跳过: ${e?.message ?? e}`);
    }
  }

  return out;
}
