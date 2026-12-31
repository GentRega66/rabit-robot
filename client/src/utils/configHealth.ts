import type { BotConfig, ProviderProtocol } from '../api';

/** 配置页左侧导航的 16 个 Tab 标识（与 Config.tsx 的 TabId 保持一致） */
export type ConfigTabId =
  | 'mode'
  | 'qq'
  | 'llm'
  | 'embedder'
  | 'vision'
  | 'tts'
  | 'media'
  | 'persona'
  | 'mem0'
  | 'interact'
  | 'inner'
  | 'performance'
  | 'dsh'
  | 'plugins'
  | 'sync'
  | 'advanced';

export interface ConfigTabGroup {
  key: 'basic' | 'memory_interact' | 'multimodal' | 'ops';
  title: string;
  description: string;
  tabs: ConfigTabId[];
}

/** 配置页左侧导航的 4 个逻辑分组，覆盖全部 16 个 Tab */
export const CONFIG_TAB_GROUPS: ConfigTabGroup[] = [
  {
    key: 'basic',
    title: '基础必配',
    description: '上线运行最少需要这几项',
    tabs: ['mode', 'qq', 'llm', 'dsh', 'persona'],
  },
  {
    key: 'memory_interact',
    title: '记忆与互动',
    description: '决定机器人像不像群里的活人',
    tabs: ['interact', 'embedder', 'mem0', 'inner'],
  },
  {
    key: 'multimodal',
    title: '多模态与能力',
    description: '看图、发语音、斗图、画画与插件',
    tabs: ['vision', 'media', 'tts', 'plugins'],
  },
  {
    key: 'ops',
    title: '运维与高级',
    description: 'Token 预算、Git 备份与监听端口',
    tabs: ['performance', 'sync', 'advanced'],
  },
];

export interface ProviderPreset {
  id: string;
  name: string;
  baseUrl: string;
  protocol: ProviderProtocol;
  badge?: string;
  tip: string;
  keyPlaceholder?: string;
  docUrl?: string;
  recommendedModels?: string[];
  defaultEmbeddingModel?: string;
}

/** 常用大模型服务商一键预设模板（URL 为官方/主流兼容地址） */
export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek 官方',
    baseUrl: 'https://api.deepseek.com',
    protocol: 'openai-chat',
    badge: '高性价比',
    tip: '国内直连稳定，日常群聊/接话判定性价比极高',
    keyPlaceholder: 'sk-...',
    docUrl: 'https://platform.deepseek.com/api_keys',
    recommendedModels: ['deepseek-chat', 'deepseek-reasoner'],
  },
  {
    id: 'zhipu',
    name: '智谱 BigModel',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    protocol: 'openai-chat',
    badge: '含向量模型',
    tip: '自带高质量中文向量模型 embedding-3，可同时满足对话与长期记忆',
    keyPlaceholder: 'xxxxxxxx.xxxxxxxx',
    docUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
    recommendedModels: ['glm-4.5', 'glm-4.5-air'],
    defaultEmbeddingModel: 'embedding-3',
  },
  {
    id: 'siliconflow',
    name: '硅基流动 SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    protocol: 'openai-chat',
    badge: '免费向量',
    tip: '聚合主流开源模型，BAAI/bge-m3 向量模型免费好用',
    keyPlaceholder: 'sk-...',
    docUrl: 'https://cloud.siliconflow.cn/account/ak',
    recommendedModels: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct'],
    defaultEmbeddingModel: 'BAAI/bge-m3',
  },
  {
    id: 'dashscope',
    name: '阿里云百炼（通义千问）',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    protocol: 'openai-chat',
    tip: '支持千问全系对话、视觉与向量模型',
    keyPlaceholder: 'sk-...',
    docUrl: 'https://bailian.console.aliyun.com/',
    recommendedModels: ['qwen-max', 'qwen-plus', 'qwen-vl-max'],
    defaultEmbeddingModel: 'text-embedding-v3',
  },
  {
    id: 'openai-relay',
    name: '通用 OpenAI 兼容中转站',
    baseUrl: 'https://api.openai.com/v1',
    protocol: 'openai-chat',
    badge: '中转通用',
    tip: '适用于各类 NewAPI / OneAPI 中转站，填入中转站带 /v1 的地址即可',
    keyPlaceholder: 'sk-...',
    recommendedModels: ['gpt-4o-mini', 'gpt-4o'],
  },
  {
    id: 'mimo',
    name: '小米 MiMo',
    baseUrl: 'https://api.xiaomimimo.com/v1',
    protocol: 'openai-chat',
    tip: '支持 MiMo 对话与声音复刻 TTS',
    keyPlaceholder: 'sk-...',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    baseUrl: 'https://api.anthropic.com',
    protocol: 'anthropic-messages',
    tip: '原生 Anthropic Messages 协议，角色扮演细腻',
    keyPlaceholder: 'sk-ant-...',
    docUrl: 'https://console.anthropic.com/settings/keys',
    recommendedModels: ['claude-sonnet-4-5', 'claude-3-7-sonnet-latest'],
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    protocol: 'gemini-generate',
    tip: '原生 Gemini generateContent 协议，多模态能力强',
    keyPlaceholder: 'AIza...',
    docUrl: 'https://aistudio.google.com/app/apikey',
    recommendedModels: ['gemini-2.5-pro', 'gemini-2.5-flash'],
  },
  {
    id: 'ollama',
    name: 'Ollama 本地模型',
    baseUrl: 'http://127.0.0.1:11434/v1',
    protocol: 'openai-chat',
    badge: '本地免 Key',
    tip: '本机跑开源模型，API Key 随便填 ollama 即可',
    keyPlaceholder: 'ollama',
  },
];

