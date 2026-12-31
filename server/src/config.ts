/**
 * 配置加载 & Zod Schema — loadConfig/saveConfig/schema
 */

import fs from 'node:fs';
import path from 'node:path';
import yaml from 'yaml';
import { z } from 'zod';
import type { BotConfig, LLMProvider, ProviderProtocol, DiscoveredModel, EmergentPersona } from './types.js';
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
  activeLLM: z
    .object({
      providerId: z.string().default(''),
      modelId: z.string().default(''),
      reasoningEffort: z.enum(['', 'minimal', 'low', 'medium', 'high']).default(''),
    })
    .default({ providerId: '', modelId: '', reasoningEffort: '' }),
  activeEmbedder: z.object({
    providerId: z.string().default(''),
    modelId: z.string().default(''),
    dimension: z.number().default(1536),
  }).optional(),
  persona: personaSchema.default(personaSchemaDefault()),
  /** 人格模式：structured（默认，现有结构化人格卡）| emergent（自成长模式） */
  personaMode: z.enum(['structured', 'emergent']).default('structured'),
  /** emergent 模式专属配置（structured 模式忽略） */
  emergentPersona: z.object({
    name: z.string().min(1, 'emergentPersona.name 不能为空'),
    identity: z.string().default(''),
    relations: z.string().optional(),
    originMemories: z.string().optional(),
    nativeTraits: z.string().optional(),
    tone: z.string().optional(),
  }).optional(),
  mem0: z.object({
    enabled: z.boolean().default(false),
    topK: z.number().min(1).max(20).default(5),
    autoStore: z.boolean().default(true),
    scope: z.enum(['all', 'user-only', 'group-only']).default('all'),
    /** 跨群召回过滤：来自其他群、命中敏感词的记忆不外传（本群记忆不受影响） */
    crossGroupSensitive: z.object({
      enabled: z.boolean().default(true),
      /** 自定义敏感词；留空则使用内置词表 */
      keywords: z.array(z.string()).default([]),
    }).default({ enabled: true, keywords: [] }),
  }).default({ enabled: false, topK: 5, autoStore: true, scope: 'all' }),
  mood: z.object({
    enabled: z.boolean().default(true),
    deltas: z.object({
      // 新默认：事件驱动（只在被针对时推进）+ 同会话冷却 + 中性不动
      joyPos: z.number().default(4),
      joyNeg: z.number().default(-4),
      joyNeu: z.number().default(0),              // 已废弃：apply 不再使用（NEU 不推动情绪）
      stressPos: z.number().default(-4),
      stressNeg: z.number().default(4),
      fatigueNeg: z.number().default(2),
      fatigueActivity: z.number().default(0),     // 已废弃：apply 不再使用（不再按活跃累计）
      fatiguePosRelax: z.number().default(-3),
      affinityDelta: z.number().default(3),
    }).default({}),
    halfLifeHours: z.number().default(2),         // 衰减加快（原 4h → 2h）
    baseline: z.object({
      joy: z.number().default(55),
      stress: z.number().default(15),
      fatigue: z.number().default(5),              // 基线压低（原 15 → 5，默认不累）
      affinity: z.number().default(50),
    }).default({}),
    nightHours: z.array(z.tuple([z.number(), z.number()])).default([[0, 6]]),
    thresholds: z.object({
      fatigueSleepy: z.number().default(85),       // 困倦门槛拉高（原 70 → 85）
      stressAngry: z.number().default(75),
      stressAffinityAngry: z.number().default(55),
      affinityAngryFloor: z.number().default(28),
      joyLow: z.number().default(35),
      joyCheerful: z.number().default(60),
      affinityCheerful: z.number().default(72),
    }).default({}),
  }).default({ enabled: true }),
  reply: z.object({
    mode: z.enum(['diving', 'active']).default('diving'),
    probability: z.number().min(0).max(1).default(0.08),
    keywords: z.array(z.string()).default([]),
    /** Token 优化：注入 system prompt 的最近群聊消息条数（botConfig 里 transcript 存 20 条，但注入只取这里的值） */
    transcript: z.object({
      maxLines: z.number().min(2).max(30).default(10),
      lineMaxChars: z.number().min(20).max(300).default(120),
    }).default({ maxLines: 10, lineMaxChars: 120 }),
    queue: z.object({
      enabled: z.boolean().default(false),
      mergeWindowMs: z.number().min(0).max(3000).default(600),
      maxMergeCount: z.number().min(2).max(15).default(6),
      maxMergeChars: z.number().min(200).max(3000).default(1000),
    }).optional(),
    writerMode: z.object({
      enabled: z.boolean().default(false),
      replies: z.number().min(1).max(10).default(2),
      trigger: z.string().default('启动?大文豪模式|大文豪模式|文豪模式|进入大文豪'),
    }).optional(),
  }).default({ mode: 'diving', probability: 0.08, keywords: [], transcript: { maxLines: 10, lineMaxChars: 120 } }),
  knowledge: z.object({
    enabled: z.boolean().default(true),
    topK: z.number().min(1).max(10).default(3),
    maxChars: z.number().min(150).max(1500).default(500),
  }).default({ enabled: true, topK: 3, maxChars: 500 }),
  group: z.object({
    /** 群聊印象 / 黑话 / 称呼规则等 compilePromptSection 拼出的群块总字节上限 */
    maxBlockChars: z.number().min(100).max(5000).default(1500),
  }).default({ maxBlockChars: 1500 }),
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
  tts: z.object({
    enabled: z.boolean().default(true),
    engine: z.enum(['mimo', 'fish']).default('mimo'),
    /** 被 @ 时转语音的概率 */
    probability: z.number().min(0).max(1).default(0.3),
    /** 每天最多发几条语音 */
    maxPerDay: z.number().min(0).max(100).default(20),
    /** 超过多少字不转语音 */
    maxChars: z.number().min(10).max(500).default(100),
    /** Edge TTS 兜底 */
    edge: z.object({
      voice: z.string().default('zh-CN-XiaoxiaoNeural'),
      rate: z.string().default('+0%'),
      pitch: z.string().default('+0Hz'),
      volume: z.string().default('+0%'),
    }).default({ voice: 'zh-CN-XiaoxiaoNeural', rate: '+0%', pitch: '+0Hz', volume: '+0%' }),
    /** 优先使用「模型设置」里的 Provider 模型；地址/Key 不在这里配置 */
    provider: z.object({
      providerId: z.string().default(''),
      modelId: z.string().default(''),
      voice: z.string().default('mimo_default'),
      style: z.string().default(''),
      sampleFile: z.string().default(''),
    }).default({ providerId: '', modelId: '', voice: 'mimo_default', style: '', sampleFile: '' }),
    fish: z.object({
      apiKey: z.string().default(''),
      voiceId: z.string().default(''),
      model: z.string().default('s2.1-pro-free'),
    }).default({ apiKey: '', voiceId: '', model: 's2.1-pro-free' }),
  }).default({
    enabled: true,
    engine: 'mimo',
    probability: 0.3,
    maxPerDay: 20,
    maxChars: 100,
    edge: { voice: 'zh-CN-XiaoxiaoNeural', rate: '+0%', pitch: '+0Hz', volume: '+0%' },
    provider: { providerId: '', modelId: '', voice: 'mimo_default', style: '', sampleFile: '' },
    fish: { apiKey: '', voiceId: '', model: 's2.1-pro-free' },
  }),
  media: z.object({
    enabled: z.boolean().default(true),
    stickers: z.boolean().default(true),
    /** 自动入库模式：vision 识图后自动收录群里的图片（关掉后只手动入库） */
    autoCollect: z.boolean().default(true),
    /** 发送表情包/图片的概率 0-1，仅对 sticker 候选生效 */
    stickerProbability: z.number().min(0).max(1).default(0.3),
    /** 素材库容量上限，最低 100、默认 1000、设 0 表示无上限 */
    librarySize: z.number().min(0).max(99999).default(1000),
    maxPerReply: z.number().min(0).max(4).default(2),
    /** AI 生图（跟识图/语音一样是基线能力，可单独开关） */
    image: z.object({
      enabled: z.boolean().default(false),
      /** 用哪个 provider 的哪个模型生图；空字符串 = 自动找第一个 image capability 的 provider */
      providerId: z.string().default(''),
      modelId: z.string().default(''),
      /** 每天最多生成几张（0 = 不限制） */
      maxPerDay: z.number().min(0).default(0),
      /** prompt 强制追加的安全关键词；逗号分隔 */
      safeKeywords: z.string().default('sfw, safe, wholesome, no nsfw'),
      /** 是否允许 LLM 先用对话模型做意图判断 + prompt 优化（关掉就完全不做生图了） */
      llmJudge: z.boolean().default(true),
    }).default({
      enabled: false,
      providerId: '',
      modelId: '',
      maxPerDay: 6,
      safeKeywords: 'sfw, safe, wholesome, no nsfw',
      llmJudge: true,
    }),
  }).default({
    enabled: true,
    stickers: true,
    autoCollect: true,
    stickerProbability: 0.3,
    librarySize: 1000,
    maxPerReply: 2,
    image: {
      enabled: false,
      providerId: '',
      modelId: '',
      maxPerDay: 6,
      safeKeywords: 'sfw, safe, wholesome, no nsfw',
      llmJudge: true,
    },
  }),
  inner: z.object({
    enabled: z.boolean().default(true),
    diary: z.boolean().default(true),
    evolution: z.boolean().default(true),
    coreMemory: z.boolean().default(true),
    subconscious: z.boolean().default(true),
    reflectIntervalMinutes: z.number().min(1).max(120).default(5),
    /** recall() 语义召回核心记忆时取前多少条（不再硬编码） */
    coreMemoryTopK: z.number().min(1).max(15).default(6),
    /** recall() 返回的整个 innerBlock 总字节上限（超出时从尾部丢段，避免一次性拼进太多） */
    recallMaxChars: z.number().min(100).max(8000).default(1500),
    modelId: z.string().default(''),
    readerIds: z.array(z.string()).default([]),
  }).default({
    enabled: true,
    diary: true,
    evolution: true,
    coreMemory: true,
    subconscious: true,
    reflectIntervalMinutes: 5,
    coreMemoryTopK: 6,
    recallMaxChars: 1500,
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

/**
 * 旧版 TTS 配置（自带 mimo.baseUrl/apiKey）迁移到「Provider 模型选择」。
 * 只迁移字段结构，不自动启用任何模型（MiMo 必须由用户手动选择 Provider）。
 */
function migrateLegacyTts(raw: Record<string, unknown>): boolean {
  const tts = raw.tts as any;
  if (!tts || typeof tts !== 'object') return false;
  let changed = false;

  if (!tts.edge && (tts.voice || tts.rate)) {
    tts.edge = { voice: tts.voice ?? 'zh-CN-XiaoxiaoNeural', rate: tts.rate ?? '+0%' };
    delete tts.voice;
    delete tts.rate;
    changed = true;
  }

  const old = tts.mimo;
  if (old && !tts.provider) {
    tts.provider = {
      providerId: '',
      modelId: '',
      voice: String(old.voice ?? 'mimo_default'),
      style: '',
      sampleFile: '',
    };
    delete tts.mimo;
    changed = true;
  }

  return changed;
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
  // 向后兼容：TTS 自带的 MiMo 配置 → 选择已有 Provider 模型
  if (migrateLegacyTts(raw)) migrated = true;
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
    parsed.activeLLM = {
      providerId: p.id,
      modelId: m?.id ?? '',
      reasoningEffort: parsed.activeLLM.reasoningEffort ?? '',
    };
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
