/**
 * LLM Provider 抽象 —— 支持四种协议
 *
 *   openai-chat      →  /chat/completions    (deepseek / openai / 大多数中转站)
 *   openai-response  →  /responses            (openai 新 API)
 *   anthropic-messages → /v1/messages         (anthropic claude)
 *   gemini-generate   →  /v1beta/models/:id:generateContent   (google gemini)
 *
 * 以及各协议的 /models 端点用于 discover 可用模型
 */
import OpenAI from 'openai';
import type { DiscoveredModel, LLMProvider, ProviderProtocol } from './types.js';
import { logger } from './logger.js';
import { recordUsage, type UsageKind } from './usage.js';

/** 上游返回的 token 数（统一成 input/output/total） */
interface UsageNumbers {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

interface RawCall {
  text: string;
  usage: UsageNumbers | null;
}

function n(v: unknown): number {
  const x = Number(v);
  return Number.isFinite(x) && x > 0 ? Math.round(x) : 0;
}

function makeUsage(input: unknown, output: unknown, total?: unknown): UsageNumbers | null {
  const i = n(input);
  const o = n(output);
  const t = n(total) || i + o;
  if (!i && !o && !t) return null;
  return { inputTokens: i, outputTokens: o, totalTokens: t };
}

/** OpenAI chat/completions 与 responses 的 usage 字段兼容 */
function usageOpenAI(u: any): UsageNumbers | null {
  if (!u || typeof u !== 'object') return null;
  return makeUsage(u.prompt_tokens ?? u.input_tokens, u.completion_tokens ?? u.output_tokens, u.total_tokens);
}

/**
 * 中转站报错时尝试从错误体里提取 usage。
 * 我们的错误格式是 `${status}: ${response body}`，中转站有时候会在 JSON 错误体里夹带 usage
 * （尤其是 400 违规 / 429 限流时模型已跑了思考但正文为空）。
 */
function tryParseUsageFromError(e: unknown): { usage: UsageNumbers | null } {
  if (!e) return { usage: null };
  const msg = (e as any).message ?? String(e);
  const jsonMatch = msg.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const j = JSON.parse(jsonMatch[0]);
      const u = j?.usage ?? j?.error?.usage;
      if (u && (u.prompt_tokens || u.input_tokens)) {
        return { usage: usageOpenAI(u) };
      }
      const gm = j?.usageMetadata;
      if (gm && (gm.promptTokenCount || gm.candidatesTokenCount)) {
        return { usage: usageGemini(gm) };
      }
    } catch { /* JSON 不完整，忽略 */ }
  }
  return { usage: null };
}

function usageAnthropic(u: any): UsageNumbers | null {
  if (!u || typeof u !== 'object') return null;
  const input = n(u.input_tokens) + n(u.cache_creation_input_tokens) + n(u.cache_read_input_tokens);
  return makeUsage(input, u.output_tokens);
}

function usageGemini(u: any): UsageNumbers | null {
  if (!u || typeof u !== 'object') return null;
  return makeUsage(u.promptTokenCount, u.candidatesTokenCount, u.totalTokenCount);
}

/** 把一次调用记到「Provider + 模型 + 用途」桶里，不同模型永不混算 */
function record(p: LLMProvider, model: string, kind: UsageKind, usage: UsageNumbers | null, extra?: {
  requests?: number;
  missingUsage?: number;
  chars?: number;
}) {
  recordUsage({
    providerId: p.id,
    providerName: p.name,
    protocol: p.protocol,
    model,
    kind,
    inputTokens: usage?.inputTokens ?? 0,
    outputTokens: usage?.outputTokens ?? 0,
    totalTokens: usage?.totalTokens ?? 0,
    requests: extra?.requests,
    usageReturned: !!usage,
    missingUsage: extra?.missingUsage,
    chars: extra?.chars,
  });
}

// ============ 协议到 discover endpoint 的映射 ============
function discoverUrl(protocol: ProviderProtocol, baseUrl: string): string {
  // 去掉尾部 / 统一处理
  const u = baseUrl.replace(/\/+$/, '');
  switch (protocol) {
    case 'openai-chat':
    case 'openai-response':
      return `${u}/models`;
    case 'anthropic-messages':
      // Anthropic 没有标准 /models，返回 [] 让前端手动填
      return '';
    case 'gemini-generate':
      return `https://generativelanguage.googleapis.com/v1beta/models`;
  }
}

