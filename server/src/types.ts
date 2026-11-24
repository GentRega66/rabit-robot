/**
 * 全量类型定义 —— 多 Provider + 多 LLM 模型
 */

export type RunMode = 'local' | 'dsh';

/** API 协议（决定请求格式） */
export type ProviderProtocol = 'openai-chat' | 'openai-response' | 'anthropic-messages' | 'gemini-generate';

/** 可用模型条目（从 API discover 拿到） */
export interface DiscoveredModel {
  id: string;               // 模型 id（发给 API 的那个）
  name?: string;            // 显示名（可读）
  description?: string;
  contextWindow?: number;   // 上下文窗口（如果 API 给了）
  maxOutputTokens?: number;
  capabilities?: string[];  // 比如 ['chat', 'vision', 'function-calling']
  owned_by?: string;        // 服务商
}

/** 单个 Provider 配置（一个 API endpoint + 一个 key） */
export interface LLMProvider {
  /** 内部唯一 id，小写字母开头，比如 "deepseek" / "my-localllm" */
  id: string;
  /** 显示名 */
  name: string;
  /** API 基础地址（比如 https://api.deepseek.com） */
  baseUrl: string;
  /** 协议 */
  protocol: ProviderProtocol;
  /** API Key */
  apiKey: string;
  /** 发现的可用模型（discover 时写入，持久化） */
  models: DiscoveredModel[];
  /** 上次 discover 时间戳 */
  lastDiscoverAt?: number;
}

/** 选择哪个模型干活 */
export interface ActiveLLM {
  providerId: string;
  modelId: string;
}

/** 选择哪个 embedder 干活（可以和 activeLLM 不同 provider） */
export interface ActiveEmbedder {
  providerId: string;
  modelId: string;
  /** 向量维度（mem0 需要） */
  dimension: number;
}

// ================== ChatMessage / BotReply / Adapter ==================

/** 一条聊天消息（从协议层抽象出来） */
export interface ChatMessage {
  id: string;
  guildId: string;        // 频道 guild_id（频道消息有，群消息为空）
  channelId: string;      // 频道子 channel_id
  groupOpenid?: string;   // QQ 群 openid（群消息有，频道为空）
  userId: string;
  username: string;
  content: string;
  /** 消息里带的图片（QQ attachments），识图后会把描述拼进 content */
  images?: ChatImage[];
  timestamp: number;
  atBot: boolean;         // 是否 @机器人（主动触发）
  raw?: unknown;
}

export interface ChatImage {
  /** QQ 给的图片直链（可能以 // 开头） */
  url: string;
  contentType?: string;
}

export interface BotReply {
  channelId: string;
  content: string;
  replyMessageId?: string;
}

/** 会话键：QQ 群用 group_openid，频道用 guild/channel */
export function sessionKeyOf(msg: ChatMessage): string {
  return msg.groupOpenid || msg.guildId || msg.channelId;
}

/** 群聊里的一条消息记录（不带 raw，供上下文使用） */
export interface TranscriptLine {
  userId: string;
  username: string;
  content: string;
  at: number;
}

export interface ChatAdapter {
  readonly name: string;
  handle(msg: ChatMessage, ctx: BotContext, recent?: TranscriptLine[]): Promise<BotReply | null>;
}

export interface BotContext {
  config: BotConfig;
  sendReply(reply: BotReply): Promise<void>;
  log(level: LogLevel, message: string, meta?: unknown): void;
  /** DSH 工具桥接（未启用时为空） */
  dshTools?: {
    toolInfos: Array<{ name: string; description?: string; parameters?: any }>;
    call(name: string, args: any): Promise<unknown>;
  };
  /** 内置工具（定时提醒等），按消息动态注入 */
  builtinTools?: {
    toolInfos: Array<{ name: string; description?: string; parameters?: any }>;
    has(name: string): boolean;
    call(name: string, args: any): Promise<unknown>;
  };
}

export type LogLevel = 'info' | 'warn' | 'error' | 'debug';

export interface NewBotPlugin {
  id: string;
  name: string;
  description?: string;
  setup(ctx: BotContext): Promise<void> | void;
  onMessage?(msg: ChatMessage, ctx: BotContext): Promise<BotReply | string | boolean | null | void>;
  destroy?(): Promise<void> | void;
}

