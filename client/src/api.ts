export type RunMode = 'local' | 'dsh';

export type ProviderProtocol = 'openai-chat' | 'openai-response' | 'anthropic-messages' | 'gemini-generate';

export interface DiscoveredModel {
  id: string;
  name?: string;
  description?: string;
  contextWindow?: number;
  maxOutputTokens?: number;
  capabilities?: string[];
  owned_by?: string;
}

export interface LLMProvider {
  id: string;
  name: string;
  baseUrl: string;
  protocol: ProviderProtocol;
  apiKey: string;
  models: DiscoveredModel[];
  lastDiscoverAt?: number;
}

export interface ActiveLLM {
  providerId: string;
  modelId: string;
  /** 思考强度（推理模型/中转站用），空 = 跟随服务端默认 */
  reasoningEffort?: '' | 'minimal' | 'low' | 'medium' | 'high';
}

export interface ActiveEmbedder {
  providerId: string;
  modelId: string;
  dimension: number;
}

export interface PersonaExample { user: string; bot: string }

export type PersonaMode = 'structured' | 'emergent';

/** 人格自成长（emergent）模式的配置 —— 极简自然语言描述，不走五维分数 */
export interface EmergentPersona {
  name: string;
  identity: string;
  relations?: string;
  originMemories?: string;
  nativeTraits?: string;
  tone?: string;
}

export interface Persona {
  name: string;
  age: string;
  gender: '女' | '男' | '无性' | '可切换';
  species: string;
  oneLineIntro: string;
  traits: {
    openness: number; agreeableness: number; extroversion: number;
    conscientiousness: number; neuroticism: number;
  };
  speech: {
    tone: string;
    prefixes: string[]; suffixes: string[]; emoticons: string[];
    forbiddenWords: string[];
    languageMix: 'pure-cn' | 'cn-japanese' | 'cn-english' | 'cn-mixed';
  };
  rules: {
    maxReplyLength: number; alwaysUseEmoji: boolean; addressByUsername: boolean;
    canTellDirtyJokes: boolean; sensitiveTopicStrategy: '拒绝' | '中立' | '随便聊';
    fallbacks: string[];
  };
  relationship: {
    groupRole: string; attitudeToUsers: string; greetings: string[]; farewells: string[];
  };
  backstory: string;
  examples: PersonaExample[];
}

/** LLM 从聊天抽取的别名建议，需人工确认才写入 aliases */
export interface PendingAlias {
  name: string;
  likelyName?: string;
  evidence: string;
  at: number;
}

export interface GroupProfile {
  guildId: string;
  /** group=群聊/频道，dm=一对一私聊 */
  kind?: 'group' | 'dm';
  name: string;
  impression: string;
  jargon: Record<string, string>;
  /** 本群常聊的知识库标签 */
  topics?: string[];
  nicknames: Record<string, string>;
  addresses?: Record<string, string>;
  /** uid -> 称呼是否仅本群（不跨群同步） */
  addressLocalOnly?: Record<string, boolean>;
  /** 是否已手动锁定主昵称：锁定后不再自动跟随 QQ 改名（控制台手填即锁定） */
  nicknameLocked?: Record<string, boolean>;
  /** 这个人所有被见过的称呼（主昵称 + 被@时显示的名字 + 手填别名） */
  aliases?: Record<string, string[]>;
  /** 待人工确认的非正式别名建议 */
  pendingAliases?: PendingAlias[];
  /** 从 QQ 拉到的官方群资料 */
  groupInfo?: {
    name: string; memo: string; classText: string; tags: string[]; memberNum: number; updatedAt: number;
  };
  auto?: {
    impression: string;
    jargon: Record<string, string>;
    updatedAt: number;
  };
  archive?: Array<{ at: number; impression: string; jargon: Record<string, string> }>;
  digestPending?: number;
  personaOverride?: Persona | null;
  lastActiveAt: number;
  paused?: boolean;
}

export interface Mem0Config {
  enabled: boolean;
  topK: number;
  autoStore: boolean;
  scope: 'all' | 'user-only' | 'group-only';
}

