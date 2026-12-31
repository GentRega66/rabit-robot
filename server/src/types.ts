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
  /** 思考强度（部分推理模型/中转站需要），空 = 不传，跟随服务端默认 */
  reasoningEffort?: '' | 'minimal' | 'low' | 'medium' | 'high';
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
  atBot: boolean;         // 是否 @本机器人（对比 mentions[] 里的 bot id 和自己的 appId 判定）
  /** 消息里 @ 到了其他机器人（但没 @本机器人）。
   *  多机器人同群时用来防止"@氖喵 画一张"被爱弥斯当成叫自己。 */
  mentionsOtherBot?: boolean;
  /** 消息里所有被 @ 到的机器人 id（含自己），用于跨进程锁判断 */
  mentionedBotIds?: string[];
  /** 消息里 @ 到的真实用户（已过滤机器人）：id -> 此刻显示的名字，用于自动收集别名 */
  mentions?: Array<{ id: string; name: string }>;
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
  /** 是否为私聊（C2C）：发送时走 /v2/users 接口，而不是群/频道 */
  dm?: boolean;
  /** 本条回复是否额外发一条语音（由 engine 按「被叫 + 概率」决定） */
  voice?: boolean;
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
  /** 这条消息是否带图片（复读检测用：图片不算复读） */
  hasImage?: boolean;
}

export interface ChatAdapter {
  readonly name: string;
  handle(msg: ChatMessage, ctx: BotContext, recent?: TranscriptLine[], opts?: HandleOptions): Promise<BotReply | null>;
}

/** adapter.handle 的可选控制参数 */
export interface HandleOptions {
  /**
   * 彩蛋：大文豪模式。开启时：
   * - system prompt 追加一段风格描述（华丽辞藻、长段、比喻、拟人等）
   * - max_tokens 从常规 120/400 放大到 1000/1500
   */
  writerMode?: boolean;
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
  /** 直接调用当前激活的大模型（插件生成内容用，不走人格对话） */
  complete?(prompt: string, opts?: { system?: string; temperature?: number; maxTokens?: number }): Promise<string>;
  /** 直接发二进制图片到 QQ（插件生图用） */
  sendImageBuffer?(channelId: string, buffer: Buffer, fileName: string, opts?: { dm?: boolean; replyMessageId?: string }): Promise<boolean>;
  /** 当前已加载的插件列表（供 help 菜单等使用） */
  pluginsList?: ReadonlyArray<{ id: string; name: string; description?: string }>;
}

export type LogLevel = 'info' | 'warn' | 'error' | 'debug';