// ============ discover 可用模型 ============
export async function discoverModels(p: LLMProvider): Promise<DiscoveredModel[]> {
  const url = discoverUrl(p.protocol, p.baseUrl);
  if (!url) return []; // 没有 discover endpoint

  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (p.apiKey) {
    if (p.protocol === 'anthropic-messages') headers['x-api-key'] = p.apiKey;
    else headers['authorization'] = `Bearer ${p.apiKey}`;
  }

  try {
    const resp = await fetch(
      p.protocol === 'gemini-generate' ? `${url}?key=${encodeURIComponent(p.apiKey)}` : url,
      { headers },
    );
    if (!resp.ok) {
      const body = await resp.text().catch(() => '');
      throw new Error(`HTTP ${resp.status}: ${body.slice(0, 200)}`);
    }
    const json: any = await resp.json();

    switch (p.protocol) {
      case 'openai-chat':
      case 'openai-response':
        // OpenAI: { data: [{id, owned_by, ...}] }
        if (Array.isArray(json.data)) {
          return json.data.map((m: any) => ({
            id: m.id,
            name: m.id,
            owned_by: m.owned_by,
            contextWindow: m.context_length,
            capabilities: extractCapabilities(m.id),
          }));
        }
        return [];

      case 'gemini-generate':
        // Gemini: { models: [{name, displayName, inputTokenLimit, outputTokenLimit, supportedGenerationMethods}] }
        if (Array.isArray(json.models)) {
          return json.models.map((m: any) => ({
            id: m.name?.replace(/^models\//, ''),
            name: m.displayName,
            description: m.description,
            contextWindow: m.inputTokenLimit,
            maxOutputTokens: m.outputTokenLimit,
            capabilities: m.supportedGenerationMethods,
          }));
        }
        return [];

      case 'anthropic-messages':
        return []; // 无 discover endpoint
    }
  } catch (e: any) {
    logger.warn(`[llm-provider] discover ${p.id} (${p.protocol}) 失败:`, e?.message ?? e);
    throw e;
  }
}

function extractCapabilities(modelId: string): string[] {
  const caps: string[] = ['chat'];
  const id = modelId.toLowerCase();
  if (id.includes('vision') || id.includes('vl')) caps.push('vision');
  if (id.includes('embed')) caps.push('embedding');
  if (id.includes('whisper')) caps.push('audio');
  if (id.includes('dall') || id.includes('image')) caps.push('image');
  return caps;
}

// ============ 协议到 OpenAI SDK compatibility 映射 ============
/**
 * 把我们的 LLMProvider + ActiveLLM 组合成一个 OpenAI SDK client
 * 大多数情况足够用（OpenAI-compatible 中转站 / deepseek / openai 都能直接用）
 *
 * Anthropic / Gemini 需要走各自的 SDK，这里返回 null 表示协议不兼容
 */
export function makeOpenAIClient(p: LLMProvider): OpenAI | null {
  if (p.protocol !== 'openai-chat') return null;
  return new OpenAI({ apiKey: p.apiKey || undefined, baseURL: p.baseUrl });
}

// ============ chat 调用（协议路由） ============
export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: 'auto' | 'low' | 'high' } };

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'developer';
  /** 纯文本，或 OpenAI 多模态 parts（图片直传用） */
  content: string | ContentPart[];
}

/** 把多模态 content 退化成纯文本（非视觉协议用） */
function asText(content: string | ContentPart[]): string {
  if (typeof content === 'string') return content;
  return content
    .filter((p): p is Extract<ContentPart, { type: 'text' }> => p.type === 'text')
    .map((p) => p.text)
    .join('\n');
}

export interface ChatOptions {
  model: string;
  messages: ChatMessage[];
  max_tokens?: number;
  temperature?: number;
  /** 思考强度：部分推理模型/中转站要求传，空则不传 */
  reasoning_effort?: string;
}

/**
 * 中转站/网关偶发连接被重置时（日志表现为 "fetch failed"），
 * 重试 2 次能救回大部分请求；HTTP 错误（4xx/5xx）不重试，直接抛给上层。
 */
async function fetchWithRetry(url: string, init: RequestInit, retries = 2): Promise<Response> {
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return await fetch(url, init);
    } catch (e) {
      lastErr = e;
      if (i < retries) await new Promise((r) => setTimeout(r, 600 * (i + 1)));
    }
  }
  throw lastErr;
}