export type CoreStepKey = 'model' | 'qq' | 'persona';

export interface CoreStep {
  key: CoreStepKey;
  title: string;
  ok: boolean;
  summary: string;
  actionLabel: string;
  tab: ConfigTabId;
  /** 对应 SetupWizard 的 0 起始步骤下标：1=模型接入、2=QQ 凭据、3=角色与互动 */
  wizardStep: number;
}

export interface ConfigIssue {
  id: string;
  level: 'error' | 'warning' | 'tip';
  title: string;
  description: string;
  tab: ConfigTabId;
  actionLabel: string;
}

export type ConfigTabStatus = 'ok' | 'warning' | 'error';

export interface ConfigHealthReport {
  coreSteps: CoreStep[];
  issues: ConfigIssue[];
  tabStatus: Partial<Record<ConfigTabId, ConfigTabStatus>>;
  coreReady: boolean;
  coreDoneCount: number;
  coreTotalCount: number;
  scorePercent: number;
}

const PROVIDER_ID_RE = /^[a-z][a-z0-9\-_]*$/;
const HTTP_URL_RE = /^https?:\/\//i;

/** 取当前人格模式下的角色名（已 trim） */
export function resolveRoleName(cfg: BotConfig): string {
  if (cfg.personaMode === 'emergent') {
    return (cfg.emergentPersona?.name ?? '').trim();
  }
  return (cfg.persona?.name ?? '').trim();
}

/** activeEmbedder 是否可用：providerId、modelId、对应 Provider 的 apiKey 缺一不可 */
function hasValidEmbedder(cfg: BotConfig): boolean {
  const ae = cfg.activeEmbedder;
  if (!ae?.providerId || !ae.modelId?.trim()) return false;
  const provider = cfg.providers.find((p) => p.id === ae.providerId);
  return !!provider && !!provider.apiKey?.trim();
}