export interface MoodConfig {
  enabled: boolean;
}

export interface ReplyConfig {
  mode: 'diving' | 'active';
  probability: number;
  keywords: string[];
  transcript: {
    maxLines: number;
    lineMaxChars: number;
  };
  queue?: {
    enabled: boolean;
    mergeWindowMs?: number;
    maxMergeCount?: number;
    maxMergeChars?: number;
  };
  writerMode?: {
    enabled: boolean;
    replies?: number;
    trigger?: string;
  };
}

export interface ProactiveConfig {
  enabled: boolean;
  checkIntervalMinutes: number;
  minIdleMinutes: number;
  cooldownMinutes: number;
  awakeStart: number;
  awakeEnd: number;
  probability: number;
  maxPerDay: number;
}

export interface SyncConfig {
  enabled: boolean;
  remote: string;
  branch: string;
  /** HTTPS 模式的账号（可选，默认 oauth2） */
  username: string;
  /** HTTPS 模式的 Access Token */
  token: string;
  autoPush: boolean;
  pushIntervalMinutes: number;
  lastSyncAt: number;
  lastStatus: 'ok' | 'fail' | 'idle';
  lastMessage: string;
}

export interface VisionConfig {
  enabled: boolean;
  mode: 'caption' | 'native';
  providerId: string;
  modelId: string;
  maxImages: number;
  prompt: string;
}

export interface MediaConfig {
  enabled: boolean;
  stickers: boolean;
  autoCollect: boolean;
  /** 发送表情包/图片的概率 0-1，仅对 sticker 候选生效 */
  stickerProbability: number;
  librarySize: number;
  maxPerReply: number;
  image?: ImageGenConfig;
}

export interface ImageGenConfig {
  enabled: boolean;
  providerId?: string;
  modelId?: string;
  maxPerDay: number;
  safeKeywords: string;
  llmJudge: boolean;
}

export interface TtsConfig {
  enabled: boolean;
  engine: 'mimo' | 'fish';
  probability: number;
  maxPerDay: number;
  maxChars: number;
  edge: {
    voice: string;
    rate: string;
    pitch: string;
    volume: string;
  };
  /** 从「模型设置」的 Provider 里选；留空走 Edge */
  provider: {
    providerId: string;
    modelId: string;
    voice: string;
    style: string;
    sampleFile: string;
  };
  fish: {
    apiKey: string;
    voiceId: string;
    model: string;
  };
}

export interface InnerConfig {
  enabled: boolean;
  diary: boolean;
  evolution: boolean;
  coreMemory: boolean;
  subconscious: boolean;
  reflectIntervalMinutes: number;
  coreMemoryTopK: number;
  recallMaxChars: number;
  modelId: string;
  readerIds: string[];
}

export interface DiaryEntry {
  id: string;
  at: number;
  sessionKey?: string;
  trigger: string;
  feeling: string;
  reflection: string;
  takeaway: string;
  mood?: string;
  secret?: boolean;
}

export interface EvolutionNote {
  id: string;
  at: number;
  sessionKey?: string;
  trait: string;
  from: string;
  to: string;
  reason: string;
  status: 'pending' | 'accepted' | 'rejected';
  decidedAt?: number;
}

export interface CoreMemory {
  id: string;
  at: number;
  text: string;
  emotion: number;
  tags?: string[];
  source?: 'chat' | 'subconscious' | 'manual';
}

export interface MoodState {
  joy: number;
  stress: number;
  fatigue: number;
  affinity: Record<string, number>;
  updatedAt: number;
}

export interface AffinityEntry {
  uid: string;
  nickname: string;
  value: number;
}

export interface MoodSession {
  key: string;
  sessionName: string;
  sessionType: 'dm' | 'group';
  state: MoodState;
  mode: { kind: '日常' | '低落' | '生气' | '撒娇' | '困倦'; hint: string };
  affinity?: AffinityEntry[];
}

export interface MoodReport {
  enabled: boolean;
  sessions: MoodSession[];
}