export async function chat(p: LLMProvider, opts: ChatOptions): Promise<string> {
  let r: RawCall;
  try {
    switch (p.protocol) {
      case 'openai-chat':
      case 'openai-response':
        r = await chatOpenAI(p, opts);
        break;
      case 'anthropic-messages':
        r = await chatAnthropic(p, opts);
        break;
      case 'gemini-generate':
        r = await chatGemini(p, opts);
        break;
      default:
        throw new Error(`不支持的协议: ${p.protocol}`);
    }
  } catch (e) {
    // HTTP 失败时中转站可能已经消耗了 token（思考吃光、429 限流等）。
    // 尝试从错误响应体里解析 usage，能拿到就按实际记录；否则记 missing。
    const parsed = tryParseUsageFromError(e);
    record(p, opts.model, 'chat', parsed.usage, { requests: 1, missingUsage: parsed.usage ? 0 : 1 });
    throw e;
  }
  record(p, opts.model, 'chat', r.usage);
  return r.text;
}

// ============ 识图（多模态）：把图片喂给视觉模型，拿回一段文字描述 ============
export interface VisionOptions {
  model: string;
  prompt: string;
  /** data:image/jpeg;base64,xxx */
  dataUrls: string[];
  max_tokens?: number;
}

export async function visionChat(p: LLMProvider, opts: VisionOptions): Promise<string> {
  let r: RawCall;
  try {
    switch (p.protocol) {
      case 'openai-chat':
        r = await visionOpenAI(p, opts, false);
        break;
      case 'openai-response':
        r = await visionOpenAI(p, opts, true);
        break;
      case 'anthropic-messages':
        r = await visionAnthropic(p, opts);
        break;
      case 'gemini-generate':
        r = await visionGemini(p, opts);
        break;
      default:
        throw new Error(`不支持的协议: ${p.protocol}`);
    }
  } catch (e) {
    const parsed = tryParseUsageFromError(e);
    record(p, opts.model, 'vision', parsed.usage, { requests: 1, missingUsage: parsed.usage ? 0 : 1 });
    throw e;
  }
  record(p, opts.model, 'vision', r.usage);
  return r.text;
}

function splitDataUrl(dataUrl: string): { mime: string; data: string } {
  const m = /^data:([^;]+);base64,(.*)$/s.exec(dataUrl);
  return m ? { mime: m[1], data: m[2] } : { mime: 'image/jpeg', data: dataUrl };
}

async function visionOpenAI(p: LLMProvider, opts: VisionOptions, responsesApi: boolean): Promise<RawCall> {
  const base = p.baseUrl.replace(/\/+$/, '');
  const body = responsesApi
    ? {
        model: opts.model,
        input: [{
          role: 'user',
          content: [
            { type: 'input_text', text: opts.prompt },
            ...opts.dataUrls.map((url) => ({ type: 'input_image', image_url: url })),
          ],
        }],
        max_output_tokens: opts.max_tokens ?? 300,
      }
    : {
        model: opts.model,
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: opts.prompt },
            ...opts.dataUrls.map((url) => ({ type: 'image_url', image_url: { url } })),
          ],
        }],
        max_tokens: opts.max_tokens ?? 300,
        temperature: 0.2,
      };

  const resp = await fetch(responsesApi ? `${base}/responses` : `${base}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${p.apiKey}` },
    body: JSON.stringify(body),
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(`${resp.status}: ${text.slice(0, 300)}`);
  }
  const json: any = await resp.json();
  const text = responsesApi
    ? (json?.output_text ?? json?.output?.[0]?.content?.[0]?.text ?? '').trim()
    : (json?.choices?.[0]?.message?.content ?? '').trim();
  return { text, usage: usageOpenAI(json?.usage) };
}

