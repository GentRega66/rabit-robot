import fs from 'node:fs';
import path from 'node:path';
import yaml from 'yaml';
import { z } from 'zod';
import type { BotConfig, LLMProvider, ProviderProtocol, DiscoveredModel } from './types.js';
import { personaSchema, personaSchemaDefault } from './persona-schema.js';

// ============ Provider schema ============
const discoveredModelSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  description: z.string().optional(),
  contextWindow: z.number().optional(),
  maxOutputTokens: z.number().optional(),
  capabilities: z.array(z.string()).optional(),
  owned_by: z.string().optional(),
});

const providerSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9\-_]*$/, 'id 必须小写字母开头，只能含小写/数字/-/_'),
  name: z.string().min(1, '显示名不能为空'),
  baseUrl: z.string().min(1, 'API 地址不能为空'),
  protocol: z.enum(['openai-chat', 'openai-response', 'anthropic-messages', 'gemini-generate'] as const),
  apiKey: z.string().default(''),
  models: z.array(discoveredModelSchema).default([]),
  lastDiscoverAt: z.number().optional(),
});

// ============ 顶层 schema ============
export const schema = z.object({
  server: z.object({ port: z.number().default(7788), host: z.string().default('0.0.0.0') }).default({ port: 7788, host: '0.0.0.0' }),
  qq: z.object({
    appId: z.string().default(''),
    appSecret: z.string().default(''),
    sandbox: z.boolean().default(false),
  }).default({ appId: '', appSecret: '', sandbox: false }),
  mode: z.enum(['local', 'dsh']).default('local'),
  providers: z.array(providerSchema).default([]),
  activeLLM: z.object({ providerId: z.string().default(''), modelId: z.string().default('') }).default({ providerId: '', modelId: '' }),
  activeEmbedder: z.object({
    providerId: z.string().default(''),
    modelId: z.string().default(''),
    dimension: z.number().default(1536),
  }).optional(),
  persona: personaSchema.default(personaSchemaDefault()),
  mem0: z.object({
    enabled: z.boolean().default(false),
    topK: z.number().min(1).max(20).default(5),
    autoStore: z.boolean().default(true),
    scope: z.enum(['all', 'user-only', 'group-only']).default('all'),
  }).default({ enabled: false, topK: 5, autoStore: true, scope: 'all' }),
  mood: z.object({
    enabled: z.boolean().default(true),
  }).default({ enabled: true }),
  reply: z.object({
    mode: z.enum(['diving', 'active']).default('diving'),
    probability: z.number().min(0).max(1).default(0.08),
    keywords: z.array(z.string()).default([]),
  }).default({ mode: 'diving', probability: 0.08, keywords: [] }),
  knowledge: z.object({
    enabled: z.boolean().default(true),
    topK: z.number().min(1).max(10).default(3),
    maxChars: z.number().min(150).max(1500).default(500),
  }).default({ enabled: true, topK: 3, maxChars: 500 }),
  proactive: z.object({
    enabled: z.boolean().default(true),
    checkIntervalMinutes: z.number().min(1).max(120).default(10),
    minIdleMinutes: z.number().min(5).max(1440).default(90),
    cooldownMinutes: z.number().min(10).max(2880).default(180),
    awakeStart: z.number().min(0).max(23).default(9),
    awakeEnd: z.number().min(1).max(24).default(23),
    probability: z.number().min(0).max(1).default(0.25),
    maxPerDay: z.number().min(1).max(20).default(3),
  }).default({
    enabled: true,
    checkIntervalMinutes: 10,
    minIdleMinutes: 90,
    cooldownMinutes: 180,
    awakeStart: 9,
    awakeEnd: 23,
    probability: 0.25,
    maxPerDay: 3,
  }),
  vision: z.object({
    enabled: z.boolean().default(false),
    mode: z.enum(['caption', 'native']).default('caption'),
    providerId: z.string().default(''),
    modelId: z.string().default(''),
    maxImages: z.number().min(1).max(4).default(1),
    prompt: z.string().default(
      '详细描述这张图片（中文），按顺序说明：1) 画面主体是什么、在做什么；2) 场景或风格；3) 图中所有可见文字，原样抄写，不要漏；4) 如果是表情包，说明它的情绪和梗；5) 如果是截图，说明是什么界面、显示了哪些关键信息。只描述看得见的内容，不要编造，也不要闲聊。',
    ),
  }).default({
    enabled: false,
    mode: 'caption',
    providerId: '',
    modelId: '',
    maxImages: 1,
    prompt:
      '详细描述这张图片（中文），按顺序说明：1) 画面主体是什么、在做什么；2) 场景或风格；3) 图中所有可见文字，原样抄写，不要漏；4) 如果是表情包，说明它的情绪和梗；5) 如果是截图，说明是什么界面、显示了哪些关键信息。只描述看得见的内容，不要编造，也不要闲聊。',
  }),
  inner: z.object({
    enabled: z.boolean().default(true),
    diary: z.boolean().default(true),
    evolution: z.boolean().default(true),
    coreMemory: z.boolean().default(true),
    subconscious: z.boolean().default(true),
    reflectIntervalMinutes: z.number().min(1).max(120).default(5),
    maxCoreMemories: z.number().min(20).max(1000).default(200),
    modelId: z.string().default(''),
    readerIds: z.array(z.string()).default([]),
  }).default({
    enabled: true,
    diary: true,
    evolution: true,
    coreMemory: true,
    subconscious: true,
    reflectIntervalMinutes: 5,
    maxCoreMemories: 200,
    modelId: '',
    readerIds: [],
  }),
  dsh: z.object({ endpoint: z.string().default(''), secret: z.string().default('') }).default({ endpoint: '', secret: '' }),
  plugins: z.object({ dir: z.string().default('./plugins'), enable: z.array(z.string()).default([]) }).default({ dir: './plugins', enable: [] }),
  dshPlugins: z.object({
    enabled: z.boolean().default(false),
    dir: z.string().default('./dsh-plugins'),
    packages: z.array(z.string()).default([]),
  }).default({ enabled: false, dir: './dsh-plugins', packages: [] }),
  log: z.object({ level: z.string().default('info'), filePath: z.string().default('./logs/rabbit-robot.log') }).default({ level: 'info', filePath: './logs/rabbit-robot.log' }),
  sync: z.object({
    enabled: z.boolean().default(false),
    /** 远端地址，如 git@gitee.com:gentrega/imiss.git */
    remote: z.string().default(''),
    /** 推送分支 */
    branch: z.string().default('main'),
    /** HTTPS 模式的账号（可选，留空默认 oauth2） */
    username: z.string().default(''),
    /** HTTPS 模式的 Access Token / 密码（私有仓库必填） */
    token: z.string().default(''),
    /** 定时自动推送开关 */
    autoPush: z.boolean().default(false),
    /** 自动推送间隔（分钟） */
    pushIntervalMinutes: z.number().int().min(1).default(60),
    /** 上次同步时间戳（毫秒），只读，后端更新 */
    lastSyncAt: z.number().default(0),
    /** 上次同步结果 */
    lastStatus: z.enum(['ok', 'fail', 'idle']).default('idle'),
    lastMessage: z.string().default(''),
  }).default({ enabled: false, remote: '', branch: 'main', username: '', token: '', autoPush: false, pushIntervalMinutes: 60, lastSyncAt: 0, lastStatus: 'idle', lastMessage: '' }),
});