export interface KnowledgeConfig {
  enabled: boolean;
  topK: number;
  maxChars: number;
}

export interface BotConfig {
  server: { port: number; host: string };
  qq: { appId: string; appSecret: string; sandbox: boolean };
  mode: RunMode;
  providers: LLMProvider[];
  activeLLM: ActiveLLM;
  activeEmbedder?: ActiveEmbedder;
  persona: Persona;
  personaMode?: PersonaMode;
  emergentPersona?: EmergentPersona;
  mem0: Mem0Config;
  mood: MoodConfig;
  reply: ReplyConfig;
  knowledge: KnowledgeConfig;
  group: { maxBlockChars: number };
  proactive: ProactiveConfig;
  vision: VisionConfig;
  tts: TtsConfig;
  media: MediaConfig;
  inner: InnerConfig;
  dsh: { endpoint: string; secret: string };
  plugins: { dir: string; enable: string[] };
  dshPlugins: { enabled: boolean; dir: string; packages: string[] };
  sync: SyncConfig;
}

export interface Mem0Memory {
  id: string;
  memory: string;
  user_id: string | null;
  agent_id: string | null;
  categories?: string[];
  score?: number;
  created_at?: string;
}

export interface KbDoc {
  id: number;
  title: string;
  tags: string[];
  source: string;
  chunks: number;
  chars: number;
  updatedAt: number;
  preview: string;
}

export interface KbDocDetail {
  id: number;
  title: string;
  content: string;
  tags: string[];
  source: string;
  createdAt: number;
  updatedAt: number;
}

export interface KbHit {
  docId: number;
  title: string;
  tags: string[];
  source: string;
  text: string;
  score: number;
  mode: 'vector' | 'keyword';
}

export type ReminderRepeat = 'once' | 'daily' | 'workdays' | 'weekends';

export interface Reminder {
  id: string;
  sessionKey: string;
  target: string;
  sessionName: string;
  userId: string;
  userName: string;
  content: string;
  time: string;
  repeat: ReminderRepeat;
  date?: string;
  nextRunAt: number;
  createdAt: number;
  lastSentAt?: number;
  sentCount: number;
  failCount: number;
  enabled: boolean;
  blocked?: boolean;
}

export interface LogEntry {
  id: string;
  level: 'info' | 'warn' | 'error' | 'debug';
  time: number;
  message: string;
  meta?: unknown;
}

export type UsageRange = 'today' | '7d' | '30d' | 'all';
export type UsageKind = 'chat' | 'vision' | 'embedding' | 'tts' | 'image';

export interface UsageTotals {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  requests: number;
  missingUsage: number;
  chars: number;
}

export interface UsageKindReport extends UsageTotals {
  kind: UsageKind;
}

export interface UsageModelReport {
  model: string;
  totals: UsageTotals;
  kinds: UsageKindReport[];
}

export interface UsageProviderReport {
  id: string;
  name: string;
  protocol: string;
  totals: UsageTotals;
  models: UsageModelReport[];
}

export interface UsageDayReport extends UsageTotals {
  date: string;
}

export interface UsageReport {
  range: UsageRange;
  generatedAt: number;
  since: string | null;
  totals: UsageTotals;
  byKind: UsageKindReport[];
  providers: UsageProviderReport[];
  daily: UsageDayReport[];
}

export function fetchUsage(range: UsageRange) {
  return api<UsageReport>(`/api/usage?range=${range}`);
}

const API = (import.meta.env.VITE_API ?? '') as string;