// ================== Persona ==================
export interface PersonaExample { user: string; bot: string }

export interface Persona {
  name: string;
  age: string;
  gender: '女' | '男' | '无性' | '可切换';
  species: string;
  oneLineIntro: string;
  traits: { openness: number; agreeableness: number; extroversion: number; conscientiousness: number; neuroticism: number };
  speech: {
    tone: string;
    prefixes: string[];
    suffixes: string[];
    emoticons: string[];
    forbiddenWords: string[];
    languageMix: 'pure-cn' | 'cn-japanese' | 'cn-english' | 'cn-mixed';
  };
  rules: {
    maxReplyLength: number;
    alwaysUseEmoji: boolean;
    addressByUsername: boolean;
    canTellDirtyJokes: boolean;
    sensitiveTopicStrategy: '拒绝' | '中立' | '随便聊';
    fallbacks: string[];
  };
  relationship: { groupRole: string; attitudeToUsers: string; greetings: string[]; farewells: string[] };
  backstory: string;
  examples: PersonaExample[];
}

// ================== 群聊管理 ==================
export interface GroupProfile {
  guildId: string;
  name: string;
  impression: string;
  jargon: Record<string, string>;
  /** 本群常聊的知识库标签（如「边狱公司」），检索时会优先命中这些话题 */
  topics?: string[];
  /** userId -> 群里看到的昵称，仅用于认人（听别人提到谁时用） */
  nicknames: Record<string, string>;
  /** userId -> 对他的称呼，优先级高于昵称（比如"老爸"） */
  addresses?: Record<string, string>;
  /** 自动整理的群资料（LLM 周期性生成；手填的 impression/jargon 优先） */
  auto?: {
    impression: string;
    jargon: Record<string, string>;
    updatedAt: number;
  };
  /** 自动整理的历史归档（最近若干次） */
  archive?: Array<{ at: number; impression: string; jargon: Record<string, string> }>;
  /** 距上次自动整理累计了多少条消息 */
  digestPending?: number;
  personaOverride?: Persona | null;
  lastActiveAt: number;
  paused?: boolean;
}

// ================== 记忆（Mem0 本地 · SQLite 持久化） ==================
export interface Mem0Config {
  enabled: boolean;
  topK: number;
  autoStore: boolean;
  scope: 'all' | 'user-only' | 'group-only';
}

// ================== 情绪 & 主动搭话 ==================
export interface MoodConfig {
  /** 是否启用情绪状态机 */
  enabled: boolean;
}

export interface ProactiveConfig {
  /** 是否启用主动搭话 */
  enabled: boolean;
  /** 每隔多少分钟检查一次 */
  checkIntervalMinutes: number;
  /** 群里至少安静多少分钟才考虑搭话 */
  minIdleMinutes: number;
  /** 距上次机器人发言至少多少分钟 */
  cooldownMinutes: number;
  /** 免打扰时段起止（小时，左闭右开） */
  awakeStart: number;
  awakeEnd: number;
  /** 每次检查的搭话概率 */
  probability: number;
  /** 每天最多主动搭话次数（按会话） */
  maxPerDay: number;
}

// ================== 识图 ==================
export interface VisionConfig {
  /** 是否识图（视觉 token 贵，默认关） */
  enabled: boolean;
  /**
   * native = 图片直接随主模型请求发出（最准，要求主模型多模态且 openai-chat 协议）
   * caption = 先用视觉模型转成文字描述再注入（兼容纯文本主模型）
   */
  mode: 'caption' | 'native';
  /** 用哪个 provider 识图，空 = 跟 activeLLM 同一个 */
  providerId: string;
  /** 视觉模型 id，如 qwen-vl-max / glm-4v / gpt-4o-mini；空 = 跟主模型 */
  modelId: string;
  /** 一条消息最多识几张图（1-4） */
  maxImages: number;
  /** 识图提示词 */
  prompt: string;
}

// ================== 内心生活（日记 / 自我进化 / 核心记忆） ==================
export interface DiaryEntry {
  id: string;
  at: number;
  /** 哪个会话（群/私聊）触发的，可空（潜意识） */
  sessionKey?: string;
  /** 触发：发生了什么、谁、原话 */
  trigger: string;
  /** 当时的判断 / 心里话 */
  feeling: string;
  /** 事后回看的复盘 */
  reflection: string;
  /** 「以后遇到 X 我会 Y」 */
  takeaway: string;
  /** 心情标签 */
  mood?: string;
  /** 私密标记（默认只有她自己知道） */
  secret?: boolean;
}

