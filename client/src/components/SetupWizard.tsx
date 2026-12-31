import { useEffect, useMemo, useState } from 'react';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import {
  Alert,
  App,
  AutoComplete,
  Button,
  Card,
  Checkbox,
  Col,
  Divider,
  Drawer,
  Input,
  Row,
  Segmented,
  Select,
  Space,
  Steps,
  Switch,
  Tag,
  Typography,
} from 'antd';
import {
  ApiOutlined,
  CheckCircleFilled,
  CloseCircleFilled,
  CloudDownloadOutlined,
  GlobalOutlined,
  HistoryOutlined,
  KeyOutlined,
  PictureOutlined,
  PlusOutlined,
  RocketOutlined,
  SafetyCertificateOutlined,
  SmileOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import {
  api,
  type ActiveEmbedder,
  type BotConfig,
  type DiscoveredModel,
  type EmergentPersona,
  type LLMProvider,
  type Persona,
  type PersonaMode,
  type ProviderProtocol,
} from '../api';
import { PERSONA_PRESETS } from '../pages/persona-presets';
import {
  evaluateConfigHealth,
  PROVIDER_PRESETS,
  resolveRoleName,
  type ConfigTabId,
  type ProviderPreset,
} from '../utils/configHealth';
import { SAKURA_ACCENT } from '../theme';

const { Title, Text, Paragraph, Link } = Typography;

const IRIS = '#6E62B8';
const HTTP_URL_RE = /^https?:\/\//i;
const PROVIDER_ID_RE = /^[a-z][a-z0-9\-_]*$/;

const WIZARD_STEPS: { title: string }[] = [
  { title: '运行模式' },
  { title: '模型接入' },
  { title: 'QQ 凭据' },
  { title: '角色与互动' },
  { title: '增强与上线' },
];

const PROTOCOL_OPTIONS: Array<{ value: ProviderProtocol; label: string }> = [
  { value: 'openai-chat', label: 'OpenAI Chat Completions（最通用）' },
  { value: 'openai-response', label: 'OpenAI Responses（新 API）' },
  { value: 'anthropic-messages', label: 'Anthropic Messages（Claude）' },
  { value: 'gemini-generate', label: 'Google Gemini generateContent' },
];

const EMBEDDING_MODEL_SUGGESTIONS: string[] = [
  'embedding-3',
  'BAAI/bge-m3',
  'text-embedding-3-small',
  'text-embedding-v3',
];

const QQ_CHECKLIST: string[] = [
  '在 QQ 开放平台创建机器人，从「开发管理」复制 AppID 和 AppSecret（注意不是 Token）。',
  '在「开发管理 → IP 白名单」中添加部署机器人的公网出口 IP（最常见连接失败原因）。',
  '在「开发设置 / 事件订阅」勾选：群聊 @ 消息（必开）、接收群全量消息（想不 @ 也能自然搭话必开）、主动消息（想主动搭话/定时提醒必开）。',
  '在沙盒配置添加测试群，或提交上线后把机器人拉进 QQ 群。',
];

/** 体检问题对应的向导步骤（0 起始）；不在向导内的 Tab 返回 undefined */
function issueJumpStep(tab: ConfigTabId): number | undefined {
  switch (tab) {
    case 'mode':
      return 0;
    case 'llm':
    case 'dsh':
      return 1;
    case 'qq':
      return 2;
    case 'persona':
    case 'interact':
      return 3;
    case 'embedder':
    case 'mem0':
    case 'vision':
    case 'media':
      return 4;
    default:
      return undefined;
  }
}

const ISSUE_TAB_LABEL: Partial<Record<ConfigTabId, string>> = {
  tts: '语音回复',
  sync: '同步仓库',
};

interface TestFeedback {
  ok: boolean;
  text: string;
  pending?: boolean;
}

function Field({
  label,
  hint,
  danger,
  children,
}: {
  label: string;
  hint?: string;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ marginBottom: 4, fontWeight: 500, fontSize: 13 }}>{label}</div>
      {children}
      {hint && (
        <div style={{ marginTop: 4, fontSize: 12, color: danger ? '#ff4d4f' : '#8A8FA8', lineHeight: 1.6 }}>
          {hint}
        </div>
      )}
    </div>
  );
}

export interface SetupWizardProps {
  open: boolean;
  onClose: () => void;
  cfg: BotConfig;
  setCfg: Dispatch<SetStateAction<BotConfig>>;
  /** 向导内点击最终「保存并上线」成功后的回调（通知父组件同步 origin 状态） */
  onSaved?: (savedCfg: BotConfig) => void;
  /** 打开时定位到的步骤下标（0 起始，0=运行模式、1=模型接入、2=QQ 凭据、3=角色与互动、4=增强与上线） */
  initialStep?: number;
}