function evaluateModelStep(cfg: BotConfig): CoreStep {
  if (cfg.mode === 'dsh') {
    const endpoint = (cfg.dsh?.endpoint ?? '').trim();
    if (!endpoint) {
      return {
        key: 'model',
        title: '模型服务',
        ok: false,
        summary: '尚未填写 DSH 网关 Endpoint，消息无法转发',
        actionLabel: '配置 DSH 网关',
        tab: 'dsh',
        wizardStep: 1,
      };
    }
    if (!HTTP_URL_RE.test(endpoint)) {
      return {
        key: 'model',
        title: '模型服务',
        ok: false,
        summary: 'DSH Endpoint 需以 http:// 或 https:// 开头',
        actionLabel: '修正 DSH 地址',
        tab: 'dsh',
        wizardStep: 1,
      };
    }
    return {
      key: 'model',
      title: '模型服务',
      ok: true,
      summary: `DSH 转发 · ${endpoint}`,
      actionLabel: '调整 DSH 网关',
      tab: 'dsh',
      wizardStep: 1,
    };
  }

  const activeProvider = cfg.providers.find((p) => p.id === cfg.activeLLM.providerId);
  const modelId = (cfg.activeLLM?.modelId ?? '').trim();
  if (!activeProvider) {
    return {
      key: 'model',
      title: '模型服务',
      ok: false,
      summary: '尚未选择模型服务商，请先套用预设或添加 Provider',
      actionLabel: '配置模型服务',
      tab: 'llm',
      wizardStep: 1,
    };
  }
  if (!activeProvider.apiKey?.trim()) {
    return {
      key: 'model',
      title: '模型服务',
      ok: false,
      summary: `「${activeProvider.name || activeProvider.id}」尚未填写 API Key`,
      actionLabel: '填写 API Key',
      tab: 'llm',
      wizardStep: 1,
    };
  }
  if (!HTTP_URL_RE.test((activeProvider.baseUrl ?? '').trim())) {
    return {
      key: 'model',
      title: '模型服务',
      ok: false,
      summary: `「${activeProvider.name || activeProvider.id}」的 API 地址需以 http:// 或 https:// 开头`,
      actionLabel: '修正 API 地址',
      tab: 'llm',
      wizardStep: 1,
    };
  }
  if (!modelId) {
    return {
      key: 'model',
      title: '模型服务',
      ok: false,
      summary: '尚未选择主对话模型，请选择或手动填写 Model ID',
      actionLabel: '选择主模型',
      tab: 'llm',
      wizardStep: 1,
    };
  }
  return {
    key: 'model',
    title: '模型服务',
    ok: true,
    summary: `${activeProvider.name || activeProvider.id} · ${modelId}`,
    actionLabel: '调整模型服务',
    tab: 'llm',
    wizardStep: 1,
  };
}

/**
 * 配置体检与就绪度分析：
 * - 3 个核心必配步骤（模型服务 / QQ 凭据 / 角色人格）
 * - 配置联动隐患（error）与体验优化建议（tip）
 * - 各 Tab 的状态徽标 + 综合就绪度评分
 */