export interface EvolutionNote {
  id: string;
  at: number;
  sessionKey?: string;
  /** 性格维度，如「嘴硬程度」 */
  trait: string;
  /** 原来的样子 */
  from: string;
  /** 想改成什么 */
  to: string;
  /** 为什么（不超过 300 字） */
  reason: string;
  status: 'pending' | 'accepted' | 'rejected';
  decidedAt?: number;
}

export interface CoreMemory {
  id: string;
  at: number;
  /** 不超过 30 字的一句话钩子 */
  text: string;
  /** 情绪强度 1-5 */
  emotion: number;
  tags?: string[];
  source?: 'chat' | 'subconscious' | 'manual';
}

export interface InnerConfig {
  enabled: boolean;
  /** 写带锁日记 */
  diary: boolean;
  /** 自我进化草稿箱（需主人批准才生效） */
  evolution: boolean;
  /** 核心记忆索引 */
  coreMemory: boolean;
  /** 夜里自动沉淀「潜意识」记忆 */
  subconscious: boolean;
  /** 同一会话两次反思的最小间隔（分钟） */
  reflectIntervalMinutes: number;
  /** 核心记忆上限，满了先淘汰情绪强度最低的 */
  maxCoreMemories: number;
  /** 反思用的模型，空 = 跟主模型 */
  modelId: string;
  /** 允许在群里翻日记的 QQ openid（私聊默认可用；留空 = 群里谁都不能看） */
  readerIds: string[];
}

// ================== 接话闸门 ==================
export interface ReplyConfig {
  /** diving=潜水（默认只在被叫/命中关键词/抽中概率时才进入判定）；active=活跃（每条都判定） */
  mode: 'diving' | 'active';
  /** 潜水模式下，普通消息进入 LLM 判定的概率 0-1 */
  probability: number;
  /** 提到这些词必定接话（人设名字会自动算在内） */
  keywords: string[];
}

// ================== 知识库 ==================
export interface KnowledgeConfig {
  enabled: boolean;
  /** 每次注入的最大片段数 */
  topK: number;
  /** 单个片段的最大字符数（也是切片长度） */
  maxChars: number;
}

// ================== 全量配置 ==================
export interface BotConfig {
  server: { port: number; host: string };
  qq: { appId: string; appSecret: string; sandbox: boolean };
  mode: RunMode;
  /** 多 Provider 列表 */
  providers: LLMProvider[];
  /** 当前干活的 LLM */
  activeLLM: ActiveLLM;
  /** 当前干活的 embedder（没配就 fallback 到 activeLLM 同 provider） */
  activeEmbedder?: ActiveEmbedder;
  persona: Persona;
  mem0: Mem0Config;
  mood: MoodConfig;
  /** 接话闸门：决定哪些群消息值得进入 LLM 判定 */
  reply: ReplyConfig;
  /** 知识库：文档检索 + 话题标签 */
  knowledge: KnowledgeConfig;
  proactive: ProactiveConfig;
  vision: VisionConfig;
  inner: InnerConfig;
  dsh: { endpoint: string; secret: string };
  plugins: { dir: string; enable: string[] };
  dshPlugins: { enabled: boolean; dir: string; packages: string[] };
  sync: {
    enabled: boolean;
    remote: string;
    branch: string;
    /** HTTPS 模式的账号（可选，默认 oauth2） */
    username?: string;
    /** HTTPS 模式的 Access Token（私有仓库必填） */
    token?: string;
    autoPush: boolean;
    pushIntervalMinutes: number;
    lastSyncAt: number;
    lastStatus: 'ok' | 'fail' | 'idle';
    lastMessage: string;
  };
}

// ================== Mem0 返回结构（摘自官方 v3） ==================
export interface Mem0Memory {
  id: string;
  memory: string;
  user_id: string | null;
  agent_id: string | null;
  app_id: string | null;
  run_id: string | null;
  categories?: string[];
  metadata?: Record<string, unknown>;
  created_at?: string;
  updated_at?: string;
  score?: number;
}