async function visionAnthropic(p: LLMProvider, opts: VisionOptions): Promise<RawCall> {
  const content: any[] = [{ type: 'text', text: opts.prompt }];
  for (const url of opts.dataUrls) {
    const { mime, data } = splitDataUrl(url);
    content.push({ type: 'image', source: { type: 'base64', media_type: mime, data } });
  }
  const resp = await fetch(`${p.baseUrl.replace(/\/+$/, '')}/v1/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': p.apiKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: opts.model,
      max_tokens: opts.max_tokens ?? 300,
      messages: [{ role: 'user', content }],
    }),
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(`${resp.status}: ${text.slice(0, 300)}`);
  }
  const json: any = await resp.json();
  return {
    text: (json?.content?.map((b: any) => b.text ?? '').join('') ?? '').trim(),
    usage: usageAnthropic(json?.usage),
  };
}

async function visionGemini(p: LLMProvider, opts: VisionOptions): Promise<RawCall> {
  const parts: any[] = [{ text: opts.prompt }];
  for (const url of opts.dataUrls) {
    const { mime, data } = splitDataUrl(url);
    parts.push({ inline_data: { mime_type: mime, data } });
  }
  const resp = await fetch(
    `${p.baseUrl.replace(/\/+$/, '')}/v1beta/models/${opts.model}:generateContent?key=${encodeURIComponent(p.apiKey)}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: { maxOutputTokens: opts.max_tokens ?? 300, temperature: 0.2 },
      }),
    },
  );
  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(`${resp.status}: ${text.slice(0, 300)}`);
  }
  const json: any = await resp.json();
  return {
    text: (json?.candidates?.[0]?.content?.parts?.map((x: any) => x.text).join('') ?? '').trim(),
    usage: usageGemini(json?.usageMetadata),
  };
}

// ============ 带工具调用的 chat（仅 openai-chat 协议） ============
export interface ToolSpec {
  name: string;
  description?: string;
  /** JSON Schema（OpenAI function parameters） */
  parameters?: any;
}

/**
 * 允许模型通过 function calling 调用外部工具（DSH 工具桥接）。
 * 其它协议暂不支持 tools，退回普通 chat。
 */