export async function api<T = any>(path: string, init?: RequestInit): Promise<T> {
  // fetch 默认不会给 POST body 自动加 content-type，
  // Express 的 express.json() 只在 application/json 时解析，
  // 缺了这个 req.body 就是空对象 → 后端收不到参数。
  const headers = new Headers(init?.headers ?? {});
  if (init?.body != null && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  const r = await fetch(API + path, { ...init, headers });
  if (!r.ok) {
    // 尽量把后端的具体错误（如配置校验失败的原因）透出来，而不是只显示 HTTP 400
    let detail = `HTTP ${r.status}`;
    try {
      const j: any = await r.json();
      if (j && typeof j.error === 'string' && j.error) detail = j.error;
    } catch { /* 非 JSON 响应，保留 HTTP 状态 */ }
    throw new Error(detail);
  }
  return r.json();
}

export function wsURL(): string {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws`;
}

/** 机器人在群内的实时状态（排障用） */
export interface GroupState {
  memberOpenid: string;
  joinedAt: string;
  allowProactiveMsg: boolean;
  recvMsgSetting: string;
  role: string;
}

export function fetchGroupState(guildId: string) {
  return api<{ ok: boolean; data?: GroupState; error?: string }>(
    `/api/groups/${encodeURIComponent(guildId)}/state`,
  );
}

// ---------- 多机器人 ----------
export interface BotInfo {
  id: string;
  name: string;
  port: number;
  isPrimary: boolean;
  configPath: string;
  dataDir: string;
  appId: string;
  appIdMasked: string;
  createdAt: number;
  running: boolean;
  self: boolean;
}

export interface BotsResponse {
  ok: boolean;
  canManage: boolean;
  selfId: string;
  bots: BotInfo[];
  error?: string;
}

export type BotSyncKey =
  | 'providers'
  | 'vision'
  | 'persona'
  | 'interaction'
  | 'memory'
  | 'knowledge'
  | 'tts'
  | 'media'
  | 'inner'
  | 'plugins'
  | 'groups'
  | 'reminders';

export const BOT_SYNC_OPTIONS: { key: BotSyncKey; label: string; desc: string }[] = [
  { key: 'providers', label: '模型与 API', desc: 'Provider、激活模型、Embedding' },
  { key: 'vision', label: '识图', desc: '视觉模型与识图模式' },
  { key: 'persona', label: '人设', desc: '角色设定、语气、示例对话' },
  { key: 'interaction', label: '互动与情绪', desc: '接话判定、情绪、主动搭话' },
  { key: 'memory', label: '记忆', desc: '记忆配置与已有的 Mem0 记忆' },
  { key: 'knowledge', label: '知识库', desc: '知识库配置与全部文档' },
  { key: 'tts', label: '语音', desc: 'TTS 配置与参考音频' },
  { key: 'media', label: '媒体与表情包', desc: '媒体配置与素材库' },
  { key: 'inner', label: '内心', desc: '日记、进化、核心记忆' },
  { key: 'plugins', label: '插件', desc: '插件启用列表与 DSH 配置' },
  { key: 'groups', label: '群配置', desc: '群印象、称呼、黑话' },
  { key: 'reminders', label: '定时任务', desc: '已有的提醒任务' },
];

export function fetchBots() {
  return api<BotsResponse>('/api/bots');
}

export async function createBot(input: {
  name: string;
  appId: string;
  appSecret: string;
  sourceBotId: string;
  sync: BotSyncKey[];
}): Promise<{ ok: boolean; error?: string; bot?: BotInfo; url?: string }> {
  const r = await fetch('/api/bots', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  const j = await r.json().catch(() => ({}));
  return { ...j, ok: r.ok && !!j.ok, error: j.error ?? (r.ok ? undefined : `HTTP ${r.status}`) };
}

export function startBot(id: string) {
  return api<{ ok: boolean; bots: BotInfo[]; error?: string }>(`/api/bots/${encodeURIComponent(id)}/start`, {
    method: 'POST',
  });
}

export function stopBot(id: string) {
  return api<{ ok: boolean; bots: BotInfo[]; error?: string }>(`/api/bots/${encodeURIComponent(id)}/stop`, {
    method: 'POST',
  });
}

export function deleteBot(id: string) {
  return api<{ ok: boolean; bots: BotInfo[]; error?: string }>(`/api/bots/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/** 从 QQ 拉取群成员列表，批量刷新昵称/别名（需开放平台权限，未开通返回 ok:false） */
export function syncGroupMembers(guildId: string) {
  return api<{ ok: boolean; count?: number; error?: string; data: GroupProfile }>(
    `/api/groups/${encodeURIComponent(guildId)}/sync-members`,
    { method: 'POST' },
  );
}

/** 确认一条别名建议：绑定到指定 userId */
export function confirmPendingAlias(guildId: string, name: string, userId: string) {
  return api<{ ok: boolean; data: GroupProfile }>(
    `/api/groups/${encodeURIComponent(guildId)}/pending-aliases/confirm`,
    { method: 'POST', body: JSON.stringify({ name, userId }) },
  );
}

/** 忽略一条别名建议 */
export function ignorePendingAlias(guildId: string, name: string) {
  return api<{ ok: boolean; data: GroupProfile }>(
    `/api/groups/${encodeURIComponent(guildId)}/pending-aliases/ignore`,
    { method: 'POST', body: JSON.stringify({ name }) },
  );
}

// ================= 素材库 CRUD =================

export interface MediaItem {
  id: string;
  imageHash?: string;
  localFile: string;
  /** 素材类型：sticker=表情包 / image=普通图片 */
  kind: 'sticker' | 'image';
  description: string;
  note?: string;
  tags: string[];
  groupId?: string;
  senderName?: string;
  createdAt: number;
  lastUsedAt?: number;
  useCount: number;
  source?: 'vision-auto' | 'manual' | 'image-gen';
}

export interface StickerTagDef {
  tag: string;
  desc: string;
}

export interface StickerTagGroup {
  key: 'daily' | 'emotion';
  label: string;
  tags: StickerTagDef[];
}

export interface MediaLibraryResponse {
  ok: boolean;
  data: MediaItem[];
  tagGroups?: StickerTagGroup[];
}

export function fetchMediaLibrary() {
  return api<MediaLibraryResponse>('/api/media-library');
}

/** 智能标注：用 LLM 给未标注素材自动打标签并重写简短描述，force=true 重标全部 */
export function retagMediaLibrary(force = false) {
  return api<{ ok: boolean; updated: number; failed: number; total: number }>('/api/media-library/retag', {
    method: 'POST',
    body: JSON.stringify({ force }),
  });
}

export function createMediaItem(body: { url?: string; base64?: string; description: string; note?: string; tags?: string[] }) {
  return api<{ ok: boolean; data: MediaItem }>('/api/media-library', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateMediaItem(id: string, patch: Partial<Pick<MediaItem, 'description' | 'note' | 'tags' | 'kind'>>) {
  return api<{ ok: boolean; data: MediaItem }>(`/api/media-library/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

/** 重新识别：逐张重调视觉模型识别现有表情包，把普通图片改判为图片 */
export function reclassifyMediaLibrary(providerId?: string, modelId?: string) {
  return api<{ ok: boolean; total: number; changed: number; updated: number; failed: number }>(
    '/api/media-library/reclassify',
    { method: 'POST', body: JSON.stringify({ providerId, modelId }) },
  );
}

export function deleteMediaItem(id: string) {
  return api<{ ok: boolean }>(`/api/media-library/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function purgeUntaggedMedia() {
  return api<{ ok: boolean; removed: number; perBot?: Array<{ bot: string; removed: number; remaining: number }> }>(
    '/api/media-library/purge-untagged',
    { method: 'POST' },
  );
}

export function dedupMediaLibrary() {
  return api<{ ok: boolean; itemsRemoved: number; filesRemoved: number; missingRemoved: number; orphanRemoved: number; repaired?: number; orphanFilesRemoved?: number }>('/api/media-library/dedup', {
    method: 'POST',
  });
}

export interface QQTestResponse {
  ok: boolean;
  expiresIn?: number;
  gatewayUrl?: string;
  botUsername?: string;
  sandbox?: boolean;
  code?: number | string;
  message: string;
}

export function testQQCredentials(input: { appId: string; appSecret: string; sandbox?: boolean }) {
  return api<QQTestResponse>('/api/qq/test', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
