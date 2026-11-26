/**
 * 语音合成（TTS）
 *
 * 模型统一从「模型设置」的 Provider 列表里选，这里不再单独配置地址和 Key。
 * 选了 Provider 模型就优先用它，失败自动回退微软 Edge（免费、无需 Key）。
 *
 * 输出统一为 mp3：QQ 官方富媒体接口的语音类型支持 silk / mp3 / wav，
 * 且 mp3 体积小，短句一般几十到几百 KB，可以直接二进制上传。
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { DATA_DIR } from './paths.js';
import { logger } from './logger.js';
import { recordUsage } from './usage.js';
import type { LLMProvider, TtsConfig } from './types.js';

export interface TtsAudio {
  data: Buffer;
  mime: string;
  fileName: string;
}

/** 去掉念出来很怪的东西：图片标记、链接、Markdown 符号 */
export function cleanForSpeech(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[(?:img|sticker):[^\]]*\]/gi, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[*_`#>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 合成语音；失败返回 null（调用方只发文字即可） */
export async function synthesize(
  text: string,
  cfg: TtsConfig,
  providers: LLMProvider[] = [],
): Promise<TtsAudio | null> {
  const clean = cleanForSpeech(text).slice(0, Math.max(1, cfg.maxChars));
  if (!clean) return null;

  if (cfg.engine === 'fish') {
    if (cfg.fish?.apiKey && cfg.fish.voiceId) {
      try {
        return await synthesizeFish(clean, cfg.fish);
      } catch (e: any) {
        logger.warn(`[tts] Fish Audio 合成失败，回退 Edge：${String(e?.message ?? e).slice(0, 160)}`);
      }
    }
  } else {
    const sel = cfg.provider;
    const provider = sel?.providerId
      ? providers.find((p) => p.id === sel.providerId)
      : undefined;
    if (provider?.apiKey && sel.modelId) {
      try {
        return await synthesizeProvider(
          clean, provider, sel.modelId, sel.voice, sel.style, sel.sampleFile,
        );
      } catch (e: any) {
        logger.warn(`[tts] ${provider.name} 合成失败，回退 Edge：${String(e?.message ?? e).slice(0, 160)}`);
      }
    }
  }

  try {
    return await synthesizeEdge(clean, cfg.edge);
  } catch (e: any) {
    logger.warn(`[tts] Edge 合成失败：${String(e?.message ?? e).slice(0, 160)}`);
    return null;
  }
}

/** 语音按字符计费，单独记录；MiMo 若返回 usage，也一并记 Token */
function recordTts(
  source: { providerId: string; providerName: string; protocol: string },
  model: string,
  chars: number,
  usage?: { inputTokens: number; outputTokens: number; totalTokens: number } | null,
) {
  recordUsage({
    providerId: source.providerId,
    providerName: source.providerName,
    protocol: source.protocol,
    model,
    kind: 'tts',
    inputTokens: usage?.inputTokens ?? 0,
    outputTokens: usage?.outputTokens ?? 0,
    totalTokens: usage?.totalTokens ?? 0,
    requests: 1,
    // TTS 通常不返回 token usage，不要按“缺失 usage”告警
    missingUsage: 0,
    chars,
  });
}

async function synthesizeEdge(text: string, edge: TtsConfig['edge']): Promise<TtsAudio> {
  const tts = new MsEdgeTTS({ synthesisTimeoutMs: 20_000, connectionTimeoutMs: 10_000 });
  try {
    await tts.setMetadata(
      edge?.voice || 'zh-CN-XiaoxiaoNeural',
      OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3,
    );
    const { audioStream } = tts.toStream(text, {
      rate: edge?.rate || 'default',
      pitch: edge?.pitch || 'default',
      volume: edge?.volume || 'default',
    });
    const data = await collect(audioStream, 20_000);
    if (!data.length) throw new Error('返回了空音频');
    const voice = edge?.voice || 'zh-CN-XiaoxiaoNeural';
    recordTts({ providerId: 'edge-tts', providerName: 'Edge TTS', protocol: 'edge' }, voice, text.length);
    return { data, mime: 'audio/mpeg', fileName: 'voice.mp3' };
  } finally {
    tts.close();
  }
}

/**
 * 用「模型设置」里的 Provider 合成：
 * - MiMo：OpenAI 兼容的 chat/completions，音频在 message.audio.data
 * - 其他：标准 OpenAI /audio/speech
 */
async function synthesizeProvider(
  text: string,
  provider: LLMProvider,
  modelId: string,
  voice: string,
  style: string,
  sampleFile: string,
): Promise<TtsAudio> {
  const base = provider.baseUrl.replace(/\/+$/, '');
  const isMimo = /mimo/i.test(base) || /^mimo/i.test(modelId);
  const tone = (style ?? '').trim();

  if (isMimo) {
    const url = /\/chat\/completions$/.test(base) ? base : `${base}/chat/completions`;
    const messages = [
      ...(tone ? [{ role: 'user', content: tone }] : []),
      { role: 'assistant', content: text },
    ];
    // voiceclone 模型：每次请求直接带参考音频（mp3/wav 的 base64 data URL）
    const isClone = /voiceclone/i.test(modelId);
    const voiceValue = isClone ? loadSampleDataUrl(sampleFile) : (voice || 'mimo_default');
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'api-key': provider.apiKey, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: modelId,
        messages,
        audio: { format: 'mp3', voice: voiceValue },
      }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status} ${body.slice(0, 160)}`);
    }
    const d: any = await res.json().catch(() => ({}));
    const b64 = d?.choices?.[0]?.message?.audio?.data;
    if (typeof b64 !== 'string' || !b64) throw new Error('响应里没有音频数据');
    const data = Buffer.from(b64, 'base64');
    if (!data.length) throw new Error('音频数据为空');
    const u = d?.usage;
    const usage = u
      ? {
          inputTokens: Number(u.input_tokens ?? u.prompt_tokens) || 0,
          outputTokens: Number(u.output_tokens ?? u.completion_tokens) || 0,
          totalTokens: Number(u.total_tokens) || 0,
        }
      : null;
    recordTts(
      { providerId: provider.id, providerName: provider.name, protocol: provider.protocol },
      modelId,
      text.length,
      usage,
    );
    return { data, mime: 'audio/mpeg', fileName: 'voice.mp3' };
  }

  const url = /\/audio\/speech$/.test(base) ? base : `${base}/audio/speech`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${provider.apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: modelId,
      input: text,
      voice: voice || 'alloy',
      response_format: 'mp3',
      ...(tone ? { instructions: tone } : {}),
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} ${body.slice(0, 160)}`);
  }
  const data = Buffer.from(await res.arrayBuffer());
  if (!data.length) throw new Error('音频数据为空');
  recordTts(
    { providerId: provider.id, providerName: provider.name, protocol: provider.protocol },
    modelId,
    text.length,
  );
  return { data, mime: 'audio/mpeg', fileName: 'voice.mp3' };
}

/** Fish Audio：上传过一次的持久音色，只需传 reference_id */
async function synthesizeFish(
  text: string,
  fish: TtsConfig['fish'],
): Promise<TtsAudio> {
  const res = await fetch('https://api.fish.audio/v1/tts', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${fish.apiKey}`,
      'content-type': 'application/json',
      model: fish.model || 's2.1-pro-free',
    },
    body: JSON.stringify({
      text,
      reference_id: fish.voiceId,
      format: 'mp3',
    }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} ${body.slice(0, 160)}`);
  }
  const data = Buffer.from(await res.arrayBuffer());
  if (!data.length) throw new Error('音频数据为空');
  const model = fish.model || 's2.1-pro-free';
  recordTts({ providerId: 'fish', providerName: 'Fish Audio', protocol: 'fish' }, model, text.length);
  return { data, mime: 'audio/mpeg', fileName: 'voice.mp3' };
}

/** 读取 data/tts 下的参考音频，转成 MiMo voiceclone 需要的 data URL */
function loadSampleDataUrl(file: string): string {
  const name = path.basename(String(file ?? ''));
  if (!name) throw new Error('voiceclone 需要先上传参考音频');
  const p = path.join(DATA_DIR, 'tts', name);
  if (!fs.existsSync(p)) throw new Error('参考音频不存在，请重新上传');
  const buf = fs.readFileSync(p);
  if (!buf.length) throw new Error('参考音频为空');
  // MiMo 限制整个 base64 字符串不超过 10MB
  if (buf.length > 7 * 1024 * 1024) throw new Error('参考音频太大，请控制在 7MB 以内');
  const mime = name.toLowerCase().endsWith('.wav') ? 'audio/wav' : 'audio/mpeg';
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function collect(stream: Readable, timeoutMs: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => {
      stream.destroy();
      reject(new Error('合成超时'));
    }, timeoutMs);
    timer.unref?.();

    stream.on('data', (c: Buffer | string) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    stream.on('end', () => {
      clearTimeout(timer);
      resolve(Buffer.concat(chunks));
    });
    stream.on('error', (e: Error) => {
      clearTimeout(timer);
      reject(e);
    });
  });
}
