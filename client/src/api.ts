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
}

export interface ActiveEmbedder {
  providerId: string;
  modelId: string;
  dimension: number;
}

export interface PersonaExample { user: string; bot: string }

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

export interface GroupProfile {
  guildId: string;
  name: string;
  impression: string;
  jargon: Record<string, string>;
  /** 本群常聊的知识库标签 */
  topics?: string[];
  nicknames: Record<string, string>;
  addresses?: Record<string, string>;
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

export interface InnerConfig {
  enabled: boolean;
  diary: boolean;
  evolution: boolean;
  coreMemory: boolean;
  subconscious: boolean;
  reflectIntervalMinutes: number;
  maxCoreMemories: number;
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
  mem0: Mem0Config;
  mood: MoodConfig;
  reply: ReplyConfig;
  knowledge: KnowledgeConfig;
  proactive: ProactiveConfig;
  vision: VisionConfig;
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

const API = (import.meta.env.VITE_API ?? '') as string;

export async function api<T = any>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(API + path, init);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export function wsURL(): string {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws`;
}