// ============ 向后兼容：旧配置只有 llm 的，自动转成 providers ============
function migrateLegacyLLM(raw: Record<string, unknown>): boolean {
  if (!raw.llm || (Array.isArray(raw.providers) && raw.providers.length > 0)) return false;

  const old = raw.llm as any;
  const id = (old.provider ?? 'custom').toString().toLowerCase().replace(/[^a-z0-9_-]/g, '-');

  const urlMap: Record<string, string> = {
    deepseek: 'https://api.deepseek.com',
    openai: 'https://api.openai.com/v1',
    zhipu: 'https://open.bigmodel.cn/api/paas/v4',
    custom: old.baseUrl ?? '',
  };

  raw.providers = [
    {
      id,
      name: old.provider ?? 'DeepSeek',
      baseUrl: old.baseUrl ?? urlMap[old.provider] ?? '',
      protocol: 'openai-chat',
      apiKey: old.apiKey ?? '',
      models: [{ id: old.model ?? '', name: old.model ?? '' }],
    },
  ];
  raw.activeLLM = { providerId: id, modelId: old.model ?? '' };
  delete raw.llm;
  console.log(`[config] 旧 llm 配置自动迁移 → providers[0] id=${id} model=${old.model}`);
  return true;
}

export function loadConfig(cwd = process.cwd()): BotConfig {
  const explicitPath = process.env.NEW_BOT_CONFIG;
  const candidates = explicitPath
    ? [explicitPath]
    : ['config.local.yaml', 'config.yaml', 'config.example.yaml'].map((f) => path.resolve(cwd, f));

  let raw: Record<string, unknown> = {};
  let loadedPath = '';
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const content = fs.readFileSync(p, 'utf-8');
      raw = yaml.parse(content) ?? {};
      loadedPath = p;
      console.log(`[config] loaded from ${p}`);
      break;
    }
  }

  let migrated = false;
  // 向后兼容：旧 llm → providers
  if (migrateLegacyLLM(raw)) migrated = true;
  // 向后兼容：有 systemPrompt 没 persona
  if (!raw.persona && typeof (raw as any).systemPrompt === 'string') {
    raw.persona = personaSchemaDefault();
    (raw.persona as any).oneLineIntro = (raw as any).systemPrompt;
    delete (raw as any).systemPrompt;
    migrated = true;
  }

  const parsed = schema.parse(raw) as BotConfig;

  // 确保 activeLLM 能指到有效 provider/model
  if (parsed.providers.length > 0) {
    const p = parsed.providers.find((x) => x.id === parsed.activeLLM.providerId) ?? parsed.providers[0];
    const m = p.models.find((x) => x.id === parsed.activeLLM.modelId) ?? p.models[0];
    parsed.activeLLM = { providerId: p.id, modelId: m?.id ?? '' };
  }

  // 如果发生了迁移，自动写回 yaml 持久化
  if (migrated && loadedPath) {
    try {
      fs.writeFileSync(loadedPath, yaml.stringify(parsed), 'utf-8');
      console.log(`[config] 已将迁移后的配置写回 ${loadedPath}`);
    } catch (e) {
      console.warn(`[config] 写回 yaml 失败（可能是权限）:`, e);
    }
  }

  return parsed;
}

export function saveConfig(config: BotConfig, target?: string) {
  const outPath = target ?? process.env.NEW_BOT_CONFIG ?? path.resolve(process.cwd(), 'config.local.yaml');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, yaml.stringify(config), 'utf-8');
  console.log(`[config] saved to ${outPath}`);
}

// ============ 便捷 helper ============

/** 从 config 找当前激活的 provider（找不到返回 null） */
export function getActiveProvider(cfg: BotConfig): LLMProvider | null {
  return cfg.providers.find((p) => p.id === cfg.activeLLM.providerId) ?? cfg.providers[0] ?? null;
}

/** 从 config 找 embedder provider（必须显式配置 activeEmbedder，不自动回退到主模型） */
export function getActiveEmbedderProvider(cfg: BotConfig): { provider: LLMProvider; modelId: string; dimension: number } | null {
  const ae = cfg.activeEmbedder;
  if (!ae?.providerId || !ae?.modelId) return null;
  const p = cfg.providers.find((x) => x.id === ae.providerId);
  if (!p || !p.apiKey) return null;
  return { provider: p, modelId: ae.modelId, dimension: ae.dimension || 1536 };
}

export type { LLMProvider, ProviderProtocol, DiscoveredModel };