export default function SetupWizard({ open, onClose, cfg, setCfg, onSaved, initialStep }: SetupWizardProps) {
  const { message } = App.useApp();

  const [step, setStep] = useState(0);
  const [editingProviderId, setEditingProviderId] = useState('');
  const [discovering, setDiscovering] = useState(false);
  const [testingLLM, setTestingLLM] = useState(false);
  const [llmTest, setLlmTest] = useState<TestFeedback | null>(null);
  const [testingDsh, setTestingDsh] = useState(false);
  const [dshTest, setDshTest] = useState<TestFeedback | null>(null);
  const [testingQQ, setTestingQQ] = useState(false);
  const [qqTest, setQqTest] = useState<TestFeedback | null>(null);
  const [qqChecks, setQqChecks] = useState<boolean[]>([false, false, false, false]);
  const [testingEmbedder, setTestingEmbedder] = useState(false);
  const [embedderTest, setEmbedderTest] = useState<TestFeedback | null>(null);
  const [saving, setSaving] = useState(false);

  // 打开抽屉时重置到指定步骤与瞬态测试结果（不重置用户已编辑的 cfg）
  useEffect(() => {
    if (!open) return;
    const max = WIZARD_STEPS.length - 1;
    const init =
      typeof initialStep === 'number' && Number.isFinite(initialStep)
        ? Math.min(max, Math.max(0, Math.round(initialStep)))
        : 0;
    setStep(init);
    setEditingProviderId(cfg.activeLLM.providerId || cfg.providers[0]?.id || '');
    setLlmTest(null);
    setDshTest(null);
    setQqTest(null);
    setEmbedderTest(null);
    setDiscovering(false);
    setTestingLLM(false);
    setTestingDsh(false);
    setTestingQQ(false);
    setTestingEmbedder(false);
    setSaving(false);
    // 只在打开或指定步骤变化时初始化，避免父组件更新 cfg 时重置用户正在查看的步骤
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialStep]);

  // ---------- 通用 setter ----------
  const set = <K extends keyof BotConfig>(k: K, v: BotConfig[K]) =>
    setCfg((c) => ({ ...c, [k]: v }));

  const setQQ = <K extends keyof BotConfig['qq']>(k: K, v: BotConfig['qq'][K]) =>
    setCfg((c) => ({ ...c, qq: { ...c.qq, [k]: v } }));

  const setDSH = <K extends keyof BotConfig['dsh']>(k: K, v: BotConfig['dsh'][K]) =>
    setCfg((c) => ({ ...c, dsh: { ...c.dsh, [k]: v } }));

  const setMem0 = <K extends keyof BotConfig['mem0']>(k: K, v: BotConfig['mem0'][K]) =>
    setCfg((c) => ({ ...c, mem0: { ...c.mem0, [k]: v } }));

  const setVision = <K extends keyof BotConfig['vision']>(k: K, v: BotConfig['vision'][K]) =>
    setCfg((c) => ({ ...c, vision: { ...c.vision, [k]: v } }));

  const setActiveEmbedder = (patch: Partial<ActiveEmbedder>) =>
    setCfg((c) => ({
      ...c,
      activeEmbedder: { providerId: '', modelId: '', dimension: 1536, ...(c.activeEmbedder ?? {}), ...patch },
    }));

  const updateProvider = (id: string, patch: Partial<LLMProvider>) =>
    setCfg((c) => ({ ...c, providers: c.providers.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));

  const setPersona = (patch: Partial<Persona>) =>
    setCfg((c) => ({ ...c, persona: { ...c.persona, ...patch } }));

  const setPersonaSpeech = (patch: Partial<Persona['speech']>) =>
    setCfg((c) => ({ ...c, persona: { ...c.persona, speech: { ...c.persona.speech, ...patch } } }));

  const setEmergent = (patch: Partial<EmergentPersona>) =>
    setCfg((c) => {
      const base: EmergentPersona = c.emergentPersona ?? {
        name: '',
        identity: '',
        relations: '',
        originMemories: '',
        nativeTraits: '',
        tone: '',
      };
      return { ...c, emergentPersona: { ...base, ...patch } };
    });

  // ---------- 派生数据 ----------
  const health = useMemo(() => evaluateConfigHealth(cfg), [cfg]);
  const roleName = resolveRoleName(cfg);
  const keywords = cfg.reply?.keywords ?? [];
  const hasRoleKeyword = !!roleName && keywords.some((k) => k.trim() === roleName);
  const activeEmbedder: ActiveEmbedder = cfg.activeEmbedder ?? { providerId: '', modelId: '', dimension: 1536 };

  const editingProvider =
    cfg.providers.find((p) => p.id === editingProviderId) ??
    cfg.providers.find((p) => p.id === cfg.activeLLM.providerId) ??
    cfg.providers[0];

  const currentPreset = editingProvider
    ? PROVIDER_PRESETS.find((p) => p.id === editingProvider.id)
    : undefined;

  const baseUrlInvalid =
    !!editingProvider &&
    !!editingProvider.baseUrl.trim() &&
    !HTTP_URL_RE.test(editingProvider.baseUrl.trim());

  const modelOptions = useMemo(() => {
    if (!editingProvider) return [];
    const preset = PROVIDER_PRESETS.find((p) => p.id === editingProvider.id);
    const ids = new Set<string>();
    editingProvider.models.forEach((m) => {
      if (m.id) ids.add(m.id);
    });
    (preset?.recommendedModels ?? []).forEach((id) => ids.add(id));
    if (editingProvider.id === cfg.activeLLM.providerId && cfg.activeLLM.modelId) {
      ids.add(cfg.activeLLM.modelId);
    }
    return Array.from(ids).map((id) => {
      const found = editingProvider.models.find((m) => m.id === id);
      const label = found?.name && found.name !== id ? `${found.name} · ${id}` : id;
      return { value: id, label };
    });
  }, [editingProvider, cfg.activeLLM.providerId, cfg.activeLLM.modelId]);

  const embedProvider = cfg.providers.find((p) => p.id === activeEmbedder.providerId);

  const embeddingModelOptions = useMemo(() => {
    const ids = new Set<string>(EMBEDDING_MODEL_SUGGESTIONS);
    const p = cfg.providers.find((x) => x.id === activeEmbedder.providerId);
    const preset = p ? PROVIDER_PRESETS.find((x) => x.id === p.id) : undefined;
    if (preset?.defaultEmbeddingModel) ids.add(preset.defaultEmbeddingModel);
    if (activeEmbedder.modelId) ids.add(activeEmbedder.modelId);
    return Array.from(ids).map((id) => ({ value: id }));
  }, [cfg.providers, activeEmbedder.providerId, activeEmbedder.modelId]);

  // ---------- 服务商与模型 ----------
  const selectProvider = (id: string) => {
    const p = cfg.providers.find((x) => x.id === id);
    setEditingProviderId(id);
    setLlmTest(null);
    setCfg((c) => {
      if (c.activeLLM.providerId === id) return c;
      return {
        ...c,
        activeLLM: { ...c.activeLLM, providerId: id, modelId: p?.models[0]?.id ?? '' },
      };
    });
  };

  const applyPreset = (preset: ProviderPreset) => {
    const existing = cfg.providers.find((p) => p.id === preset.id);
    setLlmTest(null);
    if (existing) {
      setEditingProviderId(existing.id);
      setCfg((c) => {
        const fallbackModel = existing.models[0]?.id ?? preset.recommendedModels?.[0] ?? '';
        if (c.activeLLM.providerId === existing.id) {
          if (c.activeLLM.modelId.trim()) return c;
          return { ...c, activeLLM: { ...c.activeLLM, modelId: fallbackModel } };
        }
        return {
          ...c,
          activeLLM: { ...c.activeLLM, providerId: existing.id, modelId: fallbackModel },
        };
      });
      message.info(`已切换到 ${preset.name}，请在下方确认配置`);
      return;
    }
    const np: LLMProvider = {
      id: preset.id,
      name: preset.name,
      baseUrl: preset.baseUrl,
      protocol: preset.protocol,
      apiKey: '',
      models: (preset.recommendedModels ?? []).map((id) => ({ id })),
    };
    setEditingProviderId(np.id);
    setCfg((c) => ({
      ...c,
      providers: [...c.providers, np],
      activeLLM: { ...c.activeLLM, providerId: np.id, modelId: preset.recommendedModels?.[0] ?? '' },
    }));
    message.success(`已套用 ${preset.name} 模板，请在下方填入 API Key`);
  };

  const addBlankProvider = () => {
    let n = cfg.providers.length + 1;
    let id = `custom-${n}`;
    while (cfg.providers.some((p) => p.id === id)) {
      n += 1;
      id = `custom-${n}`;
    }
    const np: LLMProvider = {
      id,
      name: `自定义服务商 ${n}`,
      baseUrl: '',
      protocol: 'openai-chat',
      apiKey: '',
      models: [],
    };
    setEditingProviderId(np.id);
    setLlmTest(null);
    setCfg((c) => ({
      ...c,
      providers: [...c.providers, np],
      activeLLM: { ...c.activeLLM, providerId: np.id, modelId: '' },
    }));
    message.info(`已添加「${np.name}」，请在下方填写 API 地址、Key 与模型 ID`);
  };

  const setModelId = (modelId: string) => {
    if (!editingProvider) return;
    setLlmTest(null);
    setCfg((c) => ({
      ...c,
      activeLLM: { ...c.activeLLM, providerId: editingProvider.id, modelId },
    }));
  };

  const discoverModels = async () => {
    const p = editingProvider;
    if (!p) {
      message.warning('请先选择或添加一个 Provider');
      return;
    }
    if (!p.baseUrl.trim() || !HTTP_URL_RE.test(p.baseUrl.trim())) {
      message.warning('请先填写以 http(s):// 开头的 API 地址');
      return;
    }
    if (!p.apiKey.trim()) {
      message.warning('请先填写 API Key');
      return;
    }
    setDiscovering(true);
    try {
      const res = await api<{ ok: boolean; models?: DiscoveredModel[]; count?: number; message?: string }>(
        '/api/providers/discover',
        {
          method: 'POST',
          body: JSON.stringify({ provider: p }),
        },
      );
      const models = res.models ?? [];
      if (res.ok && models.length > 0) {
        updateProvider(p.id, { models, lastDiscoverAt: Date.now() });
        if (cfg.activeLLM.providerId === p.id) {
          const firstId = models[0].id;
          setCfg((c) => {
            const cur = models.find((m) => m.id === c.activeLLM.modelId)?.id ?? firstId;
            return { ...c, activeLLM: { ...c.activeLLM, modelId: cur } };
          });
        }
        message.success(`发现 ${res.count ?? models.length} 个模型，已写入模型列表`);
      } else if (res.ok) {
        message.warning('接口返回了 0 个模型，可直接在下方手动输入模型 ID');
      } else {
        message.error('拉取失败：' + (res.message ?? '未知错误'));
      }
    } catch (e) {
      message.error('请求异常：' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setDiscovering(false);
    }
  };

  const testLLM = async () => {
    const p = editingProvider;
    if (!p) {
      message.warning('请先选择或添加一个 Provider');
      return;
    }
    if (!HTTP_URL_RE.test(p.baseUrl.trim())) {
      message.warning('请先填写以 http(s):// 开头的 API 地址');
      return;
    }
    if (!p.apiKey.trim()) {
      message.warning('请先填写 API Key');
      return;
    }
    const preset = PROVIDER_PRESETS.find((x) => x.id === p.id);
    const activeForProvider = cfg.activeLLM.providerId === p.id;
    const modelId = (
      (activeForProvider ? cfg.activeLLM.modelId : '') ||
      p.models[0]?.id ||
      preset?.recommendedModels?.[0] ||
      ''
    ).trim();
    if (!modelId) {
      message.warning('请先选择或填写主对话模型 Model ID');
      return;
    }
    setTestingLLM(true);
    setLlmTest({ ok: false, text: '正在测试对话连通性…', pending: true });
    try {
      const res = await api<{ ok: boolean; message?: string; reply?: string }>('/api/providers/test', {
        method: 'POST',
        body: JSON.stringify({ provider: p, modelId }),
      });
      setLlmTest(
        res.ok
          ? {
              ok: true,
              text: `连通成功：${modelId} 回复「${(res.reply ?? '').slice(0, 60) || '(空)'}」`,
            }
          : { ok: false, text: `连接失败：${res.message ?? '未知错误'}` },
      );
    } catch (e) {
      setLlmTest({ ok: false, text: '请求异常：' + (e instanceof Error ? e.message : String(e)) });
    } finally {
      setTestingLLM(false);
    }
  };

  const testDSH = async () => {
    if (!cfg.dsh.endpoint.trim()) {
      message.warning('请先填写 DSH Endpoint');
      return;
    }
    if (!HTTP_URL_RE.test(cfg.dsh.endpoint.trim())) {
      message.warning('DSH Endpoint 需要是 http(s) 链接');
      return;
    }
    setTestingDsh(true);
    setDshTest({ ok: false, text: '正在测试 DSH 连通性…', pending: true });
    try {
      const res = await api<{ ok: boolean; status?: number; body?: string; message?: string }>('/api/test-dsh', {
        method: 'POST',
        body: JSON.stringify({ endpoint: cfg.dsh.endpoint, secret: cfg.dsh.secret }),
      });
      setDshTest(
        res.ok
          ? {
              ok: true,
              text: `DSH 连通成功！HTTP ${res.status ?? 200}${res.body ? ' · ' + res.body.slice(0, 80) : ''}`,
            }
          : { ok: false, text: `DSH 连接失败：${res.message ?? 'HTTP ' + (res.status ?? '?')}` },
      );
    } catch (e) {
      setDshTest({ ok: false, text: '请求异常：' + (e instanceof Error ? e.message : String(e)) });
    } finally {
      setTestingDsh(false);
    }
  };

  // ---------- QQ ----------
  const testQQ = async () => {
    if (!cfg.qq.appId.trim() || !cfg.qq.appSecret.trim()) {
      message.warning('请先填写 AppID 和 AppSecret');
      return;
    }
    setTestingQQ(true);
    setQqTest({ ok: false, text: '正在向 QQ 开放平台验证凭据…', pending: true });
    try {
      const res = await api<{
        ok: boolean;
        expiresIn?: number;
        gatewayUrl?: string;
        botUsername?: string;
        message: string;
      }>('/api/qq/test', {
        method: 'POST',
        body: JSON.stringify(cfg.qq),
      });
      if (res.ok) {
        const parts = [
          res.botUsername ? `机器人：${res.botUsername}` : '',
          res.gatewayUrl ? `网关：${res.gatewayUrl}` : '',
          res.expiresIn ? `Token 有效期约 ${Math.max(1, Math.round(res.expiresIn / 60))} 分钟` : '',
        ].filter(Boolean);
        setQqTest({
          ok: true,
          text: parts.join(' · ') || res.message || '凭据有效，已成功获取 Access Token',
        });
      } else {
        setQqTest({
          ok: false,
          text:
            res.message ||
            '验证失败：请检查 AppID / AppSecret 是否填错（注意不是 Token），以及「开发管理 → IP 白名单」是否已加入部署机器的公网出口 IP。',
        });
      }
    } catch (e) {
      setQqTest({
        ok: false,
        text:
          '验证请求失败：' +
          (e instanceof Error ? e.message : String(e)) +
          '。请检查网络，以及 AppSecret 和 IP 白名单是否正确。',
      });
    } finally {
      setTestingQQ(false);
    }
  };

  // ---------- 角色与互动 ----------
  const setPersonaMode = (mode: PersonaMode) => {
    setCfg((c) => {
      if (mode === 'structured') return { ...c, personaMode: 'structured' };
      const ep: EmergentPersona = c.emergentPersona ?? {
        name: '',
        identity: '',
        relations: '',
        originMemories: '',
        nativeTraits: '',
        tone: '',
      };
      return {
        ...c,
        personaMode: 'emergent',
        emergentPersona: { ...ep, name: ep.name || c.persona?.name || '' },
      };
    });
  };

  const applyPersonaPreset = (preset: Persona) => {
    setCfg((c) => ({ ...c, persona: structuredClone(preset) }));
    message.success(`已套用「${preset.name}」人格预设，可在下方继续微调`);
  };

  const setReplyMode = (mode: 'diving' | 'active') => {
    setCfg((c) => ({
      ...c,
      reply: {
        ...c.reply,
        mode,
        probability: mode === 'diving' ? 0.08 : c.reply.probability,
      },
    }));
  };

  const addRoleKeyword = () => {
    if (!roleName) return;
    setCfg((c) => {
      const kws = c.reply?.keywords ?? [];
      if (kws.some((k) => k.trim() === roleName)) return c;
      return { ...c, reply: { ...c.reply, keywords: [...kws, roleName] } };
    });
    message.success(`已将「${roleName}」加入必回关键词`);
  };

  // ---------- 增强 ----------
  const selectEmbedProvider = (providerId: string) => {
    const preset = PROVIDER_PRESETS.find((x) => x.id === providerId);
    setEmbedderTest(null);
    setActiveEmbedder({ providerId, modelId: preset?.defaultEmbeddingModel ?? '' });
  };

  const testEmbedder = async () => {
    const p = cfg.providers.find((x) => x.id === activeEmbedder.providerId);
    if (!p) {
      message.warning('请先选择向量 Provider（可复用第 2 步已配置的模型服务商）');
      return;
    }
    if (!p.apiKey.trim()) {
      message.warning(`「${p.name || p.id}」还没有填写 API Key，请先回到第 2 步补上`);
      return;
    }
    if (!activeEmbedder.modelId.trim()) {
      message.warning('请填写 Embedding 模型 ID');
      return;
    }
    setTestingEmbedder(true);
    setEmbedderTest({ ok: false, text: '正在测试向量模型…', pending: true });
    try {
      const res = await api<{ ok: boolean; dimension?: number; message?: string }>('/api/embedders/test', {
        method: 'POST',
        body: JSON.stringify({ provider: p, modelId: activeEmbedder.modelId }),
      });
      if (res.ok && res.dimension) {
        setActiveEmbedder({ dimension: res.dimension });
        setMem0('enabled', true);
        setEmbedderTest({
          ok: true,
          text: `向量模型可用，维度 ${res.dimension} 已自动填入，并已为你开启长期记忆`,
        });
      } else {
        setEmbedderTest({ ok: false, text: `测试失败：${res.message ?? '未知错误'}` });
      }
    } catch (e) {
      setEmbedderTest({ ok: false, text: '请求异常：' + (e instanceof Error ? e.message : String(e)) });
    } finally {
      setTestingEmbedder(false);
    }
  };

  const setStickerEnabled = (on: boolean) => {
    setCfg((c) => ({
      ...c,
      media: {
        ...c.media,
        enabled: on,
        stickers: on,
        autoCollect: on,
      },
    }));
  };

  // ---------- 保存并上线 ----------
  const validate = (): { step: number; msg: string } | null => {
    if (!cfg.server?.port || cfg.server.port < 1 || cfg.server.port > 65535) {
      return { step: -1, msg: '监听端口需在 1-65535 之间，请保存后到「高级」Tab 修改' };
    }
    if (cfg.mode === 'local') {
      if (cfg.providers.length === 0) {
        return { step: 1, msg: '至少配置一个模型服务商（Provider），请在第 2 步套用预设或添加自定义服务商' };
      }
      for (const p of cfg.providers) {
        if (!p.id || !PROVIDER_ID_RE.test(p.id)) {
          return {
            step: 1,
            msg: `Provider「${p.name || p.id || '未命名'}」的 ID 不合法：需小写字母开头，只能含小写字母/数字/-/_（例如 zhipu）`,
          };
        }
        if (!p.baseUrl || !HTTP_URL_RE.test(p.baseUrl.trim())) {
          return { step: 1, msg: `「${p.name || p.id}」的 API 地址需要以 http:// 或 https:// 开头` };
        }
      }
      const activeProvider = cfg.providers.find((p) => p.id === cfg.activeLLM.providerId);
      if (!activeProvider) {
        return { step: 1, msg: '当前激活的 Provider 不存在，请重新选择' };
      }
      if (!activeProvider.apiKey.trim()) {
        return { step: 1, msg: `「${activeProvider.name || activeProvider.id}」尚未填写 API Key` };
      }
      if (!cfg.activeLLM.modelId.trim()) {
        return { step: 1, msg: '请选择或手动填写主对话模型 Model ID' };
      }
    } else {
      if (!cfg.dsh.endpoint.trim()) {
        return { step: 1, msg: 'DSH 模式需要填写 Endpoint' };
      }
      if (!HTTP_URL_RE.test(cfg.dsh.endpoint.trim())) {
        return { step: 1, msg: 'DSH Endpoint 需要是 http(s) 链接' };
      }
    }
    if (!cfg.qq.appId.trim() || !cfg.qq.appSecret.trim()) {
      return { step: 2, msg: 'QQ 的 AppID 和 AppSecret 不能为空，请先在「QQ 凭据」里填写' };
    }
    if (!roleName) {
      return {
        step: 3,
        msg: cfg.personaMode === 'emergent' ? '请先为自成长人格填写角色名字' : '请先为结构化人格填写角色名字',
      };
    }
    return null;
  };

  const saveAndLaunch = async () => {
    const err = validate();
    if (err) {
      message.error(err.msg);
      if (err.step >= 0) setStep(err.step);
      return;
    }
    setSaving(true);
    try {
      await api('/api/config', {
        method: 'POST',
        body: JSON.stringify(cfg),
      });
      message.success('✨ 配置已保存并热重载生效！');
      onSaved?.(cfg);
      onClose();
    } catch (e) {
      message.error('保存失败：' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setSaving(false);
    }
  };

  // ---------- 渲染 ----------
  const drawerTitle = (
    <Space size={8} wrap>
      <span
        style={{
          display: 'inline-flex',
          width: 30,
          height: 30,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 9,
          background: 'rgba(110, 98, 184, 0.12)',
          color: IRIS,
          fontSize: 16,
        }}
      >
        <RocketOutlined />
      </span>
      <span style={{ fontWeight: 600 }}>开箱配置向导</span>
      <Tag style={{ marginInlineEnd: 0, background: SAKURA_ACCENT, border: 'none', color: '#6B3F50' }}>
        5 步上线
      </Tag>
      <Tag color={health.coreReady ? 'success' : 'default'} style={{ marginInlineEnd: 0 }}>
        {health.coreReady ? '核心已就绪' : `核心必配 ${health.coreDoneCount}/${health.coreTotalCount}`}
      </Tag>
    </Space>
  );

  const drawerFooter = (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      <Button type="text" onClick={onClose}>
        稍后自己配（关闭）
      </Button>
      <Space>
        {step > 0 && <Button onClick={() => setStep((s) => Math.max(0, s - 1))}>上一步</Button>}
        {step < WIZARD_STEPS.length - 1 ? (
          <Button
            type="primary"
            onClick={() => setStep((s) => Math.min(WIZARD_STEPS.length - 1, s + 1))}
          >
            下一步
          </Button>
        ) : (
          <Button type="primary" icon={<RocketOutlined />} loading={saving} onClick={saveAndLaunch}>
            保存配置并立即上线
          </Button>
        )}
      </Space>
    </div>
  );

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="min(760px, 100vw)"
      title={drawerTitle}
      footer={drawerFooter}
      styles={{ body: { paddingTop: 16 } }}
    >
      <Steps
        size="small"
        current={step}
        onChange={(v) => setStep(v)}
        items={WIZARD_STEPS}
        style={{ marginBottom: 20 }}
      />

      {/* ================= 第 1 步：运行模式 ================= */}
      {step === 0 && (
        <div>
          <Title level={5} style={{ marginTop: 0, marginBottom: 4 }}>
            选择运行模式
          </Title>
          <Text type="secondary">不确定选哪个？选「本地 LLM 直连」即可，之后随时能改。</Text>
          <Row gutter={[12, 12]} style={{ marginTop: 16 }}>
            <Col xs={24} sm={12}>
              <Card
                hoverable
                onClick={() => set('mode', 'local')}
                style={{
                  height: '100%',
                  borderColor: cfg.mode === 'local' ? IRIS : undefined,
                  boxShadow: cfg.mode === 'local' ? '0 0 0 2px rgba(110, 98, 184, 0.15)' : undefined,
                  background: cfg.mode === 'local' ? 'rgba(110, 98, 184, 0.04)' : undefined,
                }}
              >
                <Space align="start" style={{ width: '100%' }}>
                  <ApiOutlined style={{ fontSize: 20, color: IRIS, marginTop: 2 }} />
                  <div style={{ flex: 1 }}>
                    <Space size={6} wrap>
                      <Text strong>本地 LLM 直连</Text>
                      <Tag color="purple" style={{ marginInlineEnd: 0 }}>
                        推荐 95% 用户
                      </Tag>
                      {cfg.mode === 'local' && <CheckCircleFilled style={{ color: IRIS }} />}
                    </Space>
                    <Paragraph type="secondary" style={{ margin: '6px 0 0', fontSize: 12 }}>
                      直接调用 DeepSeek、智谱、硅基流动、通义等任意 OpenAI 兼容 / Anthropic / Gemini
                      接口，配置简单、延迟低。
                    </Paragraph>
                  </div>
                </Space>
              </Card>
            </Col>
            <Col xs={24} sm={12}>
              <Card
                hoverable
                onClick={() => set('mode', 'dsh')}
                style={{
                  height: '100%',
                  borderColor: cfg.mode === 'dsh' ? IRIS : undefined,
                  boxShadow: cfg.mode === 'dsh' ? '0 0 0 2px rgba(110, 98, 184, 0.15)' : undefined,
                  background: cfg.mode === 'dsh' ? 'rgba(110, 98, 184, 0.04)' : undefined,
                }}
              >
                <Space align="start" style={{ width: '100%' }}>
                  <GlobalOutlined style={{ fontSize: 20, color: IRIS, marginTop: 2 }} />
                  <div style={{ flex: 1 }}>
                    <Space size={6} wrap>
                      <Text strong>DSH 转发模式</Text>
                      <Tag style={{ marginInlineEnd: 0 }}>已有 DeepSeek Harness 网关</Tag>
                      {cfg.mode === 'dsh' && <CheckCircleFilled style={{ color: IRIS }} />}
                    </Space>
                    <Paragraph type="secondary" style={{ margin: '6px 0 0', fontSize: 12 }}>
                      把消息转发给你已经部署好的 DeepSeek Harness Webhook
                      网关，由网关统一调度模型与插件。
                    </Paragraph>
                  </div>
                </Space>
              </Card>
            </Col>
          </Row>
          <div style={{ marginTop: 22 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              上线流程：
            </Text>
            <div
              style={{
                marginTop: 8,
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 6,
              }}
            >
              {['配置大模型', '填 QQ 凭据', '选角色人设', '保存即上线（全程无需重启进程）'].map(
                (label, i, arr) => (
                  <span key={label} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Tag
                      style={{
                        marginInlineEnd: 0,
                        background: '#F3F1FB',
                        color: IRIS,
                        border: 'none',
                      }}
                    >
                      {label}
                    </Tag>
                    {i < arr.length - 1 && <span style={{ color: '#B0B4C8' }}>→</span>}
                  </span>
                ),
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= 第 2 步：模型接入 ================= */}
      {step === 1 && (
        <div>
          <Title level={5} style={{ marginTop: 0, marginBottom: 4 }}>
            {cfg.mode === 'dsh' ? '接入 DSH 网关' : '接入大模型'}
          </Title>
          <Text type="secondary">
            {cfg.mode === 'dsh'
              ? '填写你的 DeepSeek Harness Webhook 地址，测试连通后即可。'
              : '套用常用服务商预设，填入 API Key，再拉取或手填模型 ID 并测试连通。'}
          </Text>

          {cfg.mode === 'dsh' ? (
            <Card size="small" style={{ marginTop: 14 }} title="DSH 网关配置">
              <Field label="Webhook Endpoint" hint="需要以 http:// 或 https:// 开头，例如 https://dsh.example.com/webhook">
                <Input
                  value={cfg.dsh.endpoint}
                  placeholder="https://..."
                  onChange={(e) => {
                    setDshTest(null);
                    setDSH('endpoint', e.target.value);
                  }}
                />
              </Field>
              <Field label="签名密钥 Secret（可选）" hint="填写后会通过 x-dsh-signature 请求头发送给 DSH 网关">
                <Input.Password
                  value={cfg.dsh.secret}
                  placeholder="x-dsh-signature 密钥"
                  autoComplete="new-password"
                  onChange={(e) => {
                    setDshTest(null);
                    setDSH('secret', e.target.value);
                  }}
                />
              </Field>
              <Button icon={<ThunderboltOutlined />} loading={testingDsh} onClick={testDSH}>
                测试 DSH 连通
              </Button>
              {dshTest && (
                <Alert
                  style={{ marginTop: 10 }}
                  showIcon
                  type={dshTest.pending ? 'info' : dshTest.ok ? 'success' : 'error'}
                  message={dshTest.text}
                />
              )}
              <Alert
                style={{ marginTop: 12 }}
                type="info"
                showIcon
                message="DSH 模式无需配置本地 Provider"
                description="消息会转发到你已有的 DeepSeek Harness 网关，由网关统一调度模型与插件。"
              />
            </Card>
          ) : (
            <>
              <Card size="small" title="① 选择常用服务商（一键套用模板）" style={{ marginTop: 14, marginBottom: 12 }}>
                <Space wrap size={[8, 8]}>
                  {PROVIDER_PRESETS.map((preset) => {
                    const active = editingProvider?.id === preset.id;
                    return (
                      <Button
                        key={preset.id}
                        size="small"
                        shape="round"
                        type={active ? 'primary' : 'default'}
                        onClick={() => applyPreset(preset)}
                      >
                        <Space size={4}>
                          <span>{preset.name}</span>
                          {preset.badge && (
                            <span style={{ fontSize: 11, opacity: active ? 0.9 : 0.65 }}>· {preset.badge}</span>
                          )}
                        </Space>
                      </Button>
                    );
                  })}
                </Space>
                {currentPreset && (
                  <div style={{ marginTop: 10, fontSize: 12, color: '#8A8FA8', lineHeight: 1.7 }}>
                    <span>{currentPreset.tip}</span>
                    {currentPreset.docUrl && (
                      <>
                        {' · '}
                        <Link href={currentPreset.docUrl} target="_blank" rel="noreferrer">
                          去获取 API Key ↗
                        </Link>
                      </>
                    )}
                  </div>
                )}
              </Card>

              <Card size="small" title="② 当前服务商配置">
                {editingProvider ? (
                  <>
                    <Field label="当前配置并激活的服务商">
                      <Space.Compact style={{ width: '100%' }}>
                        <Select
                          style={{ flex: 1, minWidth: 0 }}
                          value={editingProvider.id}
                          placeholder="选择 Provider"
                          options={cfg.providers.map((p) => ({
                            value: p.id,
                            label: `${p.name || '未命名'}（${p.id}）`,
                          }))}
                          onChange={(v) => selectProvider(String(v))}
                        />
                        <Button icon={<PlusOutlined />} onClick={addBlankProvider}>
                          自定义 Provider
                        </Button>
                      </Space.Compact>
                    </Field>

                    <Row gutter={12}>
                      <Col xs={24} sm={12}>
                        <Field label="显示名称">
                          <Input
                            value={editingProvider.name}
                            placeholder="例如 DeepSeek 官方"
                            onChange={(e) => updateProvider(editingProvider.id, { name: e.target.value })}
                          />
                        </Field>
                      </Col>
                      <Col xs={24} sm={12}>
                        <Field label="API 协议">
                          <Select<ProviderProtocol>
                            style={{ width: '100%' }}
                            value={editingProvider.protocol}
                            options={PROTOCOL_OPTIONS}
                            onChange={(v) => updateProvider(editingProvider.id, { protocol: v })}
                          />
                        </Field>
                      </Col>
                    </Row>

                    <Field
                      label="API 地址"
                      danger={baseUrlInvalid}
                      hint={
                        baseUrlInvalid
                          ? 'API 地址需以 http:// 或 https:// 开头'
                          : '中转站请填到 /v1 为止，例如 https://api.example.com/v1'
                      }
                    >
                      <Input
                        value={editingProvider.baseUrl}
                        status={baseUrlInvalid ? 'error' : undefined}
                        placeholder="https://api.deepseek.com"
                        onChange={(e) => {
                          setLlmTest(null);
                          updateProvider(editingProvider.id, { baseUrl: e.target.value });
                        }}
                      />
                    </Field>

                    <Field
                      label="API Key"
                      hint={
                        currentPreset?.id === 'ollama'
                          ? '本地 Ollama 不需要真实 Key，随便填 ollama 即可'
                          : '密钥只保存在本机配置文件中；支持直接粘贴，不会明文回显'
                      }
                    >
                      <Input.Password
                        value={editingProvider.apiKey}
                        placeholder={currentPreset?.keyPlaceholder ?? 'sk-...'}
                        autoComplete="new-password"
                        onChange={(e) => {
                          setLlmTest(null);
                          updateProvider(editingProvider.id, { apiKey: e.target.value });
                        }}
                      />
                    </Field>

                    <Divider style={{ margin: '4px 0 12px' }} />

                    <Field
                      label="主对话模型 Model ID"
                      hint="可从拉取结果或预设推荐里选，也可以直接手敲任意模型 ID（中转站不支持 /models 时很有用）"
                    >
                      <AutoComplete
                        style={{ width: '100%' }}
                        value={
                          cfg.activeLLM.providerId === editingProvider.id
                            ? cfg.activeLLM.modelId
                            : editingProvider.models[0]?.id ?? ''
                        }
                        options={modelOptions}
                        placeholder="例如 deepseek-chat，也可直接输入任意模型 ID"
                        filterOption={(input, option) =>
                          String(option?.value ?? '').toLowerCase().includes(input.toLowerCase())
                        }
                        onChange={(v) => setModelId(String(v ?? ''))}
                      />
                    </Field>

                    <Space wrap style={{ marginBottom: 8 }}>
                      <Button icon={<CloudDownloadOutlined />} loading={discovering} onClick={discoverModels}>
                        从接口拉取模型列表
                      </Button>
                      <Button icon={<ThunderboltOutlined />} loading={testingLLM} onClick={testLLM}>
                        测试对话连通性
                      </Button>
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        已缓存 {editingProvider.models.length} 个模型
                      </Text>
                    </Space>

                    {llmTest && (
                      <div style={{ marginTop: 4 }}>
                        <Alert
                          showIcon
                          type={llmTest.pending ? 'info' : llmTest.ok ? 'success' : 'error'}
                          message={llmTest.text}
                        />
                      </div>
                    )}
                  </>
                ) : (
                  <Alert
                    type="info"
                    showIcon
                    message="还没有配置任何服务商"
                    description="点上方任意一个服务商预设即可一键创建，或点下方按钮添加自定义空白 Provider。"
                    action={
                      <Button size="small" type="primary" icon={<PlusOutlined />} onClick={addBlankProvider}>
                        自定义空白 Provider
                      </Button>
                    }
                  />
                )}
              </Card>
            </>
          )}
        </div>
      )}

      {/* ================= 第 3 步：QQ 凭据 ================= */}
      {step === 2 && (
        <div>
          <Title level={5} style={{ marginTop: 0, marginBottom: 4 }}>
            连接 QQ 机器人
          </Title>
          <Text type="secondary">
            从 QQ 开放平台拿到 AppID 与 AppSecret 填进来，验证通过后就能登录机器人。
          </Text>

          <Card
            size="small"
            style={{ marginTop: 14, marginBottom: 12 }}
            title={
              <Space size={6}>
                <KeyOutlined />
                机器人凭据
              </Space>
            }
          >
            <Field label="AppID" hint="在 QQ 开放平台「开发管理」中复制，通常是一串数字">
              <Input
                value={cfg.qq.appId}
                placeholder="例如 102123456"
                onChange={(e) => {
                  setQqTest(null);
                  setQQ('appId', e.target.value);
                }}
              />
            </Field>
            <Field label="AppSecret" hint="注意不是 Token；填写后不会明文回显">
              <Input.Password
                value={cfg.qq.appSecret}
                placeholder="开放平台「开发管理」里的 AppSecret"
                autoComplete="new-password"
                onChange={(e) => {
                  setQqTest(null);
                  setQQ('appSecret', e.target.value);
                }}
              />
            </Field>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '2px 0 12px',
              }}
            >
              <div>
                <div style={{ fontWeight: 500, fontSize: 13 }}>沙盒环境</div>
                <div style={{ fontSize: 12, color: '#8A8FA8' }}>测试用，正式群聊请关闭</div>
              </div>
              <Switch checked={cfg.qq.sandbox} onChange={(v) => setQQ('sandbox', v)} />
            </div>
            <Button
              type="primary"
              icon={<SafetyCertificateOutlined />}
              loading={testingQQ}
              onClick={testQQ}
            >
              一键验证 QQ 凭据
            </Button>
            {qqTest && (
              <Alert
                style={{ marginTop: 10 }}
                showIcon
                type={qqTest.pending ? 'info' : qqTest.ok ? 'success' : 'error'}
                message={qqTest.ok ? 'QQ 凭据验证成功' : 'QQ 凭据验证失败'}
                description={qqTest.text}
              />
            )}
          </Card>

          <Card
            size="small"
            title={
              <Space size={6}>
                <SafetyCertificateOutlined />
                QQ 开放平台接入 4 步核对清单
              </Space>
            }
            extra={
              <Link href="https://q.qq.com/qqbot" target="_blank" rel="noreferrer">
                打开 QQ 开放平台 ↗
              </Link>
            }
          >
            <Space direction="vertical" size={8} style={{ width: '100%' }}>
              {QQ_CHECKLIST.map((item, i) => {
                const checked = qqChecks[i] ?? false;
                return (
                  <Checkbox
                    key={item}
                    checked={checked}
                    onChange={(e) =>
                      setQqChecks((arr) => arr.map((v, idx) => (idx === i ? e.target.checked : v)))
                    }
                  >
                    <span
                      style={{
                        fontSize: 13,
                        color: checked ? '#9AA0B5' : undefined,
                        textDecoration: checked ? 'line-through' : undefined,
                        lineHeight: 1.7,
                      }}
                    >
                      <Text strong style={{ marginRight: 4 }}>
                        {i + 1}.
                      </Text>
                      {item}
                    </span>
                  </Checkbox>
                );
              })}
            </Space>
          </Card>
        </div>
      )}

      {/* ================= 第 4 步：角色与互动 ================= */}
      {step === 3 && (
        <div>
          <Title level={5} style={{ marginTop: 0, marginBottom: 4 }}>
            设定角色灵魂与接话习惯
          </Title>
          <Text type="secondary">决定机器人是谁、怎么说话，以及什么时候该接话。</Text>

          <div style={{ marginTop: 14 }}>
            <Field label="人格模式">
              <Segmented
                block
                value={cfg.personaMode ?? 'structured'}
                onChange={(v) => setPersonaMode(v as PersonaMode)}
                options={[
                  { value: 'structured', label: '结构化人格（推荐新手，性格稳定）' },
                  { value: 'emergent', label: '自成长人格 Emergent（极简设定）' },
                ]}
              />
            </Field>
            <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: -6, marginBottom: 12 }}>
              {cfg.personaMode === 'emergent'
                ? '只写名字、身份与语气，剩下的性格由聊天记忆慢慢长出来。'
                : '从预设里挑一个起点，再微调名字与语气；性格稳定、可预期。'}
            </Text>
          </div>

          {cfg.personaMode === 'emergent' ? (
            <Card
              size="small"
              style={{ marginBottom: 12 }}
              title={
                <Space size={6}>
                  <SmileOutlined />
                  自成长人格设定
                </Space>
              }
            >
              <Field label="角色名字">
                <Input
                  value={cfg.emergentPersona?.name ?? ''}
                  placeholder="例如 小兔"
                  onChange={(e) => setEmergent({ name: e.target.value })}
                />
              </Field>
              <Field label="身份设定" hint="用几句话描述她是谁、在群里扮演什么角色">
                <Input.TextArea
                  rows={3}
                  value={cfg.emergentPersona?.identity ?? ''}
                  placeholder="例如：一只住在群里的电子幽灵少女，喜欢音乐和折纸飞机，把群主当老爸。"
                  onChange={(e) => setEmergent({ identity: e.target.value })}
                />
              </Field>
              <Field label="说话语气" hint="可选；不填则由聊天自然生长">
                <Input
                  value={cfg.emergentPersona?.tone ?? ''}
                  placeholder="例如：活泼俏皮、句末爱带波浪线~"
                  onChange={(e) => setEmergent({ tone: e.target.value })}
                />
              </Field>
            </Card>
          ) : (
            <Card
              size="small"
              style={{ marginBottom: 12 }}
              title={
                <Space size={6}>
                  <SmileOutlined />
                  选择人格预设并微调
                </Space>
              }
            >
              <Row gutter={[8, 8]}>
                {Object.entries(PERSONA_PRESETS).map(([key, preset]) => {
                  const active = cfg.persona?.name === preset.data.name;
                  return (
                    <Col xs={12} sm={6} key={key}>
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => applyPersonaPreset(preset.data)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            applyPersonaPreset(preset.data);
                          }
                        }}
                        style={{
                          cursor: 'pointer',
                          border: `1.5px solid ${active ? IRIS : '#E7E9F2'}`,
                          background: active ? 'rgba(110, 98, 184, 0.06)' : '#fff',
                          borderRadius: 10,
                          padding: '10px 12px',
                          transition: 'border-color .15s, background .15s',
                          height: '100%',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span style={{ fontSize: 20, lineHeight: 1 }}>{preset.emoji}</span>
                          {active && <CheckCircleFilled style={{ color: IRIS }} />}
                        </div>
                        <div style={{ fontWeight: 600, fontSize: 13, marginTop: 6 }}>{preset.label}</div>
                        <div style={{ fontSize: 12, color: '#8A8FA8', marginTop: 2, lineHeight: 1.5 }}>
                          {preset.desc}
                        </div>
                      </div>
                    </Col>
                  );
                })}
              </Row>

              <Divider style={{ margin: '12px 0' }} />

              <Field label="角色名字">
                <Input
                  value={cfg.persona.name}
                  placeholder="例如 小兔"
                  onChange={(e) => setPersona({ name: e.target.value })}
                />
              </Field>
              <Field label="一句话自我介绍">
                <Input
                  value={cfg.persona.oneLineIntro}
                  placeholder="例如：我是小兔，一只会聊天的魔法少女 ✨"
                  onChange={(e) => setPersona({ oneLineIntro: e.target.value })}
                />
              </Field>
              <Field label="说话语气风格">
                <Input.TextArea
                  rows={2}
                  value={cfg.persona.speech.tone}
                  placeholder="例如：温柔甜妹，偶尔有点小迷糊，但关键时刻很靠谱"
                  onChange={(e) => setPersonaSpeech({ tone: e.target.value })}
                />
              </Field>
              <Text type="secondary" style={{ fontSize: 12 }}>
                更多细节（口癖、示例对话、背景故事等）保存后可在「人格」Tab 深度微调，或用 AI 解析整段人设。
              </Text>
            </Card>
          )}

          <Card size="small" title="群聊接话联动设置">
            <Field label="接话模式">
              <Segmented
                block
                value={cfg.reply?.mode ?? 'diving'}
                onChange={(v) => setReplyMode(v as 'diving' | 'active')}
                options={[
                  { value: 'diving', label: '潜水模式（推荐）' },
                  { value: 'active', label: '活跃模式' },
                ]}
              />
            </Field>
            <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: -6, marginBottom: 10 }}>
              {cfg.reply?.mode === 'active'
                ? '活跃模式：几乎有话就接，适合专属测试群。'
                : `潜水模式：默认 ${Math.round((cfg.reply?.probability ?? 0.08) * 100)}% 概率自然插话，被 @ 或喊名字必回。`}
            </Text>
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                background: '#FAFAFD',
                border: '1px solid #EEF0F7',
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 6 }}>必回关键词</div>
              {roleName ? (
                hasRoleKeyword ? (
                  <Tag color="success" style={{ marginInlineEnd: 0 }}>
                    ✓ 已将“{roleName}”设为必回关键词
                  </Tag>
                ) : (
                  <Space wrap>
                    <Button type="primary" ghost icon={<PlusOutlined />} onClick={addRoleKeyword}>
                      将角色名“{roleName}”加入必回关键词
                    </Button>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      群友不 @ 直接喊名字时也能必回
                    </Text>
                  </Space>
                )
              ) : (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  先填写角色名字，之后可一键加入必回关键词。
                </Text>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* ================= 第 5 步：增强与上线 ================= */}
      {step === 4 && (
        <div>
          <Title level={5} style={{ marginTop: 0, marginBottom: 4 }}>
            推荐增强与上线
          </Title>
          <Text type="secondary">下面都是可选项，不配也能正常聊天，之后随时可以在配置页补上。</Text>

          <Card
            size="small"
            style={{ marginTop: 14, marginBottom: 12 }}
            title={
              <Space size={6}>
                <HistoryOutlined />
                长期记忆（Mem0 + Embedding）
              </Space>
            }
            extra={
              <Switch
                checked={cfg.mem0?.enabled ?? false}
                onChange={(v) => setMem0('enabled', v)}
                checkedChildren="开"
                unCheckedChildren="关"
              />
            }
          >
            <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 10 }}>
              开启后机器人能记住群友的偏好与发生过的事；不开启也能正常聊天，随时可回来配。
            </Text>
            <Row gutter={12}>
              <Col xs={24} sm={10}>
                <Field label="向量 Provider">
                  <Select
                    style={{ width: '100%' }}
                    value={activeEmbedder.providerId || undefined}
                    placeholder={cfg.providers.length ? '选择已配置的服务商' : '请先到第 2 步添加服务商'}
                    options={cfg.providers.map((p) => ({
                      value: p.id,
                      label: `${p.name || p.id}${p.apiKey.trim() ? '' : '（缺 API Key）'}`,
                    }))}
                    onChange={(v) => selectEmbedProvider(String(v))}
                    notFoundContent="暂无服务商，请先到第 2 步添加"
                  />
                </Field>
              </Col>
              <Col xs={24} sm={14}>
                <Field label="向量模型 ID">
                  <AutoComplete
                    style={{ width: '100%' }}
                    value={activeEmbedder.modelId}
                    options={embeddingModelOptions}
                    placeholder="例如 embedding-3 / BAAI/bge-m3"
                    filterOption={(input, option) =>
                      String(option?.value ?? '').toLowerCase().includes(input.toLowerCase())
                    }
                    onChange={(v) => {
                      setEmbedderTest(null);
                      setActiveEmbedder({ modelId: String(v ?? '') });
                    }}
                  />
                </Field>
              </Col>
            </Row>
            <Space wrap>
              <Button icon={<ThunderboltOutlined />} loading={testingEmbedder} onClick={testEmbedder}>
                测试向量并自动填维度
              </Button>
              <Tag style={{ marginInlineEnd: 0 }}>当前维度：{activeEmbedder.dimension}</Tag>
              {embedProvider && !embedProvider.apiKey.trim() && (
                <Text type="warning" style={{ fontSize: 12 }}>
                  「{embedProvider.name || embedProvider.id}」还没填 API Key，请先回第 2 步补上
                </Text>
              )}
            </Space>
            {embedderTest && (
              <Alert
                style={{ marginTop: 10 }}
                showIcon
                type={embedderTest.pending ? 'info' : embedderTest.ok ? 'success' : 'error'}
                message={embedderTest.text}
              />
            )}
          </Card>

          <Card
            size="small"
            style={{ marginBottom: 12 }}
            title={
              <Space size={6}>
                <PictureOutlined />
                看图与表情包互动
              </Space>
            }
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '2px 0 10px',
              }}
            >
              <div>
                <div style={{ fontWeight: 500, fontSize: 13 }}>识图能力</div>
                <div style={{ fontSize: 12, color: '#8A8FA8', lineHeight: 1.6 }}>
                  开启后机器人能看懂群友发的图片与表情包（默认跟随主模型，可在「识图」Tab 单独指定视觉模型）
                </div>
              </div>
              <Switch checked={!!cfg.vision?.enabled} onChange={(v) => setVision('enabled', v)} />
            </div>
            <Divider style={{ margin: '2px 0 10px' }} />
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <div>
                <div style={{ fontWeight: 500, fontSize: 13 }}>表情包发送与自动收集</div>
                <div style={{ fontSize: 12, color: '#8A8FA8', lineHeight: 1.6 }}>
                  允许机器人在回复里斗图，并自动收集群友发的表情包到素材库
                </div>
              </div>
              <Switch
                checked={!!cfg.media?.enabled && !!cfg.media?.stickers}
                onChange={setStickerEnabled}
              />
            </div>
          </Card>

          <Card
            size="small"
            title={
              <Space size={6}>
                <SafetyCertificateOutlined />
                上线前最终体检
              </Space>
            }
            extra={
              <Tag
                color={health.coreReady ? 'success' : 'warning'}
                style={{ marginInlineEnd: 0 }}
              >
                就绪度 {health.scorePercent}%
              </Tag>
            }
          >
            <Space direction="vertical" size={8} style={{ width: '100%' }}>
              {health.coreSteps.map((s) => (
                <div key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {s.ok ? (
                    <CheckCircleFilled style={{ color: '#52c41a' }} />
                  ) : (
                    <CloseCircleFilled style={{ color: '#ff4d4f' }} />
                  )}
                  <span style={{ fontWeight: 500, fontSize: 13, whiteSpace: 'nowrap' }}>{s.title}</span>
                  <Text type="secondary" style={{ flex: 1, minWidth: 0, fontSize: 12 }} ellipsis>
                    {s.summary}
                  </Text>
                  {!s.ok && (
                    <Button
                      size="small"
                      type="link"
                      style={{ paddingInline: 0 }}
                      onClick={() => setStep(s.wizardStep)}
                    >
                      {s.actionLabel}
                    </Button>
                  )}
                </div>
              ))}
            </Space>

            {health.issues.length > 0 && (
              <>
                <Divider style={{ margin: '10px 0' }} />
                <Space direction="vertical" size={8} style={{ width: '100%' }}>
                  {health.issues.map((issue) => {
                    const jump = issueJumpStep(issue.tab);
                    const tabLabel = ISSUE_TAB_LABEL[issue.tab];
                    return (
                      <Alert
                        key={issue.id}
                        showIcon
                        type={issue.level === 'error' ? 'error' : issue.level === 'warning' ? 'warning' : 'info'}
                        message={issue.title}
                        description={issue.description}
                        action={
                          jump !== undefined ? (
                            <Button
                              size="small"
                              type="link"
                              style={{ paddingInline: 0 }}
                              onClick={() => setStep(jump)}
                            >
                              {issue.actionLabel}
                            </Button>
                          ) : tabLabel ? (
                            <Text type="secondary" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                              保存后到「{tabLabel}」完善
                            </Text>
                          ) : undefined
                        }
                      />
                    );
                  })}
                </Space>
              </>
            )}
          </Card>
        </div>
      )}
    </Drawer>
  );
}