export async function chatWithTools(
  p: LLMProvider,
  opts: ChatOptions,
  tools: ToolSpec[],
  callTool: (name: string, args: any) => Promise<unknown>,
): Promise<string> {
  if (p.protocol !== 'openai-chat' || tools.length === 0) return chat(p, opts);

  const url = `${p.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    authorization: `Bearer ${p.apiKey}`,
  };
  const messages: any[] = opts.messages.map((m) => ({ role: m.role, content: m.content }));

  // 工具调用可能连续发多轮，把每轮 usage 累加后按一次「对话」记录
  let requests = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let totalTokens = 0;
  let usageRounds = 0;
  const finish = (text: string) => {
    record(
      p,
      opts.model,
      'chat',
      usageRounds ? { inputTokens, outputTokens, totalTokens: totalTokens || inputTokens + outputTokens } : null,
      { requests, missingUsage: requests - usageRounds },
    );
    return text;
  };

  for (let round = 0; round < 3; round++) {
    const body: any = {
      model: opts.model,
      messages,
      // 工具调用参数可能较长，给足额度；最终回复仍会在上游被截短
      max_tokens: Math.max(opts.max_tokens ?? 120, 400),
      temperature: opts.temperature ?? 0.8,
      tools: tools.map((t) => ({
        type: 'function',
        function: { name: t.name, description: t.description ?? '', parameters: t.parameters ?? { type: 'object', properties: {} } },
      })),
      tool_choice: 'auto',
    };
    if (opts.reasoning_effort) body.reasoning_effort = opts.reasoning_effort;

    requests++;
    const resp = await fetchWithRetry(url, { method: 'POST', headers, body: JSON.stringify(body) });
    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      throw new Error(`${resp.status}: ${text.slice(0, 300)}`);
    }
    const json: any = await resp.json();
    const u = usageOpenAI(json?.usage);
    if (u) {
      usageRounds++;
      inputTokens += u.inputTokens;
      outputTokens += u.outputTokens;
      totalTokens += u.totalTokens;
    }
    const message = json?.choices?.[0]?.message;
    if (!message) return finish('');

    const calls = message.tool_calls;
    if (!Array.isArray(calls) || calls.length === 0) {
      return finish((message.content ?? '').trim());
    }

    messages.push({ role: 'assistant', content: message.content ?? '', tool_calls: calls });
    for (const call of calls) {
      const name = call?.function?.name ?? '';
      let args: any = {};
      try { args = JSON.parse(call?.function?.arguments || '{}'); } catch { /* 保持空对象 */ }
      let result: unknown;
      try {
        result = await callTool(name, args);
      } catch (e: any) {
        result = { error: e?.message ?? String(e) };
      }
      const content = typeof result === 'string' ? result : JSON.stringify(result);
      messages.push({
        role: 'tool',
        tool_call_id: call?.id ?? name,
        content: content.length > 3000 ? `${content.slice(0, 3000)}…` : content,
      });
    }
  }
  logger.warn('[llm-provider] 工具调用轮数超过上限，返回空回复');
  return finish('');
}

// ----- OpenAI-compatible（含 deepseek / 中转站） -----
async function chatOpenAI(p: LLMProvider, opts: ChatOptions): Promise<RawCall> {
  const body: any = {
    model: opts.model,
    messages: opts.messages,
    max_tokens: opts.max_tokens ?? 512,
    temperature: opts.temperature ?? 0.8,
  };
  if (opts.reasoning_effort) body.reasoning_effort = opts.reasoning_effort;
  const url = p.protocol === 'openai-response'
    ? `${p.baseUrl.replace(/\/+$/, '')}/responses`
    : `${p.baseUrl.replace(/\/+$/, '')}/chat/completions`;

  const headers: Record<string, string> = {
    'content-type': 'application/json',
    authorization: `Bearer ${p.apiKey}`,
  };

  const resp = await fetchWithRetry(url, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!resp.ok) {
    const body = await resp.text().catch(() => '');
    throw new Error(`${resp.status}: ${body.slice(0, 300)}`);
  }
  const json: any = await resp.json();
  const text = p.protocol === 'openai-response'
    ? (json?.output_text ?? json?.output?.[0]?.content?.[0]?.text ?? '')
    : (json?.choices?.[0]?.message?.content?.trim() ?? '');
  return { text, usage: usageOpenAI(json?.usage) };
}

// ----- Anthropic -----
async function chatAnthropic(p: LLMProvider, opts: ChatOptions): Promise<RawCall> {
  const body: any = {
    model: opts.model,
    max_tokens: opts.max_tokens ?? 512,
    temperature: opts.temperature ?? 0.8,
    messages: opts.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role === 'developer' ? 'user' : m.role, content: asText(m.content) })),
  };
  const systemMsgs = opts.messages.filter((m) => m.role === 'system');
  if (systemMsgs.length) body.system = systemMsgs.map((m) => ({ type: 'text', text: asText(m.content) }));

  const resp = await fetch(`${p.baseUrl.replace(/\/+$/, '')}/v1/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': p.apiKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify(body),
  });
  if (!resp.ok) {
    const body = await resp.text().catch(() => '');
    throw new Error(`${resp.status}: ${body.slice(0, 300)}`);
  }
  const json: any = await resp.json();
  return {
    text: json?.content?.map((b: any) => b.text).join('') ?? '',
    usage: usageAnthropic(json?.usage),
  };
}

// ----- Gemini -----
async function chatGemini(p: LLMProvider, opts: ChatOptions): Promise<RawCall> {
  const url = `${p.baseUrl.replace(/\/+$/, '')}/v1beta/models/${opts.model}:generateContent?key=${encodeURIComponent(p.apiKey)}`;

  const systemMsgs = opts.messages.filter((m) => m.role === 'system').map((m) => asText(m.content)).join('\n');
  const history = opts.messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: asText(m.content) }] }));

  const body: any = {
    contents: history,
    generationConfig: {
      maxOutputTokens: opts.max_tokens ?? 512,
      temperature: opts.temperature ?? 0.8,
    },
  };
  if (systemMsgs) body.systemInstruction = { parts: [{ text: systemMsgs }] };

  const resp = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!resp.ok) {
    const body = await resp.text().catch(() => '');
    throw new Error(`${resp.status}: ${body.slice(0, 300)}`);
  }
  const json: any = await resp.json();
  return {
    text: json?.candidates?.[0]?.content?.parts?.map((x: any) => x.text).join('')?.trim() ?? '',
    usage: usageGemini(json?.usageMetadata),
  };
}

// ============ embeddings（目前只有 OpenAI 协议支持 discover 后的 embedding model 选择） ============
// ============ 文生图 ============
/**
 * 文生图：调 /images/generations，返回 base64 buffer + 文件名。
 * 只走 openai-chat 协议（OpenAI-compatible 中转站的标准 endpoint）。
 */