export function evaluateConfigHealth(cfg: BotConfig): ConfigHealthReport {
  const issues: ConfigIssue[] = [];

  const embedderOk = hasValidEmbedder(cfg);
  const roleName = resolveRoleName(cfg);

  // ---------- error 级：明显配置冲突 / 损坏 ----------
  if (cfg.mem0?.enabled && !embedderOk) {
    issues.push({
      id: 'mem0-no-embedder',
      level: 'error',
      title: '长期记忆缺少可用向量模型',
      description: '已开启长期记忆（Mem0），但尚未配置可用的 Embedding 向量模型，记忆将无法读写',
      tab: 'embedder',
      actionLabel: '配置 Embedding',
    });
  }

  if (cfg.media?.enabled && cfg.media?.image?.enabled && (!cfg.media.image.providerId || !cfg.media.image.modelId)) {
    issues.push({
      id: 'image-gen-incomplete',
      level: 'error',
      title: 'AI 生图配置不完整',
      description: '已开启 AI 生图，但尚未指定生图 Provider 或模型',
      tab: 'media',
      actionLabel: '完善生图配置',
    });
  }

  if (cfg.tts?.enabled && cfg.tts.engine === 'fish' && (!cfg.tts.fish?.apiKey || !cfg.tts.fish?.voiceId)) {
    issues.push({
      id: 'tts-fish-incomplete',
      level: 'error',
      title: 'Fish Audio 语音配置不完整',
      description: '语音回复选择了 Fish Audio，但未填写 API Key 或音色 ID',
      tab: 'tts',
      actionLabel: '完善语音配置',
    });
  }

  if (cfg.sync?.enabled && cfg.sync?.autoPush && !cfg.sync?.remote?.trim()) {
    issues.push({
      id: 'sync-no-remote',
      level: 'error',
      title: 'Git 自动同步缺少远端地址',
      description: '已开启 Git 自动同步，但未填写远端仓库地址',
      tab: 'sync',
      actionLabel: '填写远端地址',
    });
  }

  if (cfg.mode === 'local') {
    cfg.providers.forEach((p, i) => {
      const reasons: string[] = [];
      if (!HTTP_URL_RE.test((p.baseUrl ?? '').trim())) {
        reasons.push('API 地址需以 http:// 或 https:// 开头');
      }
      if (!PROVIDER_ID_RE.test(p.id)) {
        reasons.push('Provider ID 需以小写字母开头，只能含小写字母、数字、-、_');
      }
      if (reasons.length > 0) {
        issues.push({
          id: `provider-invalid-${p.id || i}`,
          level: 'error',
          title: `「${p.name || p.id || '未命名 Provider'}」配置有误`,
          description: reasons.join('；'),
          tab: 'llm',
          actionLabel: '修正模型设置',
        });
      }
    });
  }

  // ---------- tip 级：体验优化建议 ----------
  const keywords = cfg.reply?.keywords ?? [];
  const keywordIncludesRole = !!roleName && keywords.some((k) => k.trim() === roleName);
  if (roleName && !keywordIncludesRole) {
    issues.push({
      id: 'role-keyword-missing',
      level: 'tip',
      title: '角色名未加入必回关键词',
      description: `必回关键词中未包含角色名「${roleName}」，群友不 @ 直接喊名字时可能被潜水闸门跳过`,
      tab: 'interact',
      actionLabel: '去互动设置',
    });
  }

  if (!embedderOk && !cfg.mem0?.enabled) {
    issues.push({
      id: 'embedder-missing',
      level: 'tip',
      title: '尚未配置 Embedding 向量模型',
      description: '尚未配置 Embedding 向量模型（知识库当前使用关键词检索，配置后可开启长期记忆与向量检索）',
      tab: 'embedder',
      actionLabel: '配置 Embedding',
    });
  }

  if (!cfg.vision?.enabled) {
    issues.push({
      id: 'vision-disabled',
      level: 'tip',
      title: '识图能力未开启',
      description: '识图能力未开启，机器人暂时看不懂群友发送的图片与表情包',
      tab: 'vision',
      actionLabel: '开启识图',
    });
  }

  // ---------- 核心 3 步 ----------
  const modelStep = evaluateModelStep(cfg);

  const qqOk = !!cfg.qq?.appId?.trim() && !!cfg.qq?.appSecret?.trim();
  const qqStep: CoreStep = {
    key: 'qq',
    title: 'QQ 机器人凭据',
    ok: qqOk,
    summary: qqOk
      ? 'AppID 与 AppSecret 已填写'
      : '缺少 AppID 或 AppSecret，机器人无法登录 QQ',
    actionLabel: qqOk ? '修改 QQ 凭据' : '填写 QQ 凭据',
    tab: 'qq',
    wizardStep: 2,
  };

  const personaOk = !!roleName;
  const personaStep: CoreStep = {
    key: 'persona',
    title: '角色人格',
    ok: personaOk,
    summary: personaOk
      ? `当前角色：${roleName}`
      : cfg.personaMode === 'emergent'
        ? '自成长人格尚未填写角色名字'
        : '结构化人格尚未填写角色名字',
    actionLabel: personaOk ? '调整角色人格' : '设置角色人格',
    tab: 'persona',
    wizardStep: 3,
  };

  const coreSteps: CoreStep[] = [modelStep, qqStep, personaStep];
  const coreDoneCount = coreSteps.filter((s) => s.ok).length;
  const coreTotalCount = coreSteps.length;

  // ---------- Tab 状态徽标 ----------
  const tabStatus: Partial<Record<ConfigTabId, ConfigTabStatus>> = {};
  const bump = (tab: ConfigTabId, status: ConfigTabStatus) => {
    const rank: Record<ConfigTabStatus, number> = { ok: 0, warning: 1, error: 2 };
    const cur = tabStatus[tab];
    if (!cur || rank[status] > rank[cur]) tabStatus[tab] = status;
  };
  const setTab = (tab: ConfigTabId, status: ConfigTabStatus | undefined) => {
    if (!status) return;
    // 不把已有 error 降级成 ok / warning
    if (tabStatus[tab] === 'error' && status !== 'error') return;
    tabStatus[tab] = status;
  };

  for (const issue of issues) {
    bump(issue.tab, issue.level === 'error' ? 'error' : 'warning');
  }

  setTab('mode', cfg.mode === 'dsh' && !modelStep.ok ? 'warning' : 'ok');
  setTab('qq', qqOk ? 'ok' : 'warning');
  if (cfg.mode === 'local') {
    setTab('llm', modelStep.ok ? 'ok' : 'warning');
  } else {
    setTab('dsh', modelStep.ok ? 'ok' : 'warning');
  }
  setTab('persona', personaOk ? 'ok' : 'warning');
  setTab('embedder', embedderOk ? 'ok' : cfg.mem0?.enabled ? 'error' : 'warning');
  setTab('mem0', cfg.mem0?.enabled ? (embedderOk ? 'ok' : 'error') : undefined);
  if (roleName) setTab('interact', keywordIncludesRole ? 'ok' : 'warning');
  setTab('vision', cfg.vision?.enabled ? 'ok' : 'warning');
  if (cfg.media?.enabled) {
    const imageBroken = !!cfg.media.image?.enabled && (!cfg.media.image.providerId || !cfg.media.image.modelId);
    setTab('media', imageBroken ? 'error' : 'ok');
  }
  if (cfg.tts?.enabled) {
    const fishBroken = cfg.tts.engine === 'fish' && (!cfg.tts.fish?.apiKey || !cfg.tts.fish?.voiceId);
    setTab('tts', fishBroken ? 'error' : 'ok');
  }
  if (cfg.sync?.enabled) {
    const remoteMissing = !!cfg.sync.autoPush && !cfg.sync.remote?.trim();
    setTab('sync', remoteMissing ? 'error' : 'ok');
  }

  // ---------- 就绪度评分 ----------
  // 核心 3 项各 25 分（共 75）；有效 Embedder +10；必回词/互动合理 +5；识图/媒体/语音任一配妥 +10
  let score = coreDoneCount * 25;
  if (embedderOk) score += 10;

  const replyMode = cfg.reply?.mode ?? 'diving';
  const replyProbability = cfg.reply?.probability ?? 0;
  const interactReasonable =
    keywordIncludesRole ||
    replyMode === 'active' ||
    (replyMode === 'diving' && replyProbability > 0 && replyProbability <= 0.3);
  if (interactReasonable) score += 5;

  const imageBroken = !!cfg.media?.enabled && !!cfg.media?.image?.enabled && (!cfg.media.image.providerId || !cfg.media.image.modelId);
  const visionReady = !!cfg.vision?.enabled;
  const mediaReady = !!cfg.media?.enabled && (!!cfg.media.stickers || (!!cfg.media.image?.enabled && !imageBroken));
  const ttsReady =
    !!cfg.tts?.enabled &&
    (cfg.tts.engine !== 'fish' || (!!cfg.tts.fish?.apiKey && !!cfg.tts.fish?.voiceId));
  if (visionReady || mediaReady || ttsReady) score += 10;

  score = Math.min(100, Math.max(0, score));

  // 核心校验错误：仅核心 Tab 上的 error 才阻止 coreReady（记忆/生图等可选增强的错误不阻塞核心上线）
  const CORE_TABS: ConfigTabId[] = ['mode', 'llm', 'dsh', 'qq', 'persona'];
  const hasCoreError = issues.some((i) => i.level === 'error' && CORE_TABS.includes(i.tab));
  const coreReady = coreDoneCount === coreTotalCount && !hasCoreError;

  return {
    coreSteps,
    issues,
    tabStatus,
    coreReady,
    coreDoneCount,
    coreTotalCount,
    scorePercent: score,
  };
}