export interface NewBotPlugin {
  id: string;
  name: string;
  description?: string;
  /** 启用后追加到系统提示词的内容（用于给模型加能力/规则，不需要拦截消息） */
  systemPrompt?: string;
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

// ================== Emergent Persona（人格自成长模式） ==================
/** 人格模式：structured = 现有结构化人格卡（默认，向后兼容）；emergent = 自成长模式 */
export type PersonaMode = 'structured' | 'emergent';

/**
 * 人格自成长（emergent）模式的配置。
 * 不走五维分数/规则/口头禅那一套，而是用自然语言给模型一个"感觉"：
 * - 它是谁、在群里跟大家是什么关系、有哪些记忆种子、语气感觉
 * - 模型自己从 Mem0 里学到的群聊历史中涌现具体的说话方式
 * - system prompt 极简（~600 token），人格的具体表现靠真实对话自然生长
 */
export interface EmergentPersona {
  /** 机器人叫什么（必选，接话闸门匹配名字用） */
  name: string;
  /** 身份感觉：一句话描述它是谁、给人的感觉 */
  identity: string;
  /** 关系描述：在群里跟不同人的关系/感觉（自然语言，多条段落） */
  relations?: string;
  /** 记忆种子：3-5 段小故事让模型"代入"（可选） */
  originMemories?: string;
  /** 原生特征认领：承认模型天生就有的"毛病"（如偶尔哈气/跳话题） */
  nativeTraits?: string;
  /** 语气感觉：自然语言描述说话的感觉、长短、节奏、有没有表情等 */
  tone?: string;
}

// ================== 群聊管理 ==================
/** LLM 从聊天抽取的别名建议，必须人工确认才会写入 aliases（避免把可变展示名误当成同一人） */
export interface PendingAlias {
  /** 抽到的称呼，如 "老王" */
  name: string;
  /** 模型推测该人当前的名字（用于辅助匹配到某个 userId，可能为空需手动选） */
  likelyName?: string;
  /** 证据原文片段 */
  evidence: string;
  at: number;
}

export interface GroupProfile {
  guildId: string;
  /** group=群聊/频道，dm=一对一私聊。老数据没有该字段，按 group 处理 */
  kind?: 'group' | 'dm';
  name: string;
  impression: string;
  jargon: Record<string, string>;
  /** 本群常聊的知识库标签（如「边狱公司」），检索时会优先命中这些话题 */
  topics?: string[];
  /** userId -> 群里看到的主昵称，用于认人（听别人提到谁时用）。未锁定时会自动跟随 QQ 最新昵称更新 */
  nicknames: Record<string, string>;
  /** userId -> 对他的称呼，优先级高于昵称（比如"老爸"） */
  addresses?: Record<string, string>;
  /** userId -> 称呼是否「仅本群」：true 时不参与跨群广播，也不会被其他群覆盖 */
  addressLocalOnly?: Record<string, boolean>;
  /** userId -> 是否已手动锁定主昵称：锁定后自动跟随不再覆盖（控制台手填即锁定） */
  nicknameLocked?: Record<string, boolean>;
  /** userId -> 这个人所有被见过的称呼（主昵称 + 别人@他时显示的名字 + 手填别名），用于模型把别名对上号 */
  aliases?: Record<string, string[]>;
  /** LLM 从聊天里抽到的非正式别名建议（如"老王"），需人工确认后才进 aliases，绝不自动合并身份 */
  pendingAliases?: PendingAlias[];
  /** 人工拒绝过（ignore 或 confirm）的别名名字（小写去重数组），digest 时不再重复建议 */
  ignoredAliasNames?: string[];
  /** 从 QQ「群基本信息」接口拉到的官方资料（自动填充群名、分类、标签、人数） */
  groupInfo?: {
    name: string;
    memo: string;
    classText: string;
    tags: string[];
    memberNum: number;
    updatedAt: number;
  };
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
  /** emergent 模式下，该群的专属 emergentPersona 覆盖（覆盖全局 emergentPersona） */
  emergentPersonaOverride?: EmergentPersona | null;
  lastActiveAt: number;
  paused?: boolean;
}

export interface MediaConfig {
  /** 总开关：关闭后不发送任何图片/表情包，也不收集 */
  enabled: boolean;
  /** 收集并复用群里出现过的表情包/图片 */
  stickers: boolean;
  /** 自动入库模式：vision 识图后自动收录群里的图片（关掉后只手动入库） */
  autoCollect: boolean;
  /** 发送表情包/图片的概率 0-1，默认 0.3（仅对 sticker 候选生效，AI 生图不受此限制） */
  stickerProbability: number;
  /** 素材库容量上限：最低 100、默认 1000、设 0 表示无上限。满了以后自动淘汰最久未用的旧素材（汰换机制） */
  librarySize: number;
  /** 单条回复最多发几张图 */
  maxPerReply: number;
  /** AI 生图（基线能力，可单独开关；需要 provider 里配了 image capability 的模型） */
  image?: ImageGenConfig;
}

export interface ImageGenConfig {
  /** 是否启用 AI 生图 */
  enabled: boolean;
  /** 显式指定生图 provider（空 = 自动找第一个 image capability 的） */
  providerId?: string;
  /** 显式指定生图 model（空 = 自动） */
  modelId?: string;
  /** 每天最多生成几张（0 = 不限制） */
  maxPerDay: number;
  /** 追加到 prompt 的安全关键词（逗号分隔） */
  safeKeywords: string;
  /** 是否让对话模型先做意图判断 + prompt 优化 */
  llmJudge: boolean;
}

export interface MediaItem {
  id: string;
  /** 图片像素级哈希（dHash 64bit hex），纯代码算的。用于去重 */
  imageHash?: string;
  /** 本地备份文件名（media/<id>.jpg，入库立即存，永不过期） */
  localFile: string;
  /** 素材类型：sticker=表情包（用于对话中复用），image=普通图片（群友分享的风景/截图等） */
  kind: 'sticker' | 'image';
  /** 简短画面描述（一句话，≤60 字；识图/批量打标生成） */
  description: string;
  /** 自然语言备注（手动写的场合/情绪说明，用于 LLM 选素材时参考） */
  note?: string;
  /** 固定词表标签（见 sticker-tags.ts，如「开心」「日常」；发图时按标签选图） */
  tags: string[];
  groupId?: string;
  senderName?: string;
  createdAt: number;
  lastUsedAt?: number;
  useCount: number;
  /** 谁触发的入库 */
  source?: 'vision-auto' | 'manual' | 'image-gen';
}

export interface Mem0Config {
  enabled: boolean;
  topK: number;
  autoStore: boolean;
  scope: 'all' | 'user-only' | 'group-only';
  /** 跨群召回过滤：来自其他群且命中敏感词的记忆不外传 */
  crossGroupSensitive?: { enabled: boolean; keywords: string[] };
}

// ================== 情绪 & 主动搭话 ==================
export interface MoodConfig {
  /** 是否启用情绪状态机 */
  enabled?: boolean;
  /** 每次情绪事件 apply 的增量系数（仅 POS/NEG 事件生效，NEU 不推动数值；同会话带冷却） */
  deltas?: {
    joyPos?: number;           // 被夸/被感谢时心情上涨
    joyNeg?: number;           // 被骂/被指责时心情下跌
    joyNeu?: number;           // 已废弃：apply 不再引用，仅为兼容旧配置保留
    stressPos?: number;        // 被友好对待时压力下降
    stressNeg?: number;        // 被针对辱骂/攻击时压力上涨（夜间 ×1.2）
    fatigueNeg?: number;       // 被针对时疲惫上涨（夜间 ×1.2）
    fatigueActivity?: number;  // 已废弃：apply 不再引用，仅为兼容旧配置保留（不再按说话频率累计）
    fatiguePosRelax?: number;  // 被夸/被感谢时疲惫微降
    affinityDelta?: number;    // 对说话人的好感增减（乘以情绪倾向 ±1）
  };
  /** 长时间不说话向基线收敛的半衰期（小时），默认 4 */
  halfLifeHours?: number;
  /** 基线（回落到的位置） */
  baseline?: { joy?: number; stress?: number; fatigue?: number; affinity?: number };
  /** 夜间时段，数组内每个元素是 [startHour, endHour]，支持跨午夜如 [[22,6]] */
  nightHours?: Array<[number, number]> | number[][];
  /** 档位阈值 */
  thresholds?: {
    fatigueSleepy?: number;      // 困倦档门槛
    stressAngry?: number;        // 生气档门槛（高压力）
    stressAffinityAngry?: number; // 生气档门槛（对人）
    affinityAngryFloor?: number;  // 对人好感低于这个才触发生气档
    joyLow?: number;             // 低落档上限
    joyCheerful?: number;        // 撒娇档下限
    affinityCheerful?: number;   // 撒娇档好感门槛
  };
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

// ================== 语音合成（TTS） ==================
export interface TtsConfig {
  /** 总开关：关闭后完全不合成、不发语音 */
  enabled: boolean;
  /** 主引擎二选一：mimo = 上传音频复刻；fish = Fish Audio 持久音色 */
  engine: 'mimo' | 'fish';
  /** 被 @ / 私聊时转语音的概率 0-1 */
  probability: number;
  /** 每天最多发几条语音，防刷屏 */
  maxPerDay: number;
  /** 超过多少字的回复不转语音 */
  maxChars: number;
  /** Edge TTS 兜底配置 */
  edge: {
    /** 微软语音 ShortName */
    voice: string;
    /** 语速，如 +10% / -10% */
    rate: string;
    /** 音调，如 +5Hz / -5Hz */
    pitch: string;
    /** 音量，如 +10% / -10% */
    volume: string;
  };
  /** 优先使用的 Provider 模型（留空则走 Edge）；地址和 Key 统一由「模型设置」管理 */
  provider: {
    providerId: string;
    modelId: string;
    /** 该模型对应的音色（如 MiMo 的 mimo_default） */
    voice: string;
    /** 风格 / 语气（可选），如「用温柔撒娇的语气说」 */
    style: string;
    /** 声音复刻（voiceclone）用的参考音频文件名，存在 data/tts 下 */
    sampleFile: string;
  };
  /** Fish Audio：用户自己配置 Key 和持久音色 ID */
  fish: {
    apiKey: string;
    /** 音色页 URL 里的 reference_id */
    voiceId: string;
    model: string;
  };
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
  /** recall() 语义召回核心记忆时取前多少条 */
  coreMemoryTopK: number;
  /** recall() 返回的整个 innerBlock 总字节上限 */
  recallMaxChars: number;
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
  /** 群聊历史注入（Token 优化：越小组越省 tokens） */
  transcript: {
    /** 注入 system prompt 的最近群聊条数（小于本地 transcript 存储的 20 条） */
    maxLines: number;
    /** 单条最大字符数 */
    lineMaxChars: number;
  };
  /**
   * 消息节奏控制：模型慢、消息多时把同一会话的消息串行化 + 合并，避免刷屏。
   * 开启后每个会话同时只跑 1 条 LLM 请求；处理期间进来的消息按窗口合并。
   */
  queue?: {
    enabled: boolean;
    /** 正在处理的消息完成后，等多少 ms 再把合并的消息丢给模型（给消息窗口一个缓冲） */
    mergeWindowMs?: number;
    /** 单次合并最多收多少条，超过就分批 */
    maxMergeCount?: number;
    /** 合并后的消息内容总长度上限（字），超过就截断 */
    maxMergeChars?: number;
  };
  /**
   * 彩蛋：大文豪模式 —— 仅 Gemini 模型生效。
   * 群里有人说「启动大文豪模式」时，接下来 N 条回复自动改用华丽辞藻、长段落、修辞丰富的文风。
   * 关闭/不是 Gemini 模型时这句话被当作普通聊天，不会触发任何特殊行为。
   */
  writerMode?: {
    enabled: boolean;
    /** 说一次「启动」后自动生效的回复条数，默认 2，最多 5 */
    replies?: number;
    /** 触发关键词（正则），默认匹配「启动大文豪模式」「大文豪模式」「文豪模式」「进入大文豪」 */
    trigger?: string;
  };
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
  /** 人格模式：structured（默认，现有结构化人格卡）| emergent（自成长模式） */
  personaMode?: PersonaMode;
  /** emergent 模式专属配置（structured 模式会忽略这个字段） */
  emergentPersona?: EmergentPersona;
  mem0: Mem0Config;
  mood: MoodConfig;
  /** 接话闸门：决定哪些群消息值得进入 LLM 判定 */
  reply: ReplyConfig;
  /** 知识库：文档检索 + 话题标签 */
  knowledge: KnowledgeConfig;
  /** 群聊相关（Token 优化等） */
  group: { maxBlockChars: number };
  proactive: ProactiveConfig;
  vision: VisionConfig;
  tts: TtsConfig;
  /** 图片 / 表情包能力（关闭则完全不发图、不收集） */
  media: MediaConfig;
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