export interface ImageGenOpts {
  size?: '256x256' | '512x512' | '1024x1024' | '1024x1792' | '1792x1024';
  quality?: 'standard' | 'hd';
  /** 超时毫秒，默认 60s（生图通常比 chat 慢得多） */
  timeoutMs?: number;
}

export interface ImageGenResult {
  buffer: Buffer;
  fileName: string;
  /** 原始返回 URL（如果有的话） */
  url?: string;
}

/** 从 providers 列表里找第一个有 image capability 的 provider。
 * 显式指定 providerId / modelId 时优先用它们（但仍然会校验 image capability）。 */
export function findImageProvider(
  providers: LLMProvider[],
  preferredProviderId?: string,
  preferredModelId?: string,
): { provider: LLMProvider; modelId: string } | null {
  if (preferredProviderId) {
    const p = providers.find((x) => x.id === preferredProviderId && x.apiKey);
    if (p) {
      const m = p.models.find((x) => x.id === preferredModelId || (x.capabilities ?? []).includes('image') || x.id.toLowerCase().includes('image') || x.id.toLowerCase().includes('dall'));
      if (m) return { provider: p, modelId: m.id };
    }
  }
  for (const p of providers) {
    if (!p.apiKey) continue;
    const m = p.models.find((x) => (x.capabilities ?? []).includes('image') || x.id.toLowerCase().includes('image') || x.id.toLowerCase().includes('dall'));
    if (m) return { provider: p, modelId: m.id };
  }
  return null;
}

export async function generateImage(
  provider: LLMProvider,
  modelId: string,
  prompt: string,
  opts: ImageGenOpts = {},
): Promise<ImageGenResult> {
  if (provider.protocol !== 'openai-chat') {
    throw new Error(`文生图暂不支持协议 ${provider.protocol}，请用 OpenAI-compatible provider`);
  }
  const url = `${provider.baseUrl.replace(/\/+$/, '')}/images/generations`;
  const size = opts.size ?? '1024x1024';
  const quality = opts.quality ?? 'standard';
  const body: any = {
    model: modelId,
    prompt,
    n: 1,
    size,
    quality,
    response_format: 'b64_json',
  };
  const timeoutMs = opts.timeoutMs ?? 60_000;

  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${provider.apiKey}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!resp.ok) {
    const body = await resp.text().catch(() => '');
    throw new Error(`${resp.status}: ${body.slice(0, 300)}`);
  }
  const json: any = await resp.json();
  const data = json?.data?.[0];
  if (!data) throw new Error(`生图返回为空: ${JSON.stringify(json).slice(0, 200)}`);

  let buffer: Buffer;
  let ext = 'png';
  if (data.b64_json) {
    buffer = Buffer.from(data.b64_json, 'base64');
  } else if (data.url) {
    // 退化成 URL 下载（有些中转站可能只给 URL）
    const img = await fetch(data.url, { signal: AbortSignal.timeout(30_000) });
    buffer = Buffer.from(await img.arrayBuffer());
    ext = data.url.match(/\.(\w{2,5})(?:\?|$)/)?.[1] ?? 'png';
  } else {
    throw new Error(`生图返回既无 b64_json 也无 url: ${JSON.stringify(data).slice(0, 200)}`);
  }

  const fileName = `gen_${Date.now()}.${ext}`;
  record(provider, modelId, 'image', null, { requests: 1 });
  return { buffer, fileName, url: data.url };
}

export async function embed(p: LLMProvider, model: string, input: string | string[]): Promise<number[][]> {
  if (p.protocol !== 'openai-chat') {
    // Anthropic / Gemini 暂时不做，mem0 会 fallback 或报错
    throw new Error(`embed 暂不支持协议 ${p.protocol}，请用 OpenAI-compatible provider`);
  }
  const url = `${p.baseUrl.replace(/\/+$/, '')}/embeddings`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${p.apiKey}` },
    body: JSON.stringify({ model, input }),
  });
  if (!resp.ok) {
    const body = await resp.text().catch(() => '');
    throw new Error(`${resp.status}: ${body.slice(0, 300)}`);
  }
  const json: any = await resp.json();
  // embedding 的 usage 通常只有 prompt_tokens，没有输出 token
  record(p, model, 'embedding', usageOpenAI(json?.usage));
  if (Array.isArray(input)) return json.data.map((d: any) => d.embedding);
  return [json.data[0].embedding];
}
