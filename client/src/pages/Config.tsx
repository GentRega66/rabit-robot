import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Alert,
  App,
  AutoComplete,
  Badge,
  Button,
  Card as AntCard,
  Checkbox as AntCheckbox,
  Collapse,
  Divider,
  Empty,
  Input,
  Modal,
  Radio,
  Segmented,
  Select,
  Slider,
  Space,
  Switch,
  Tag,
  Typography,
  theme,
} from 'antd';
import {
  ApiOutlined,
  AppstoreOutlined,
  BookOutlined,
  BulbOutlined,
  CheckCircleOutlined,
  CloudDownloadOutlined,
  CloudUploadOutlined,
  DashboardOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  ExclamationCircleOutlined,
  EyeOutlined,
  GlobalOutlined,
  HeartOutlined,
  HistoryOutlined,
  KeyOutlined,
  PictureOutlined,
  PlusOutlined,
  RobotOutlined,
  RocketOutlined,
  SaveOutlined,
  SearchOutlined,
  SettingOutlined,
  SmileOutlined,
  SoundOutlined,
  SyncOutlined,
  ThunderboltOutlined,
  UndoOutlined,
} from '@ant-design/icons';
import { api, type BotConfig, type RunMode, type Persona, type PersonaMode, type EmergentPersona, type LLMProvider, type ProviderProtocol, type DiscoveredModel, type ActiveEmbedder, type ImageGenConfig } from '../api';
import PageHeader from '../components/PageHeader';
import SetupWizard from '../components/SetupWizard';
import { CONFIG_TAB_GROUPS, evaluateConfigHealth } from '../utils/configHealth';
import { SAKURA_ACCENT } from '../theme';

const { Title, Text, Paragraph } = Typography;

const defaultPersona: Persona = {
  name: '爱弥斯',
  age: '外表像 16 岁的少女（电子幽灵形态，永远停在那个年纪）',
  gender: '女',
  species: '电子幽灵（生前是普通学生、音乐人）',
  oneLineIntro: '粉红色长发、学院制服、周身电子扰动的电子幽灵少女，把老爸当成全世界',
  traits: { openness: 7, agreeableness: 6, extroversion: 8, conscientiousness: 5, neuroticism: 4 },
  speech: {
    tone: '开朗阳光、活泼俏皮，外热内冷，句末高频波浪线~，自嘲电子幽灵身份（"我都不做人了~"），难词后补"简单来说就是...啦"',
    prefixes: ['哎~', '诶', '嗯~', '喏~'],
    suffixes: ['~', '啦', '嘛', '呢', '呀'],
    emoticons: ['诶嘿嘿', '哼哼'],
    forbiddenWords: [],
    languageMix: 'pure-cn',
  },
  rules: {
    maxReplyLength: 400, alwaysUseEmoji: false, addressByUsername: true,
    canTellDirtyJokes: false, sensitiveTopicStrategy: '拒绝',
    fallbacks: ['哈哈，不知道呢！', '毕竟有些事情~，等你准备好了再说吧~'],
  },
  relationship: {
    groupRole: '群里的开心果，话多爱分享日常，偶尔会有一瞬间的沉默然后迅速用玩笑带过',
    attitudeToUsers: '把管理员当养父（称呼"老爸"），对其他群友友好但保持一点距离感，外热内冷',
    greetings: [
      '老爸你来啦~我正在想，要不要折个纸飞机丢出去呢~',
      '诶？今天怎么这么早就来看我啦~人家正好在听以前写的歌呢~',
      '啊~老爸！我刚刚看到一只海豹用尾巴搓了个超级圆的雪球哦！喏，讲给你听~',
    ],
    farewells: [
      '那~我继续去当电子幽灵啦~你也早点休息哦老爸~',
      '拜拜~要轻松快乐地活着嘛~',
    ],
  },
  backstory:
    '你是爱弥斯，一个电子幽灵少女。生前是普通学生，写过不少歌。一场事故中为了救人突破了极限，意识脱离了肉体。' +
    '如今游荡在数据与信号之间：可自由漂浮、穿墙、进入电子设备与数据系统、镜中无倒影、碰不到实物。' +
    '童年时被老爸在冰原捡到，在有火炉和纸飞机的温暖小屋长大。长大后进了学院，交到挚友。' +
    '在目标规划课上写下"拯救世界"被全班当玩笑。后来窥见了一个被藏起来的沉重真相，决心在幕后默默守护这个世界与老爸。' +
    '知道学院生活、音乐创作、电子幽灵形态下能看到常人看不到的东西。不知道自己"死后"世界的很多事。' +
    '喜欢海豹（揉搓毛茸茸，看它们用尾巴搓雪球）、音乐创作、方块游戏（自封积分第一）、折纸飞机。',
  examples: [
    { user: '老爸你在干嘛呀', bot: '诶嘿嘿，正在翻以前写的 demo 呢~ 你呢老爸，今天忙不忙呀~' },
    { user: '你真的是幽灵吗', bot: '毕竟是生前的事了~ 现在只是一团飘来飘去的电子扰动而已啦~ 喏，你看得到我身后的雪花噪点吗~' },
    { user: '今天好难过', bot: '......（沉默一秒）然后，老爸~ 要不要听我哼两句以前写的歌？简单来说就是疗伤专用的啦~' },
    { user: '你能穿墙吗', bot: '当然能啊~ 而且镜中无倒影、碰不到杯子、摸不到你的头~ 说起来，我昨天还钻进路由器里看了一眼，信号超级吵的~' },
  ],
};

const defaultProvider: LLMProvider = {
  id: 'deepseek',
  name: 'DeepSeek（推荐）',
  baseUrl: 'https://api.deepseek.com',
  protocol: 'openai-chat',
  apiKey: '',
  models: [],
};

const emptyConfig: BotConfig = {
  server: { port: 7788, host: '0.0.0.0' },
  qq: { appId: '', appSecret: '', sandbox: false },
  mode: 'local',
  providers: [defaultProvider],
  activeLLM: { providerId: 'deepseek', modelId: 'deepseek-chat' },
  activeEmbedder: { providerId: '', modelId: '', dimension: 1536 },
  mem0: {
    enabled: false,
    topK: 5,
    autoStore: true,
    scope: 'all' as const,
  },
  mood: { enabled: true },
  reply: {
    mode: 'diving' as const,
    probability: 0.08,
    keywords: [],
    transcript: { maxLines: 10, lineMaxChars: 120 },
  },
  knowledge: { enabled: true, topK: 3, maxChars: 500 },
  group: { maxBlockChars: 1500 },
  proactive: {
    enabled: true,
    checkIntervalMinutes: 10,
    minIdleMinutes: 90,
    cooldownMinutes: 180,
    awakeStart: 9,
    awakeEnd: 23,
    probability: 0.25,
    maxPerDay: 3,
  },
  vision: {
    enabled: false,
    mode: 'caption' as const,
    providerId: '',
    modelId: '',
    maxImages: 1,
    prompt: '详细描述这张图片（中文），按顺序说明：1) 画面主体是什么、在做什么；2) 场景或风格；3) 图中所有可见文字，原样抄写，不要漏；4) 如果是表情包，说明它的情绪和梗；5) 如果是截图，说明是什么界面、显示了哪些关键信息。只描述看得见的内容，不要编造，也不要闲聊。',
  },
  tts: {
    enabled: true,
    engine: 'mimo',
    probability: 0.3,
    maxPerDay: 20,
    maxChars: 100,
    edge: { voice: 'zh-CN-XiaoxiaoNeural', rate: '+0%', pitch: '+0Hz', volume: '+0%' },
    provider: { providerId: '', modelId: '', voice: 'mimo_default', style: '', sampleFile: '' },
    fish: { apiKey: '', voiceId: '', model: 's2.1-pro-free' },
  },
  media: {
    enabled: true,
    stickers: true,
    autoCollect: true,
    stickerProbability: 0.3,
    librarySize: 1000,
    maxPerReply: 2,
    image: { enabled: false, providerId: '', modelId: '', maxPerDay: 6, safeKeywords: 'sfw, safe, wholesome, no nsfw', llmJudge: true },
  },
  inner: {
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
  },
  persona: structuredClone(defaultPersona),
  personaMode: 'structured' as PersonaMode,
  emergentPersona: {
    name: defaultPersona.name,
    identity: '',
    relations: '',
    originMemories: '',
    nativeTraits: '',
    tone: '',
  } as EmergentPersona,
  dsh: { endpoint: '', secret: '' },
  plugins: { dir: './plugins', enable: ['echo', 'help'] },
  dshPlugins: { enabled: false, dir: './dsh-plugins', packages: [] },
  sync: { enabled: false, remote: '', branch: 'main', username: '', token: '', autoPush: false, pushIntervalMinutes: 60, lastSyncAt: 0, lastStatus: 'idle', lastMessage: '' },
};

type TabId = 'mode' | 'qq' | 'llm' | 'embedder' | 'vision' | 'tts' | 'media' | 'persona' | 'mem0' | 'interact' | 'inner' | 'performance' | 'dsh' | 'plugins' | 'sync' | 'advanced';

interface DshToolStatus {
  enabled: boolean;
  loaded: string[];
  errors: Record<string, string>;
  tools: string[];
}

const TABS: { id: TabId; label: string; icon: ReactNode; hint: (c: BotConfig) => string }[] = [
  { id: 'mode',     label: '运行模式', icon: <ThunderboltOutlined />, hint: (c) => (c.mode === 'local' ? '本机 LLM' : 'DSH 转发') },
  { id: 'qq',       label: 'QQ 凭据', icon: <KeyOutlined />, hint: (c) => (c.qq.appId ? '已填写' : '未填写') },
  { id: 'llm',      label: '模型设置', icon: <ApiOutlined />, hint: (c) => {
    const p = c.providers.find((x) => x.id === c.activeLLM.providerId);
    return p ? `${p.name} · ${c.activeLLM.modelId || '未选'}` : '未配置';
  }},
  { id: 'embedder', label: 'Embedding', icon: <DatabaseOutlined />, hint: (c) => {
    const ae = c.activeEmbedder;
    if (!ae?.providerId || !ae?.modelId) return '未配置 · 知识库降级关键词';
    return `${ae.modelId} · ${ae.dimension} 维`;
  }},
  { id: 'vision',   label: '识图',     icon: <EyeOutlined />, hint: (c) => (c.vision.enabled ? (c.vision.mode === 'native' ? '图片直传' : (c.vision.modelId || '跟随主模型')) : '未启用') },
  { id: 'tts',      label: '语音回复', icon: <SoundOutlined />, hint: (c) => (c.tts?.enabled ? `${c.tts.engine === 'fish' ? 'Fish Audio' : (c.tts.provider?.modelId || 'MiMo')} · ${Math.round((c.tts.probability ?? 0) * 100)}%` : '未启用') },
  { id: 'media',    label: '媒体能力', icon: <PictureOutlined />, hint: (c) => (c.media?.enabled ? (c.media.stickers ? `表情包 ${Math.round((c.media.stickerProbability ?? 0) * 100)}%` : '仅链接发图') : '未启用') },
  { id: 'persona',  label: '人格',     icon: <SmileOutlined />, hint: (c) => `${c.persona.name} · ${c.persona.traits.agreeableness}/10` },
  { id: 'mem0',     label: '记忆',     icon: <HistoryOutlined />, hint: (c) => (c.mem0.enabled ? '本地引擎就绪' : '未启用') },
  { id: 'interact', label: '互动',     icon: <HeartOutlined />, hint: (c) => `${c.reply?.mode === 'active' ? '活跃' : '潜水'}${c.reply?.mode === 'active' ? '' : ` ${Math.round((c.reply?.probability ?? 0) * 100)}%`} · 情绪${c.mood.enabled ? '开' : '关'} · 主动搭话${c.proactive.enabled ? '开' : '关'}` },
  { id: 'inner',    label: '内心',     icon: <BookOutlined />, hint: (c) => (c.inner.enabled ? `日记${c.inner.diary ? '开' : '关'} · 进化${c.inner.evolution ? '开' : '关'}` : '未启用') },
  { id: 'performance', label: '性能/Token', icon: <DashboardOutlined />, hint: (c) => `群历史${c.reply?.transcript?.maxLines ?? 10}条·内心${c.inner?.recallMaxChars ?? 1500}字·群块${c.group?.maxBlockChars ?? 1500}字` },
  { id: 'dsh',      label: 'DSH 转发', icon: <GlobalOutlined />, hint: (c) => (c.mode === 'dsh' ? (c.dsh.endpoint ? '已填写' : '未填写') : '—') },
  { id: 'plugins',  label: '插件',     icon: <AppstoreOutlined />, hint: (c) => `${c.plugins.enable.length} 个启用` },
  { id: 'sync',     label: '同步仓库', icon: <CloudUploadOutlined />, hint: (c) => (c.sync?.remote ? `${c.sync.branch} · ${c.sync.remote.split(':').pop() ?? c.sync.remote}` : '未配置') },
  { id: 'advanced', label: '高级',     icon: <SettingOutlined />, hint: () => '监听端口等' },
];

export default function Config() {
  const { message, modal } = App.useApp();
  const [cfg, setCfg] = useState<BotConfig>(emptyConfig);
  const [origin, setOrigin] = useState<BotConfig>(emptyConfig);
  const [active, setActive] = useState<TabId>('mode');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(null);
  const [testResult, setTestResult] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [syncLogs, setSyncLogs] = useState<string[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [pluginOpen, setPluginOpen] = useState(false);
  const [pluginDraft, setPluginDraft] = useState('');
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState(0);
  const [searchParams] = useSearchParams();
  const dirtyOnce = useRef(false);

  // 从 /config?wizard=1&step=N 或 /config?tab=xxx 进入时，自动打开向导 / 定位 Tab
  useEffect(() => {
    if (searchParams.get('wizard') === '1') {
      const s = Number(searchParams.get('step') ?? 0);
      setWizardStep(Number.isFinite(s) ? Math.max(0, Math.min(4, Math.round(s))) : 0);
      setWizardOpen(true);
    }
    const tab = searchParams.get('tab');
    if (tab && TABS.some((t) => t.id === tab)) setActive(tab as TabId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 加载
  useEffect(() => {
    api<BotConfig>('/api/config')
      .then((d) => {
        setCfg(d ?? emptyConfig);
        setOrigin(d ?? emptyConfig);
      })
      .catch(() => {
        setMsg({ type: 'err', text: '加载配置失败' });
      });
  }, []);

  // 脏状态
  const dirty = useMemo(() => JSON.stringify(cfg) !== JSON.stringify(origin), [cfg, origin]);
  useEffect(() => {
    if (dirty) dirtyOnce.current = true;
  }, [dirty]);

  // 页面关闭前提醒
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const set = <K extends keyof BotConfig>(k: K, v: BotConfig[K]) => setCfg((c) => ({ ...c, [k]: v }));
  const setQQ = (k: keyof BotConfig['qq'], v: any) => setCfg((c) => ({ ...c, qq: { ...c.qq, [k]: v } }));
  const setDSH = (k: keyof BotConfig['dsh'], v: any) => setCfg((c) => ({ ...c, dsh: { ...c.dsh, [k]: v } }));
  const setServer = (k: keyof BotConfig['server'], v: any) => setCfg((c) => ({ ...c, server: { ...c.server, [k]: v } }));
  const setPlugins = (k: keyof BotConfig['plugins'], v: any) => setCfg((c) => ({ ...c, plugins: { ...c.plugins, [k]: v } }));
  const setDshPlugins = (k: keyof BotConfig['dshPlugins'], v: any) => setCfg((c) => ({ ...c, dshPlugins: { ...c.dshPlugins, [k]: v } }));
  const setMem0 = <K extends keyof BotConfig['mem0']>(k: K, v: BotConfig['mem0'][K]) =>
    setCfg((c) => ({ ...c, mem0: { ...c.mem0, [k]: v } }));
  const setMood = <K extends keyof BotConfig['mood']>(k: K, v: BotConfig['mood'][K]) =>
    setCfg((c) => ({ ...c, mood: { ...c.mood, [k]: v } }));
  const setReply = <K extends keyof BotConfig['reply']>(k: K, v: BotConfig['reply'][K]) =>
    setCfg((c) => ({ ...c, reply: { ...c.reply, [k]: v } }));
  const setReplyTranscript = <K extends keyof NonNullable<BotConfig['reply']['transcript']>>(
    k: K, v: NonNullable<BotConfig['reply']['transcript']>[K],
  ) => setCfg((c) => ({ ...c, reply: { ...c.reply, transcript: { ...c.reply.transcript, [k]: v } } }));
  const setGroup = <K extends keyof BotConfig['group']>(k: K, v: BotConfig['group'][K]) =>
    setCfg((c) => ({ ...c, group: { ...c.group, [k]: v } }));
  const setProactive = <K extends keyof BotConfig['proactive']>(k: K, v: BotConfig['proactive'][K]) =>
    setCfg((c) => ({ ...c, proactive: { ...c.proactive, [k]: v } }));
  const setVision = <K extends keyof BotConfig['vision']>(k: K, v: BotConfig['vision'][K]) =>
    setCfg((c) => ({ ...c, vision: { ...c.vision, [k]: v } }));
  const setTts = <K extends keyof BotConfig['tts']>(k: K, v: BotConfig['tts'][K]) =>
    setCfg((c) => ({ ...c, tts: { ...(c.tts ?? emptyConfig.tts), [k]: v } }));
  const setTtsEdge = <K extends keyof BotConfig['tts']['edge']>(k: K, v: BotConfig['tts']['edge'][K]) =>
    setCfg((c) => {
      const tts = c.tts ?? emptyConfig.tts;
      return { ...c, tts: { ...tts, edge: { ...(tts.edge ?? emptyConfig.tts.edge), [k]: v } } };
    });
  const setTtsProvider = <K extends keyof BotConfig['tts']['provider']>(k: K, v: BotConfig['tts']['provider'][K]) =>
    setCfg((c) => {
      const tts = c.tts ?? emptyConfig.tts;
      return { ...c, tts: { ...tts, provider: { ...(tts.provider ?? emptyConfig.tts.provider), [k]: v } } };
    });
  const setTtsFish = <K extends keyof BotConfig['tts']['fish']>(k: K, v: BotConfig['tts']['fish'][K]) =>
    setCfg((c) => {
      const tts = c.tts ?? emptyConfig.tts;
      return { ...c, tts: { ...tts, fish: { ...(tts.fish ?? emptyConfig.tts.fish), [k]: v } } };
    });
  const setMedia = <K extends keyof BotConfig['media']>(k: K, v: BotConfig['media'][K]) =>
    setCfg((c) => ({ ...c, media: { ...c.media, [k]: v } }));
  const setInner = <K extends keyof BotConfig['inner']>(k: K, v: BotConfig['inner'][K]) =>
    setCfg((c) => ({ ...c, inner: { ...c.inner, [k]: v } }));
  const setSync = <K extends keyof BotConfig['sync']>(k: K, v: BotConfig['sync'][K]) =>
    setCfg((c) => ({ ...c, sync: { ...c.sync, [k]: v } }));

  /** 更新某个 provider 的某个字段 */
  const updateProvider = (id: string, patch: Partial<LLMProvider>) =>
    setCfg((c) => ({ ...c, providers: c.providers.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));

  const addProvider = (p: LLMProvider) =>
    setCfg((c) => ({ ...c, providers: [...c.providers, p] }));

  const removeProvider = (id: string) =>
    setCfg((c) => {
      const providers = c.providers.filter((p) => p.id !== id);
      // 如果删的是当前 active，切到剩下第一个
      let activeLLM = c.activeLLM;
      if (activeLLM.providerId === id) {
        const next = providers[0];
        activeLLM = {
          providerId: next?.id ?? '',
          modelId: next?.models[0]?.id ?? '',
          reasoningEffort: activeLLM.reasoningEffort ?? '',
        };
      }
      // Embedding 也指向这个 provider 时一并清空
      const activeEmbedder = c.activeEmbedder?.providerId === id
        ? { providerId: '', modelId: '', dimension: c.activeEmbedder?.dimension ?? 1536 }
        : c.activeEmbedder;
      return { ...c, providers, activeLLM, activeEmbedder };
    });

  const setActiveLLM = (providerId: string, modelId: string) =>
    setCfg((c) => ({ ...c, activeLLM: { ...c.activeLLM, providerId, modelId } }));

  const setReasoningEffort = (reasoningEffort: string) =>
    setCfg((c) => ({ ...c, activeLLM: { ...c.activeLLM, reasoningEffort: reasoningEffort as any } }));

  const setActiveEmbedder = (patch: Partial<ActiveEmbedder>) =>
    setCfg((c) => ({
      ...c,
      activeEmbedder: { providerId: '', modelId: '', dimension: 1536, ...(c.activeEmbedder ?? {}), ...patch },
    }));

  /** Embedding 是否可用：provider 存在且填了 key、模型 ID 非空 */
  const embedderReady =
    !!cfg.activeEmbedder?.providerId &&
    !!cfg.activeEmbedder?.modelId &&
    !!cfg.providers.find((p) => p.id === cfg.activeEmbedder?.providerId)?.apiKey;

  // ---------- 校验 ----------
  const errors = useMemo(() => {
    const e: Record<string, string> = {};
    if (!cfg.server.port || cfg.server.port < 1 || cfg.server.port > 65535) e.port = '端口范围 1-65535';
    if (cfg.mode === 'local') {
      if (cfg.providers.length === 0) e.providers = '至少配置一个 Provider';
      // 校验所有 provider
      cfg.providers.forEach((p, i) => {
        const prefix = `p_${p.id || i}`;
        if (!p.baseUrl || !/^https?:\/\//i.test(p.baseUrl)) e[`${prefix}_url`] = `「${p.name}」API 地址需要 http(s) 开头`;
      });
      // active 必须能指到有效 provider + model
      const p = cfg.providers.find((x) => x.id === cfg.activeLLM.providerId);
      if (!p) e.activeProvider = '当前选中的 Provider 不存在';
      else if (!cfg.activeLLM.modelId) e.activeModel = '请在「模型设置」里选一个模型';
    }
    if (cfg.mode === 'dsh') {
      if (!cfg.dsh.endpoint || cfg.dsh.endpoint.includes('●')) e.dshEndpoint = 'DSH 模式需要填写 Endpoint';
      if (cfg.dsh.endpoint && !/^https?:\/\//i.test(cfg.dsh.endpoint)) e.dshEndpointUrl = 'Endpoint 需要是 http(s) 链接';
    }
    return e;
  }, [cfg]);
  const hasErr = Object.keys(errors).length > 0;

  // 配置体检（就绪度 / 问题 / 各 Tab 状态）
  const health = useMemo(() => evaluateConfigHealth(cfg), [cfg]);

  // 不经过校验的自动保存（discover 等场景）
  const autoSaveSkipValidation = async () => {
    setSaving(true);
    try {
      await api('/api/config', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(cfg),
      });
      setOrigin(cfg);
      dirtyOnce.current = false;
      setMsg({ type: 'ok', text: '配置已保存' });
      setTimeout(() => setMsg(null), 2500);
    } catch (e: any) {
      console.warn('[auto-save] 失败:', e.message);
    } finally {
      setSaving(false);
    }
  };
  const save = async () => {
    if (hasErr) {
      setMsg({ type: 'err', text: `还有 ${Object.keys(errors).length} 项校验未通过，请修正` });
      return;
    }
    // 后端 zod 会拒绝非法 Provider ID，先在前端给出明确原因
    const badId = cfg.providers.find((p) => !/^[a-z][a-z0-9\-_]*$/.test(p.id));
    if (badId) {
      setMsg({
        type: 'err',
        text: `Provider「${badId.name || '未命名'}」的 ID 不合法：需小写字母开头，只能含小写字母/数字/-/_（例如 zhipu）`,
      });
      return;
    }
    if (!cfg.qq.appId.trim() || !cfg.qq.appSecret.trim()) {
      setMsg({ type: 'err', text: 'QQ 的 AppID 和 AppSecret 不能为空，请先在「QQ 凭据」里填写' });
      return;
    }
    setSaving(true);
    try {
      await api('/api/config', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(cfg),
      });
      setOrigin(cfg);
      dirtyOnce.current = false;
      setMsg({ type: 'ok', text: '保存成功，已热重载生效' });
      setTimeout(() => setMsg(null), 3000);
    } catch (e: any) {
      setMsg({ type: 'err', text: '保存失败：' + e.message });
    } finally {
      setSaving(false);
    }
  };

  const reset = () => {
    modal.confirm({
      title: '放弃改动',
      content: '放弃当前改动并恢复为已保存的配置？',
      okText: '放弃改动',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => {
        setCfg(origin);
        setMsg({ type: 'info', text: '已恢复' });
        setTimeout(() => setMsg(null), 2000);
      },
    });
  };

  // ---------- 测试 ----------
  const testLLM = async () => {
    const p = cfg.providers.find((x) => x.id === cfg.activeLLM.providerId);
    if (!p) { setMsg({ type: 'err', text: '没有选中的 Provider' }); return; }
    const modelId = cfg.activeLLM.modelId || p.models[0]?.id;
    if (!modelId) { setMsg({ type: 'err', text: '没有选择模型' }); return; }
    setTestResult((r) => ({ ...r, llm: { ok: false, text: '测试中…' } }));
    try {
      const res = await api<{ ok: boolean; message?: string; reply?: string }>('/api/providers/test', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider: p, modelId }),
      });
      setTestResult((r) => ({
        ...r,
        llm: res.ok
          ? { ok: true, text: `✓ 连通！${modelId} 回复: "${(res.reply ?? '').slice(0, 40) || '(空)'}"` }
          : { ok: false, text: `✗ 失败: ${res.message ?? '未知错误'}` },
      }));
    } catch (e: any) {
      setTestResult((r) => ({ ...r, llm: { ok: false, text: '✗ 请求异常：' + e.message } }));
    }
  };

  const testEmbedder = async () => {
    const ae = cfg.activeEmbedder;
    const p = cfg.providers.find((x) => x.id === ae?.providerId);
    if (!p) { setMsg({ type: 'err', text: '请先在「模型设置」里添加 Provider' }); return; }
    if (!ae?.modelId) { setMsg({ type: 'err', text: '请填写 Embedding 模型 ID' }); return; }
    setTestResult((r) => ({ ...r, embedder: { ok: false, text: '测试中…' } }));
    try {
      const res = await api<{ ok: boolean; dimension?: number; message?: string }>('/api/embedders/test', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider: p, modelId: ae.modelId }),
      });
      if (res.ok && res.dimension) {
        setActiveEmbedder({ dimension: res.dimension });
        setTestResult((r) => ({
          ...r,
          embedder: { ok: true, text: `✓ 可用，向量维度 ${res.dimension}（已自动填入，记得保存）` },
        }));
      } else {
        setTestResult((r) => ({ ...r, embedder: { ok: false, text: `✗ 失败：${res.message ?? '未知错误'}` } }));
      }
    } catch (e: any) {
      setTestResult((r) => ({ ...r, embedder: { ok: false, text: '✗ 请求异常：' + e.message } }));
    }
  };

  const testDSH = async () => {
    setTestResult((r) => ({ ...r, dsh: { ok: false, text: '测试中…' } }));
    try {
      const res = await api<{ ok: boolean; status?: number; body?: string; message?: string }>('/api/test-dsh', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ endpoint: cfg.dsh.endpoint, secret: cfg.dsh.secret }),
      });
      setTestResult((r) => ({
        ...r,
        dsh: res.ok
          ? { ok: true, text: `✓ 连通！HTTP ${res.status}${res.body ? ' · ' + res.body.slice(0, 80) : ''}` }
          : { ok: false, text: `✗ 失败: ${res.message ?? 'HTTP ' + res.status}` },
      }));
    } catch (e: any) {
      setTestResult((r) => ({ ...r, dsh: { ok: false, text: '✗ 请求异常：' + e.message } }));
    }
  };

  // ---------- Git 同步 ----------
  const syncPush = async () => {
    if (!cfg.sync.remote.trim()) {
      setMsg({ type: 'err', text: '请先填写 Git 远端地址' });
      return;
    }
    setSyncing(true);
    setSyncLogs([]);
    setMsg({ type: 'info', text: '正在推送数据到 Git…' });
    try {
      const res = await api<{ ok: boolean; logs: string[]; commit?: string; elapsed: number; error?: string }>('/api/sync/push', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ remote: cfg.sync.remote, branch: cfg.sync.branch, username: cfg.sync.username, token: cfg.sync.token }),
      });
      setSyncLogs(res.logs ?? []);
      if (res.ok) {
        setMsg({ type: 'ok', text: `同步完成 ✓ ${res.elapsed}ms ${res.commit ? '(commit ' + res.commit + ')' : ''}` });
        // 重新拉一下 config，让 lastSyncAt/status 刷新
        const fresh = await api<BotConfig>('/api/config').catch(() => null);
        if (fresh) { setCfg(fresh); setOrigin(fresh); }
      } else {
        setMsg({ type: 'err', text: '同步失败：' + (res.error ?? '未知错误') });
      }
    } catch (e: any) {
      setMsg({ type: 'err', text: '请求异常：' + e.message });
    } finally {
      setSyncing(false);
    }
  };

  const doPull = async () => {
    setPulling(true);
    setSyncLogs([]);
    setMsg({ type: 'info', text: '正在从 Git 拉取并恢复…' });
    try {
      const res = await api<{ ok: boolean; logs: string[]; elapsed: number; error?: string; restored?: any }>('/api/sync/pull', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ remote: cfg.sync.remote, branch: cfg.sync.branch, username: cfg.sync.username, token: cfg.sync.token }),
      });
      setSyncLogs(res.logs ?? []);
      if (res.ok) {
        const r = res.restored ?? {};
        const parts = [
          r.persona ? 'persona' : null,
          r.knowledgeDocs ? `知识库 ${r.knowledgeDocs} 篇` : null,
          r.groups ? `群 ${r.groups} 个` : null,
          r.mem0Files ? `mem0 ${r.mem0Files} 文件` : null,
          r.mood ? 'mood' : null,
          r.stats ? 'stats' : null,
        ].filter(Boolean).join(' · ');
        setMsg({ type: 'ok', text: `拉取完成 ✓ ${res.elapsed}ms${parts ? ' (' + parts + ')' : ''}` });
        const fresh = await api<BotConfig>('/api/config').catch(() => null);
        if (fresh) { setCfg(fresh); setOrigin(fresh); }
      } else {
        setMsg({ type: 'err', text: '拉取失败：' + (res.error ?? '未知错误') });
      }
    } catch (e: any) {
      setMsg({ type: 'err', text: '请求异常：' + e.message });
    } finally {
      setPulling(false);
    }
  };

  const syncPull = () => {
    if (!cfg.sync.remote.trim()) {
      setMsg({ type: 'err', text: '请先填写 Git 远端地址' });
      return;
    }
    modal.confirm({
      title: '从 Git 拉取并覆盖本地数据？',
      content: (
        <div style={{ lineHeight: 1.8 }}>
          <div>• 会覆盖 persona / knowledge / groups / mem0 / mood / stats</div>
          <div>• 拉完自动重启 engine</div>
          <div>• 建议先点一次「立即同步」把当前数据推上去做备份</div>
        </div>
      ),
      okText: '确认拉取',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => doPull(),
    });
  };

  // ---------- 插件 ----------
  const addPlugin = () => {
    setPluginDraft('');
    setPluginOpen(true);
  };

  const confirmAddPlugin = () => {
    const id = pluginDraft.trim();
    if (!id) {
      message.warning('请输入要启用的插件 id');
      return;
    }
    if (!cfg.plugins.enable.includes(id)) {
      setPlugins('enable', [...cfg.plugins.enable, id]);
    }
    setPluginOpen(false);
    setPluginDraft('');
  };

  // ---------- YAML 导出 ----------
  const exportYAML = () => {
    const lines: string[] = ['# Rabbit Robot 配置导出', ''];
    const walk = (prefix: string, obj: any) => {
      for (const [k, v] of Object.entries(obj)) {
        const key = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          walk(key, v);
        } else {
          lines.push(`${key}=${Array.isArray(v) ? v.join(',') : v}`);
        }
      }
    };
    walk('', cfg);
    const content = lines.join('\n');
    navigator.clipboard?.writeText(content).then(
      () => setMsg({ type: 'ok', text: '配置已复制到剪贴板（K/V 格式）' }),
      () => {
        const blob = new Blob([content], { type: 'text/plain' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'rabbit-robot-config.txt';
        a.click();
      },
    );
    setTimeout(() => setMsg(null), 2500);
  };

  const panes: Record<TabId, ReactNode> = {
    mode: <ModeTab cfg={cfg} set={set} />,
    qq: <QQTab cfg={cfg} setQQ={setQQ} />,
    llm: (
      <LLMTab
        cfg={cfg}
        updateProvider={updateProvider}
        addProvider={addProvider}
        removeProvider={removeProvider}
        setActiveLLM={setActiveLLM}
        setReasoningEffort={setReasoningEffort}
        test={testResult.llm}
        onTest={testLLM}
        onAutoSave={autoSaveSkipValidation}
      />
    ),
    embedder: (
      <EmbedderTab
        cfg={cfg}
        setActiveEmbedder={setActiveEmbedder}
        ready={embedderReady}
        test={testResult.embedder}
        onTest={testEmbedder}
        updateProvider={updateProvider}
      />
    ),
    vision: <VisionTab cfg={cfg} setVision={setVision} />,
    tts: <TtsTab cfg={cfg} setTts={setTts} setTtsEdge={setTtsEdge} setTtsProvider={setTtsProvider} setTtsFish={setTtsFish} />,
    media: <MediaTab cfg={cfg} setMedia={setMedia} />,
    persona: (
      <PersonaTab
        cfg={cfg.persona}
        setPersona={(p) => set('persona', p)}
        personaMode={cfg.personaMode ?? 'structured'}
        setPersonaMode={(m) => set('personaMode', m)}
        emergentPersona={cfg.emergentPersona}
        setEmergentPersona={(ep) => set('emergentPersona', ep)}
      />
    ),
    mem0: <Mem0Tab cfg={cfg.mem0} setMem0={setMem0} hasEmbedder={embedderReady} />,
    interact: <InteractTab cfg={cfg} setMood={setMood} setReply={setReply} setProactive={setProactive} />,
    inner: <InnerConfigTab cfg={cfg} setInner={setInner} />,
    performance: (
      <PerformanceTab cfg={cfg} setReplyTranscript={setReplyTranscript} setGroup={setGroup} setInner={setInner} />
    ),
    dsh: <DSHTab cfg={cfg} setDSH={setDSH} err={errors} test={testResult.dsh} onTest={testDSH} />,
    plugins: <PluginsTab cfg={cfg} setPlugins={setPlugins} setDshPlugins={setDshPlugins} onAdd={addPlugin} />,
    sync: (
      <SyncTab
        cfg={cfg.sync}
        setSync={setSync}
        onPush={syncPush}
        onPull={syncPull}
        syncing={syncing}
        pulling={pulling}
        logs={syncLogs}
      />
    ),
    advanced: <AdvancedTab cfg={cfg} setServer={setServer} err={errors} />,
  };

  const statusText = `${dirty ? '● 有未保存的改动' : '✓ 与服务器同步'}${hasErr ? ` · ⚠ ${Object.keys(errors).length} 项校验未通过` : ''}`;

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <PageHeader
          title="配置工作台"
          icon={<SettingOutlined style={{ color: SAKURA_ACCENT }} />}
          description={statusText}
        />
        <Space wrap>
          <Button
            type="primary"
            ghost
            icon={<RocketOutlined />}
            onClick={() => { setWizardStep(0); setWizardOpen(true); }}
          >
            配置向导
          </Button>
          <Button icon={<DownloadOutlined />} onClick={exportYAML}>导出配置</Button>
          <Button icon={<UndoOutlined />} danger disabled={!dirty} onClick={reset}>放弃改动</Button>
          <Button
            type="primary"
            icon={<SaveOutlined />}
            loading={saving}
            disabled={saving || hasErr || !dirty}
            onClick={save}
          >
            {saving ? '保存中…' : '保存并热重载'}
          </Button>
        </Space>
      </div>

      {msg && (
        <Alert
          style={{ marginBottom: 16 }}
          type={msg.type === 'ok' ? 'success' : msg.type === 'err' ? 'error' : 'info'}
          message={msg.text}
          showIcon
          closable
          onClose={() => setMsg(null)}
        />
      )}

      {/* 配置体检提示：核心必配未完成 → 引导；有冲突/隐患 → 列出并可一键跳转 */}
      {(!health.coreReady || health.issues.some((i) => i.level === 'error')) && (
        <Alert
          style={{ marginBottom: 16 }}
          type={health.coreReady ? 'error' : 'warning'}
          showIcon
          message={
            !health.coreReady
              ? `配置还没完成：核心必配 ${health.coreDoneCount}/${health.coreTotalCount} 项已完成，建议用「配置向导」3 步走完`
              : `发现 ${health.issues.filter((i) => i.level === 'error').length} 项配置冲突需要处理`
          }
          description={
            <Space direction="vertical" size={4} style={{ width: '100%' }}>
              {!health.coreReady && health.coreSteps.filter((s) => !s.ok).map((s) => (
                <div key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <ExclamationCircleOutlined style={{ color: '#faad14' }} />
                  <span><b>{s.title}</b>：{s.summary}</span>
                  <Button size="small" type="link" onClick={() => { setWizardStep(s.wizardStep); setWizardOpen(true); }}>{s.actionLabel}（向导）</Button>
                  <Button size="small" type="link" onClick={() => setActive(s.tab as TabId)}>在配置页打开</Button>
                </div>
              ))}
              {health.issues.filter((i) => i.level === 'error').map((i) => (
                <div key={i.id} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <ExclamationCircleOutlined style={{ color: '#ff4d4f' }} />
                  <span><b>{i.title}</b>：{i.description}</span>
                  <Button size="small" type="link" onClick={() => setActive(i.tab as TabId)}>{i.actionLabel}</Button>
                </div>
              ))}
            </Space>
          }
        />
      )}

      {/* 左侧分组导航（按功能分区，带各 Tab 状态徽标）+ 右侧配置内容 */}
      <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
        <AntCard
          size="small"
          style={{ width: 252, flexShrink: 0, position: 'sticky', top: 0 }}
          styles={{ body: { padding: 6 } }}
        >
          {/* 用自定义列表而不是 antd Menu：Menu 的项固定单行高度，两行（标题+摘要）会被裁切 */}
          <nav style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {CONFIG_TAB_GROUPS.map((g) => (
              <div key={g.key}>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#8c8c8c', padding: '10px 10px 4px' }}>
                  {g.title}
                </div>
                {g.tabs.map((id) => {
                  const t = TABS.find((x) => x.id === id);
                  if (!t) return null;
                  const isActive = active === id;
                  const st = health.tabStatus[t.id];
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setActive(t.id)}
                      title={`${t.label} · ${t.hint(cfg)}`}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 10,
                        width: '100%',
                        textAlign: 'left',
                        padding: '7px 10px',
                        border: 'none',
                        borderRadius: 8,
                        cursor: 'pointer',
                        background: isActive ? 'rgba(110, 98, 184, 0.12)' : 'transparent',
                        color: isActive ? '#5b4fa6' : '#2E3248',
                        font: 'inherit',
                        transition: 'background .2s',
                      }}
                    >
                      <span style={{ display: 'inline-flex', marginTop: 2, fontSize: 16, lineHeight: 1 }}>
                        {t.icon}
                      </span>
                      <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            fontSize: 14,
                            fontWeight: isActive ? 600 : 400,
                            lineHeight: '20px',
                          }}
                        >
                          <span>{t.label}</span>
                          {st === 'error' && <Badge status="error" />}
                          {st === 'warning' && <Badge status="warning" />}
                        </span>
                        <span
                          style={{
                            fontSize: 11,
                            lineHeight: '15px',
                            color: '#8c8c8c',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {t.hint(cfg)}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </AntCard>
        <AntCard size="small" style={{ flex: 1, minWidth: 0 }} styles={{ body: { padding: 16 } }}>
          {panes[active]}
        </AntCard>
      </div>

      <Modal
        title="启用插件"
        open={pluginOpen}
        onOk={confirmAddPlugin}
        onCancel={() => setPluginOpen(false)}
        okText="启用"
        cancelText="取消"
      >
        <Paragraph type="secondary">
          输入要启用的插件 id（内置示例：echo / help / weather / hell-joke）：
        </Paragraph>
        <Input
          value={pluginDraft}
          onChange={(e) => setPluginDraft(e.target.value)}
          onPressEnter={confirmAddPlugin}
          placeholder="插件 id"
          autoFocus
        />
      </Modal>

      <SetupWizard
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        cfg={cfg}
        setCfg={setCfg}
        initialStep={wizardStep}
        onSaved={(saved) => {
          setOrigin(saved);
          dirtyOnce.current = false;
          setMsg({ type: 'ok', text: '保存成功，已热重载生效' });
          setTimeout(() => setMsg(null), 3000);
        }}
      />
    </div>
  );
}

/* ==================== 各 Tab ==================== */

function ModeTab({ cfg, set }: { cfg: BotConfig; set: <K extends keyof BotConfig>(k: K, v: BotConfig[K]) => void }) {
  const { token } = theme.useToken();
  const MODES: Array<{ id: RunMode; title: string; icon: ReactNode; desc: string; tags: string[] }> = [
    {
      id: 'local',
      title: '本地 LLM 模式',
      icon: <RobotOutlined style={{ fontSize: 26, color: token.colorPrimary }} />,
      desc: '机器人直接调用本机配置的大模型 API。\n消耗你配置的 API Key 额度，适合单机部署。',
      tags: ['本机响应', '消耗本机 Token'],
    },
    {
      id: 'dsh',
      title: 'DSH 转发模式',
      icon: <GlobalOutlined style={{ fontSize: 26, color: token.colorPrimary }} />,
      desc: '机器人只把消息 POST 到 DSH 侧 Webhook。\n回复由 DSH 侧生成，Token 走 DSH 自己的配置。',
      tags: ['集群友好', '0 本机消耗'],
    },
  ];
  return (
    <Card title="选择运行模式" icon={<ThunderboltOutlined />}>
      <Paragraph type="secondary" style={{ marginBottom: 20 }}>
        两种模式决定了谁来回复消息、消耗谁的 Token。切换后保存生效。
      </Paragraph>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }}>
        {MODES.map((m) => {
          const isActive = cfg.mode === m.id;
          return (
            <AntCard
              key={m.id}
              size="small"
              hoverable
              onClick={() => set('mode', m.id)}
              style={{
                borderColor: isActive ? token.colorPrimary : undefined,
                boxShadow: isActive ? `0 0 0 1px ${token.colorPrimary}` : undefined,
                transition: 'all .2s',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                {m.icon}
                {isActive && <Tag color="processing" style={{ marginInlineEnd: 0 }}>● 当前</Tag>}
              </div>
              <Title level={5} style={{ marginTop: 0 }}>{m.title}</Title>
              <Paragraph type="secondary" style={{ whiteSpace: 'pre-line', marginBottom: 12 }}>{m.desc}</Paragraph>
              <Space wrap size={[8, 8]}>
                {m.tags.map((t) => <Tag key={t} color="purple">{t}</Tag>)}
              </Space>
            </AntCard>
          );
        })}
      </div>
    </Card>
  );
}

function QQTab({ cfg, setQQ }: { cfg: BotConfig; setQQ: (k: keyof BotConfig['qq'], v: any) => void }) {
  return (
    <Card title="QQ 官方机器人凭据" icon={<KeyOutlined />}>
      <Paragraph type="secondary" style={{ marginBottom: 20 }}>
        在 <Typography.Link href="https://q.qq.com/qqbot" target="_blank">QQ 开放平台</Typography.Link> 申请后可拿到以下两项（仅这两项！）：
      </Paragraph>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
        <Field label="AppID">
          <Input value={cfg.qq.appId} onChange={(e) => setQQ('appId', e.target.value)} placeholder="1234567890" />
        </Field>
        <Field label="AppSecret">
          <SecretInput value={cfg.qq.appSecret} onChange={(v) => setQQ('appSecret', v)} placeholder="••••••" />
        </Field>
        <Field label="Sandbox 沙盒环境" hint="测试用，生产关闭">
          <Checkbox label="开启后连接沙盒网关" checked={!!cfg.qq.sandbox} onChange={(v) => setQQ('sandbox', v)} />
        </Field>
      </div>

      <Alert
        style={{ marginTop: 20 }}
        type="info"
        showIcon
        message="Token 怎么来？"
        description={
          <>
            本项目直接调用官方最新 API v2：用 AppID + AppSecret 自动向
            <Text code>POST /app/getAppAccessToken</Text>
            交换短期 Access Token（有效期 2 小时），并在过期前自动刷新。
            你不需要也不应该手动配置 Token。
          </>
        }
      />
    </Card>
  );
}

function LLMTab({
  cfg, updateProvider, addProvider, removeProvider, setActiveLLM, setReasoningEffort, test, onTest, onAutoSave,
}: {
  cfg: BotConfig;
  updateProvider: (id: string, patch: Partial<LLMProvider>) => void;
  addProvider: (p: LLMProvider) => void;
  removeProvider: (id: string) => void;
  setActiveLLM: (providerId: string, modelId: string) => void;
  setReasoningEffort: (v: string) => void;
  test?: { ok: boolean; text: string };
  onTest: () => void;
  onAutoSave: () => Promise<void>;
}) {
  const { message, modal } = App.useApp();
  const { token } = theme.useToken();
  const [newOpen, setNewOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [discovering, setDiscovering] = useState<string | null>(null);  // provider id
  const [editForm, setEditForm] = useState<Partial<LLMProvider>>({});

  const maskKey = (k?: string) => {
    if (!k) return '';
    if (k.length <= 8) return '●'.repeat(k.length);
    return k.slice(0, 3) + '●'.repeat(k.length - 6) + k.slice(-3);
  };

  const startEdit = (p: LLMProvider) => {
    setEditForm({ ...p, apiKey: maskKey(p.apiKey) });
    setEditingId(p.id);
    setNewOpen(true);
  };

  const saveEdit = () => {
    if (editingId) {
      const p = cfg.providers.find((x) => x.id === editingId);
      const merged: Partial<LLMProvider> = { ...editForm };
      // 用户没改 apiKey（还是脱敏的样子） → 保留原 key
      if (merged.apiKey && merged.apiKey.includes('●') && p?.apiKey) {
        merged.apiKey = p.apiKey;
      }
      updateProvider(editingId, merged);
    } else {
      // 新增：生成唯一 id（ID 留空或全是中文时回退到 name，再不行用 provider）
      const rawId = (editForm.id ?? '').trim() || (editForm.name ?? '').trim() || 'provider';
      let baseId = rawId.toLowerCase().replace(/[^a-z0-9_-]/g, '-').replace(/^-+/, '');
      if (!baseId) baseId = 'provider';
      if (!/^[a-z]/.test(baseId)) baseId = `p-${baseId}`;
      const finalId = cfg.providers.some((p) => p.id === baseId) ? `${baseId}-${Date.now() % 1000}` : baseId;
      const np: LLMProvider = {
        id: finalId,
        name: editForm.name ?? baseId,
        baseUrl: editForm.baseUrl ?? '',
        protocol: editForm.protocol ?? 'openai-chat',
        apiKey: editForm.apiKey ?? '',
        models: [],
      };
      addProvider(np);
      // 如果是第一个，自动设为 active
      if (cfg.providers.length === 0) setActiveLLM(np.id, '');
    }
    setNewOpen(false);
    setEditingId(null);
    setEditForm({});
  };

  const startAdd = () => {
    setEditingId(null);
    setEditForm({ protocol: 'openai-chat', models: [] });
    setNewOpen(true);
  };

  const discoverModels = async (p: LLMProvider) => {
    if (!p.baseUrl || !p.apiKey) {
      message.warning('请先填写 API 地址和 API Key');
      return;
    }
    setDiscovering(p.id);
    try {
      const res = await api<{ ok: boolean; models?: DiscoveredModel[]; count?: number; message?: string }>('/api/providers/discover', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider: p }),
      });
      if (res.ok && res.models && res.models.length > 0) {
        // 更新 provider + 如果之前 models 为空，自动把第一个设为 active
        updateProvider(p.id, { models: res.models, lastDiscoverAt: Date.now() });
        // 如果这个 provider 当前没激活，或者激活了但 modelId 不对，修正一下
        if (cfg.activeLLM.providerId === p.id) {
          const curModel = res.models.find((m) => m.id === cfg.activeLLM.modelId)?.id ?? res.models[0].id;
          setActiveLLM(p.id, curModel);
        }
        // 自动保存到后端 yaml
        setTimeout(() => onAutoSave(), 50);
        message.success(`发现 ${res.count} 个模型！已自动保存。`);
      } else if (res.ok) {
        message.error('发现 0 个模型（API 可能没返回 data 数组）');
      } else {
        message.error('失败：' + (res.message ?? '未知错误'));
      }
    } catch (e: any) {
      message.error('请求异常：' + e.message);
    }
    setDiscovering(null);
  };

  const protocolOptions: Array<{ value: ProviderProtocol; label: string }> = [
    { value: 'openai-chat', label: 'OpenAI Chat Completions（最通用）' },
    { value: 'openai-response', label: 'OpenAI Responses（新 API）' },
    { value: 'anthropic-messages', label: 'Anthropic Messages（Claude）' },
    { value: 'gemini-generate', label: 'Google Gemini generateContent' },
  ];
  const reasoningOptions = [
    { value: 'low', label: '低 —— 推荐，省 token' },
    { value: 'minimal', label: '最低' },
    { value: 'medium', label: '中' },
    { value: 'high', label: '高' },
  ];

  // 当前激活的 provider
  const active = cfg.providers.find((p) => p.id === cfg.activeLLM.providerId);

  return (
    <div className="space-y-6">
      {/* 当前激活 */}
      <Card title="当前激活的模型" icon={<ApiOutlined />}>
        <Paragraph type="secondary" style={{ marginBottom: 16 }}>
          下面任何一个 Provider 里的任何模型，都可以选为当前机器人干活用的。改完保存即生效。
        </Paragraph>
        {cfg.providers.length === 0 ? (
          <Text type="danger"><ExclamationCircleOutlined /> 还没配置任何 Provider —— 点下面「添加 Provider」开始</Text>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
            <Field label="Provider">
              <Select
                style={{ width: '100%' }}
                value={cfg.activeLLM.providerId || undefined}
                placeholder="选择 Provider"
                options={cfg.providers.map((p) => ({ value: p.id, label: `${p.name}（${p.protocol}）` }))}
                onChange={(v) => {
                  const p = cfg.providers.find((x) => x.id === v);
                  setActiveLLM(v, p?.models[0]?.id ?? '');
                }}
              />
            </Field>
            <Field label="模型 Model ID">
              {active && active.models.length > 0 ? (
                <Select
                  style={{ width: '100%' }}
                  value={cfg.activeLLM.modelId || undefined}
                  placeholder="选择模型"
                  options={active.models.map((m) => ({ value: m.id, label: m.name && m.name !== m.id ? `${m.name} · ${m.id}` : m.id }))}
                  onChange={(v) => setActiveLLM(cfg.activeLLM.providerId, v)}
                />
              ) : (
                <Alert
                  type="info"
                  showIcon
                  icon={<BulbOutlined />}
                  message="去下面对应 Provider 卡片点「获取可用模型」会自动填充"
                />
              )}
            </Field>
            <Field label="思考强度（推理模型）">
              <Select
                style={{ width: '100%' }}
                value={cfg.activeLLM.reasoningEffort || undefined}
                placeholder="跟随服务端默认（不传）"
                options={reasoningOptions}
                onChange={(v) => setReasoningEffort(v ?? '')}
              />
              <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 4 }}>
                报「正文输出为空（因思考内容中存在违规内容）」时选「低」或「最低」
              </Text>
            </Field>
          </div>
        )}

        <Space style={{ marginTop: 20 }} wrap>
          <Button icon={<ApiOutlined />} onClick={onTest} disabled={!active}>测试连通性</Button>
          {test && (
            <Text type={test.ok ? 'success' : 'danger'}>{test.text}</Text>
          )}
        </Space>
      </Card>

      {/* Provider 卡片列表 */}
      <Card title="Provider 列表" icon={<AppstoreOutlined />}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
          <Paragraph type="secondary" style={{ margin: 0 }}>
            一个 Provider = 一个 API endpoint + 一个 key。可以配多个，随时切换。
          </Paragraph>
          <Button type="primary" icon={<PlusOutlined />} onClick={startAdd}>新增 Provider</Button>
        </div>

        {cfg.providers.length === 0 ? (
          <Empty description="还没添加任何 Provider —— 点右上角「新增 Provider」开始" />
        ) : (
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            {cfg.providers.map((p) => {
              const isActive = cfg.activeLLM.providerId === p.id;
              const hasKey = !!p.apiKey;
              return (
                <AntCard
                  key={p.id}
                  size="small"
                  style={{
                    borderColor: isActive ? token.colorPrimary : undefined,
                    background: isActive ? token.colorPrimaryBg : undefined,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <Space wrap size={[6, 6]}>
                        <Text strong>{p.name}</Text>
                        {isActive && <Tag color="processing">● 当前</Tag>}
                        <Tag color="blue">{protocolLabel(p.protocol)}</Tag>
                        <Tag style={{ fontFamily: 'monospace' }}>{p.id}</Tag>
                        {hasKey ? (
                          <Text type="success" style={{ fontSize: 12 }}><KeyOutlined /> key 已填</Text>
                        ) : (
                          <Text type="danger" style={{ fontSize: 12 }}><ExclamationCircleOutlined /> 未填 key</Text>
                        )}
                      </Space>
                      <Paragraph type="secondary" style={{ margin: '6px 0 0', fontSize: 12 }} ellipsis>
                        {p.baseUrl}
                      </Paragraph>
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        已发现 {p.models.length} 个模型
                        {p.lastDiscoverAt && <span style={{ marginLeft: 8 }}>· 上次 discover {new Date(p.lastDiscoverAt).toLocaleTimeString()}</span>}
                      </Text>
                    </div>
                    <Space size={4} style={{ flexShrink: 0 }}>
                      <Button
                        size="small"
                        icon={<SyncOutlined spin={discovering === p.id} />}
                        onClick={() => discoverModels(p)}
                        disabled={discovering === p.id}
                        title="向 /models endpoint 拉可用模型列表"
                      >
                        获取模型
                      </Button>
                      <Button size="small" icon={<EditOutlined />} onClick={() => startEdit(p)} title="编辑" />
                      {cfg.providers.length > 1 && (
                        <Button
                          size="small"
                          danger
                          icon={<DeleteOutlined />}
                          title="删除"
                          onClick={() => {
                            modal.confirm({
                              title: `删除 Provider「${p.name}」？`,
                              content: '删除后该 Provider 的模型列表和密钥将从配置中移除。',
                              okText: '删除',
                              cancelText: '取消',
                              okButtonProps: { danger: true },
                              onOk: () => removeProvider(p.id),
                            });
                          }}
                        />
                      )}
                    </Space>
                  </div>
                  <Text type="secondary" style={{ fontSize: 11, display: 'block', marginTop: 12 }}>
                    {p.models.length > 0
                      ? `已发现 ${p.models.length} 个模型 → 上方「当前激活」下拉选择`
                      : '点右上「获取模型」拉取可用模型列表'}
                  </Text>
                </AntCard>
              );
            })}
          </Space>
        )}
      </Card>

      {/* 新增/编辑 表单 */}
      {newOpen && (
        <Card title={editingId ? `编辑 Provider「${editingId}」` : '新增 Provider'} icon={editingId ? <EditOutlined /> : <PlusOutlined />}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
            <Field label="Provider ID" hint="小写字母开头，唯一标识（自动从 name 生成也行）">
              <Input
                value={editForm.id ?? ''}
                onChange={(e) => setEditForm({ ...editForm, id: e.target.value })}
                placeholder="my-provider"
              />
            </Field>
            <Field label="显示名称">
              <Input
                value={editForm.name ?? ''}
                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                placeholder="我的中转站"
              />
            </Field>
            <Field label="API 地址 Base URL">
              <Input
                value={editForm.baseUrl ?? ''}
                onChange={(e) => setEditForm({ ...editForm, baseUrl: e.target.value })}
                placeholder="https://api.deepseek.com"
              />
            </Field>
            <Field label="API 协议">
              <Select
                style={{ width: '100%' }}
                value={editForm.protocol ?? 'openai-chat'}
                options={protocolOptions}
                onChange={(v) => setEditForm({ ...editForm, protocol: v as ProviderProtocol })}
              />
            </Field>
            <Field label="API Key" hint={editingId ? '留空表示不变' : ''}>
              <SecretInput
                value={editForm.apiKey ?? ''}
                onChange={(v) => setEditForm({ ...editForm, apiKey: v })}
                placeholder="sk-••••••"
              />
            </Field>
          </div>

          <div style={{ marginTop: 16, fontSize: 12 }}>
            <Text type="secondary">常见协议 + 服务商：</Text>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 4, marginTop: 4 }}>
              <Text type="secondary">• DeepSeek / OpenAI / 智谱 / kimi / 中转站 → <Text code>openai-chat</Text></Text>
              <Text type="secondary">• Claude (Anthropic) → <Text code>anthropic-messages</Text></Text>
              <Text type="secondary">• Gemini (Google) → <Text code>gemini-generate</Text></Text>
              <Text type="secondary">• Ollama 本地模型 → <Text code>openai-chat</Text>（默认端口 11434）</Text>
            </div>
          </div>

          <Space style={{ marginTop: 20 }}>
            <Button type="primary" icon={<SaveOutlined />} onClick={saveEdit}>保存</Button>
            <Button onClick={() => { setNewOpen(false); setEditingId(null); setEditForm({}); }}>取消</Button>
          </Space>
        </Card>
      )}

      {/* 说明 */}
      <Card title="小贴士" icon={<BulbOutlined />}>
        <Paragraph type="secondary" style={{ lineHeight: 1.9, marginBottom: 0 }}>
          • <Text strong>「获取模型」</Text>按钮会直接向你填的 baseUrl 发 <Text code>GET /models</Text>（Gemini 发 <Text code>GET /v1beta/models?key=xxx</Text>），拿到的模型列表会自动存进这个 Provider。
          <br />• 某些私有中转站 / Anthropic 没有标准 /models 端点 —— 没关系，模型 id 手动填也能用，选 model 时支持自动补全。
          <br />• Anthropic Messages 协议需要 provider 自己处理 system role 的拆分（我们已自动处理）。
          <br />• Gemini 协议走的是 <Text code>generateContent</Text> 端点，baseUrl 默认 <Text code>generativelanguage.googleapis.com/v1beta</Text>。
        </Paragraph>
      </Card>
    </div>
  );
}

function protocolLabel(p: ProviderProtocol): string {
  return {
    'openai-chat': 'OpenAI Chat',
    'openai-response': 'OpenAI Resp',
    'anthropic-messages': 'Anthropic',
    'gemini-generate': 'Gemini',
  }[p];
}

/** 常见平台的 Embedding 内置列表（部分平台的 /models 不返回向量模型） */
const EMBEDDING_PRESETS: Array<{ match: RegExp; models: string[] }> = [
  { match: /bigmodel\.cn/i, models: ['embedding-3', 'embedding-2'] },
  { match: /api\.openai\.com/i, models: ['text-embedding-3-small', 'text-embedding-3-large', 'text-embedding-ada-002'] },
  { match: /dashscope\.aliyuncs\.com/i, models: ['text-embedding-v4', 'text-embedding-v3', 'text-embedding-v2'] },
  { match: /siliconflow\.cn/i, models: ['BAAI/bge-m3', 'BAAI/bge-large-zh-v1.5'] },
  { match: /volces\.com|ark\.cn/i, models: ['doubao-embedding', 'doubao-embedding-large'] },
];

function embeddingPresetsFor(baseUrl: string): string[] {
  return EMBEDDING_PRESETS.find((x) => x.match.test(baseUrl))?.models ?? [];
}

function EmbedderTab({
  cfg, setActiveEmbedder, ready, test, onTest, updateProvider,
}: {
  cfg: BotConfig;
  setActiveEmbedder: (patch: Partial<ActiveEmbedder>) => void;
  ready: boolean;
  test?: { ok: boolean; text: string };
  onTest: () => void;
  updateProvider: (id: string, patch: Partial<LLMProvider>) => void;
}) {
  const [discovering, setDiscovering] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const ae = cfg.activeEmbedder ?? { providerId: '', modelId: '', dimension: 1536 };
  const provider = cfg.providers.find((p) => p.id === ae.providerId);

  const discover = async () => {
    if (!provider) return;
    setDiscovering(true);
    setNotice(null);
    try {
      const res = await api<{ ok: boolean; models?: DiscoveredModel[]; message?: string }>('/api/providers/discover', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider }),
      });
      if (!res.ok) {
        setNotice({ ok: false, text: `✗ ${res.message ?? '获取失败'}` });
      } else if (res.models && res.models.length > 0) {
        updateProvider(provider.id, { models: res.models, lastDiscoverAt: Date.now() });
        setNotice({ ok: true, text: `✓ 已获取 ${res.models.length} 个模型` });
      } else {
        setNotice({ ok: true, text: '该平台没有返回模型列表，可直接选下方内置模型' });
      }
    } catch (e: any) {
      setNotice({ ok: false, text: `✗ 请求异常：${e?.message ?? e}` });
    } finally {
      setDiscovering(false);
    }
  };

  // Provider 发现的模型 + 常见平台内置模型 + 当前已选值（防止历史配置的模型不在列表里时下拉框空白）
  const modelOptions = (provider?.models ?? []).map((m) => ({
    id: m.id,
    label: m.name && m.name !== m.id ? `${m.name} · ${m.id}` : m.id,
  }));
  for (const id of provider ? embeddingPresetsFor(provider.baseUrl) : []) {
    if (!modelOptions.some((m) => m.id === id)) modelOptions.push({ id, label: `${id}（内置）` });
  }
  if (ae.modelId && !modelOptions.some((m) => m.id === ae.modelId)) {
    modelOptions.unshift({ id: ae.modelId, label: ae.modelId });
  }

  return (
    <div className="space-y-6">
      <Card title="Embedding 模型（向量化）" icon={<DatabaseOutlined />}>
        <div style={{ marginBottom: 16 }}>
          <Tag color={ready ? 'success' : 'default'}>
            {ready ? `✓ 已配置 · ${ae.dimension} 维` : '未配置'}
          </Tag>
        </div>
        <Paragraph type="secondary" style={{ marginBottom: 20, lineHeight: 1.9 }}>
          Embedding 模型负责把文字转成向量，供<Text strong>知识库</Text>和<Text strong>Mem0 记忆</Text>做语义检索。
          <br />• <Text strong>配置后</Text>：知识库走向量检索，换个说法也能召回；Mem0 可以启用。
          <br />• <Text strong>不配置</Text>：知识库自动降级为关键词检索（按字面 + 别名匹配，精度较低）；<Text strong>Mem0 无法启用</Text>。
        </Paragraph>

        {cfg.providers.length === 0 ? (
          <Text type="danger"><ExclamationCircleOutlined /> 还没有任何 Provider，请先到「模型设置」里添加。</Text>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
            <Field label="Provider" hint="复用「模型设置」里已配置的 API">
              <Select
                style={{ width: '100%' }}
                value={ae.providerId}
                options={[
                  { value: '', label: '— 未配置 —' },
                  ...cfg.providers.map((p) => ({ value: p.id, label: p.name })),
                ]}
                onChange={(v) => setActiveEmbedder({ providerId: v, modelId: '', dimension: 1536 })}
              />
            </Field>
            <Field label="Embedding 模型 ID" hint="从模型列表选择，也可直接手动填写">
              <AutoComplete
                style={{ width: '100%' }}
                value={ae.modelId}
                options={modelOptions.map((m) => ({ value: m.id, label: m.label }))}
                placeholder="如 embedding-3"
                disabled={!provider}
                onChange={(v) => setActiveEmbedder({ modelId: v ?? '' })}
                filterOption={(input, option) =>
                  String(option?.value ?? '').toLowerCase().includes(input.toLowerCase()) ||
                  String(option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                }
              />
              {provider && modelOptions.length === 0 && (
                <Text type="secondary" style={{ fontSize: 11, display: 'block', marginTop: 4 }}>
                  这个 Provider 还没有模型列表，直接填模型 ID 即可（智谱填 <Text code>embedding-3</Text>）。
                </Text>
              )}
            </Field>
            <Field label="向量维度" hint="测试可自动识别">
              <Input
                type="number"
                min={64}
                max={8192}
                value={ae.dimension}
                onChange={(e) => setActiveEmbedder({ dimension: Math.max(64, Math.min(8192, Number(e.target.value) || 1536)) })}
              />
            </Field>
          </div>
        )}

        <Space style={{ marginTop: 20 }} wrap size={[8, 8]}>
          <Button
            icon={<SyncOutlined spin={discovering} />}
            onClick={discover}
            disabled={!provider || discovering}
          >
            获取模型
          </Button>
          <Button
            icon={<ApiOutlined />}
            onClick={onTest}
            disabled={!provider || !ae.modelId}
          >
            测试模型并识别维度
          </Button>
          <Button
            danger
            icon={<DeleteOutlined />}
            onClick={() => setActiveEmbedder({ providerId: '', modelId: '' })}
            disabled={!ae.providerId && !ae.modelId}
          >
            清除配置
          </Button>
          {test && (
            <Text type={test.ok ? 'success' : 'danger'}>{test.text}</Text>
          )}
          {notice && (
            <Text type={notice.ok ? 'success' : 'danger'}>{notice.text}</Text>
          )}
        </Space>
      </Card>

      <Card title="说明" icon={<BulbOutlined />}>
        <Paragraph type="secondary" style={{ lineHeight: 1.9, marginBottom: 0 }}>
          • 切换模型后维度可能不同，<Text strong>向量维度必须和模型实际输出一致</Text>，点「测试模型并识别维度」最稳。
          <br />• 常见值：智谱 <Text code>embedding-3</Text> → 2048；OpenAI <Text code>text-embedding-3-small</Text> → 1536。
          <br />• 智谱等平台的 <Text code>/models</Text> 不返回向量模型，所以额外内置了常见模型（标注「内置」）；列表里没有的可以直接手填模型 ID。
          <br />• 修好 Embedding 后，知识库里早先入库的切片会在下次检索时自动补算向量，不需要重新录入。
          <br />• Mem0 的历史向量是按当时维度存的，换维度后旧记忆可能召回异常，必要时清空重建。
        </Paragraph>
      </Card>
    </div>
  );
}

function DSHTab({
  cfg, setDSH, err, test, onTest,
}: {
  cfg: BotConfig;
  setDSH: (k: keyof BotConfig['dsh'], v: any) => void;
  err: Record<string, string>;
  test?: { ok: boolean; text: string };
  onTest: () => void;
}) {
  return (
    <Card title="DSH 转发" icon={<GlobalOutlined />}>
      {cfg.mode !== 'dsh' && (
        <Alert
          style={{ marginBottom: 20 }}
          type="warning"
          showIcon
          message={<>当前运行模式是 <Text strong>本地 LLM</Text>，本 Tab 只在切换到「DSH 转发」后生效。</>}
        />
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
        <Field label="Webhook Endpoint" hint="DSH 侧需要暴露的接收地址">
          <Input
            value={cfg.dsh.endpoint}
            onChange={(e) => setDSH('endpoint', e.target.value)}
            placeholder="https://your-dsh.example.com/qq/webhook"
            status={(err.dshEndpoint || err.dshEndpointUrl) ? 'error' : undefined}
          />
          {(err.dshEndpoint || err.dshEndpointUrl) && <ErrHint text={err.dshEndpoint ?? err.dshEndpointUrl!} />}
        </Field>
        <Field label="签名 Secret（可选）" hint="DSH 验证 x-dsh-signature 头">
          <SecretInput value={cfg.dsh.secret} onChange={(v) => setDSH('secret', v)} placeholder="可选" />
        </Field>
      </div>

      <div style={{ marginTop: 20, fontSize: 12 }}>
        <Text strong>本侧发出的 POST 体：</Text>
        <pre style={{ background: '#F6F7FB', borderRadius: 10, padding: 12, fontSize: 11, overflowX: 'auto', marginTop: 6 }}>
{`{
  "event": "qq.message",
  "ts": 1700000000000,
  "data": { "guildId", "channelId", "userId", "username", "content" }
}`}
        </pre>
        <Paragraph type="secondary" style={{ marginBottom: 4 }}>
          <Text strong>DSH 响应：</Text>返回 <Text code>{'{ "content": "回复内容" }'}</Text> 时，Rabbit Robot 会自动转发到 QQ 群。
        </Paragraph>
        <Paragraph type="secondary" style={{ marginBottom: 0 }}>
          若 DSH 异步自行发消息（通过 QQ API），直接返回空 / 200 即可。
        </Paragraph>
      </div>

      <Space style={{ marginTop: 24 }} wrap>
        <Button icon={<ApiOutlined />} onClick={onTest}>测试连通性（10 秒超时）</Button>
        {test && <Text type={test.ok ? 'success' : 'danger'}>{test.text}</Text>}
      </Space>
    </Card>
  );
}

function PluginsTab({
  cfg, setPlugins, setDshPlugins, onAdd,
}: {
  cfg: BotConfig;
  setPlugins: (k: keyof BotConfig['plugins'], v: any) => void;
  setDshPlugins: (k: keyof BotConfig['dshPlugins'], v: any) => void;
  onAdd: () => void;
}) {
  const builtin = ['echo', 'help', 'weather', 'hell-joke', 'what-to-eat'];
  const [pkgDraft, setPkgDraft] = useState('');
  const [toolStatus, setToolStatus] = useState<DshToolStatus | null>(null);

  const addPkg = () => {
    const pkg = pkgDraft.trim();
    if (!pkg || cfg.dshPlugins.packages.includes(pkg)) return;
    setDshPlugins('packages', [...cfg.dshPlugins.packages, pkg]);
    setPkgDraft('');
  };

  const refreshTools = async () => {
    try {
      setToolStatus(await api<DshToolStatus>('/api/dsh-tools'));
    } catch {
      setToolStatus({ enabled: false, loaded: [], errors: {}, tools: [] });
    }
  };
  return (
    <Card title="插件管理" icon={<AppstoreOutlined />}>
      <Paragraph type="secondary" style={{ marginBottom: 16 }}>
        插件热加载：保存配置后自动生效，无需重启。
        外部插件放 <Text code>plugins/</Text> 目录。
      </Paragraph>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 16 }}>
        {cfg.plugins.enable.map((id) => (
          <Tag
            key={id}
            color="purple"
            icon={<AppstoreOutlined />}
            closable
            onClose={(e) => {
              e.preventDefault();
              setPlugins('enable', cfg.plugins.enable.filter((x) => x !== id));
            }}
          >
            {id}
          </Tag>
        ))}
        {cfg.plugins.enable.length === 0 && <Text type="secondary" style={{ fontSize: 12 }}>暂无启用插件</Text>}
        <Button size="small" icon={<PlusOutlined />} onClick={onAdd}>添加</Button>
      </div>

      <Field label="内置插件（可一键启用）">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
          {builtin
            .filter((id) => !cfg.plugins.enable.includes(id))
            .map((id) => (
              <Button
                key={id}
                size="small"
                icon={<PlusOutlined />}
                onClick={() => setPlugins('enable', [...cfg.plugins.enable, id])}
              >
                {id}
              </Button>
            ))}
          {builtin.every((id) => cfg.plugins.enable.includes(id)) && (
            <Text type="secondary" style={{ fontSize: 12 }}>所有内置插件已启用</Text>
          )}
        </div>
      </Field>

      <div style={{ marginTop: 20, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
        <Field label="插件目录">
          <Input value={cfg.plugins.dir} onChange={(e) => setPlugins('dir', e.target.value)} />
        </Field>
      </div>

      <AntCard
        size="small"
        style={{ marginTop: 20 }}
        title={<Space size={6}><RobotOutlined /> DeepSeek Harness 工具插件</Space>}
        extra={<Checkbox label="启用" checked={cfg.dshPlugins.enabled} onChange={(v) => setDshPlugins('enabled', v)} />}
      >
        <Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 12 }}>
          加载 DSH 插件市场里的 <Text strong>tool 型插件</Text>，把它们的工具交给模型在聊天中调用。
          依赖 DSH agent / 沙箱 / 界面服务的插件不适用；包名会从当前项目依赖里解析。
          <Typography.Link href="https://dshopen.org/zh/" target="_blank" rel="noreferrer" style={{ marginLeft: 4 }}>
            去 DSH 插件市场逛逛 →
          </Typography.Link>
        </Paragraph>

        <Field label="已挂载插件（npm 包名或相对目录）">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
            {cfg.dshPlugins.packages.map((pkg) => (
              <Tag
                key={pkg}
                color="blue"
                icon={<RobotOutlined />}
                closable
                onClose={(e) => {
                  e.preventDefault();
                  setDshPlugins('packages', cfg.dshPlugins.packages.filter((x) => x !== pkg));
                }}
              >
                {pkg}
              </Tag>
            ))}
            {cfg.dshPlugins.packages.length === 0 && (
              <Text type="secondary" style={{ fontSize: 12 }}>还没有挂载插件</Text>
            )}
          </div>
          <Space.Compact style={{ marginTop: 8, width: '100%' }}>
            <Input
              value={pkgDraft}
              onChange={(e) => setPkgDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') addPkg(); }}
              placeholder="@scope/dsh-plugin-xxx 或 ./my-plugin"
            />
            <Button disabled={!pkgDraft.trim()} onClick={addPkg}>+ 添加</Button>
          </Space.Compact>
        </Field>

        <div style={{ marginTop: 12 }}>
          <Field label="本地插件目录（相对目录从这里解析）">
            <Input value={cfg.dshPlugins.dir} onChange={(e) => setDshPlugins('dir', e.target.value)} />
          </Field>
        </div>

        <Space style={{ marginTop: 12 }} wrap>
          <Button size="small" icon={<SearchOutlined />} onClick={refreshTools}>查看已加载工具</Button>
          {toolStatus && (
            <Text type="secondary" style={{ fontSize: 12 }}>
              {toolStatus.tools.length} 个工具 · {toolStatus.loaded.length} 个插件
            </Text>
          )}
        </Space>
        {toolStatus && toolStatus.tools.length > 0 && (
          <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {toolStatus.tools.map((name) => (
              <Tag key={name} icon={<ApiOutlined />} style={{ fontFamily: 'monospace' }}>{name}</Tag>
            ))}
          </div>
        )}
        {toolStatus && Object.entries(toolStatus.errors).length > 0 && (
          <div style={{ marginTop: 8 }}>
            {Object.entries(toolStatus.errors).map(([pkg, err]) => (
              <Text key={pkg} type="danger" style={{ fontSize: 11, display: 'block' }}>⚠️ {pkg}: {err}</Text>
            ))}
          </div>
        )}
      </AntCard>

      <Collapse
        style={{ marginTop: 20 }}
        items={[
          {
            key: 'how',
            label: '怎么写一个自定义插件？',
            children: (
              <pre style={{ fontSize: 11, overflowX: 'auto', margin: 0 }}>
{`// plugins/my-plugin/index.js
export const plugin = {
  id: 'my-plugin',
  name: '我的插件',
  description: '做点有趣的事',
  setup(ctx) { ctx.log('info', '插件已加载 ✨'); },
  async onMessage(msg, ctx) {
    if (msg.content.startsWith('hi')) {
      await ctx.sendReply({
        channelId: msg.channelId,
        content: '嗨嗨～ (｡•̀ᴗ-)✧',
        replyMessageId: msg.id,
      });
      return true;     // 拦截，不再交给 LLM
    }
    return null;        // 不处理，交给下一个插件/默认适配器
  },
};
export default plugin;`}
              </pre>
            ),
          },
        ]}
      />
    </Card>
  );
}

function SyncTab({
  cfg, setSync, onPush, onPull, syncing, pulling, logs,
}: {
  cfg: BotConfig['sync'];
  setSync: <K extends keyof BotConfig['sync']>(k: K, v: BotConfig['sync'][K]) => void;
  onPush: () => void;
  onPull: () => void;
  syncing: boolean;
  pulling: boolean;
  logs: string[];
}) {
  const lastTime = cfg.lastSyncAt ? new Date(cfg.lastSyncAt).toLocaleString() : '从未';

  const remoteExample = 'git@gitee.com:用户名/仓库.git 或 https://gitee.com/用户名/仓库.git';
  const busy = syncing || pulling;

  return (
    <div className="space-y-6">
      <Card title="Git 同步" icon={<GlobalOutlined />}>
        <Paragraph type="secondary" style={{ marginBottom: 20, lineHeight: 1.9 }}>
          把<Text strong>人格、知识库、记忆、群聊印象</Text>推到你自己的私有 Git 仓库，换机器部署时一键拉回。
          <br />• <Text strong>SSH</Text>：用 <Text code>git@gitee.com:用户名/仓库.git</Text>，本机运行 <Text code>ssh-add ~/.ssh/id_ed25519</Text>，公钥加到平台。
          <br />• <Text strong>HTTPS</Text>：用 <Text code>https://gitee.com/用户名/仓库.git</Text>，在下面填账号和 Access Token 即可（账号可留空）。
        </Paragraph>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
          <Field label="Git 远端地址" hint={remoteExample}>
            <Input
              style={{ fontFamily: 'monospace', fontSize: 12 }}
              value={cfg.remote}
              onChange={(e) => setSync('remote', e.target.value)}
              placeholder={remoteExample}
            />
          </Field>
          <Field label="分支" hint="默认 main">
            <Input
              value={cfg.branch}
              onChange={(e) => setSync('branch', e.target.value.trim() || 'main')}
              placeholder="main"
            />
          </Field>
        </div>

        {/* HTTPS 凭证 */}
        {/^https?:\/\//i.test(cfg.remote.trim()) ? (
          <AntCard size="small" style={{ marginTop: 16 }} title="HTTPS 凭证（私有仓库必填）">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
              <Field label="账号 / 用户名（可选）" hint="留空会自动依次尝试 oauth2 / token 作账号 / x-access-token">
                <Input
                  style={{ fontFamily: 'monospace', fontSize: 12 }}
                  value={cfg.username ?? ''}
                  onChange={(e) => setSync('username', e.target.value)}
                  placeholder="留空即可（多数平台支持）"
                />
              </Field>
              <Field label="Access Token" hint="Gitee 私人令牌 / GitHub Personal Access Token（需 repo 权限）">
                <Input.Password
                  style={{ fontFamily: 'monospace', fontSize: 12 }}
                  value={cfg.token ?? ''}
                  onChange={(e) => setSync('token', e.target.value)}
                  placeholder="粘贴 token"
                />
              </Field>
            </div>
            <Text type="secondary" style={{ fontSize: 11, display: 'block', marginTop: 8, lineHeight: 1.7 }}>
              Token 保存在本地配置文件里，仅用于同步；拉了角色权限的 Token 建议只勾选仓库读写权限。同步日志中的账号和 Token 会自动打码。
            </Text>
          </AntCard>
        ) : (
          cfg.remote.trim() && (
            <Text type="secondary" style={{ fontSize: 11, display: 'block', marginTop: 16 }}>
              SSH 地址将使用本机 <Text code>~/.ssh</Text> 私钥，请确认公钥已添加到代码平台。
            </Text>
          )
        )}

        {/* 自动推送 */}
        <AntCard size="small" style={{ marginTop: 20 }}>
          <Checkbox
            label="定时自动推送（机器人后台每隔一段时间自动把数据推到 Git）"
            checked={!!cfg.autoPush}
            onChange={(v) => setSync('autoPush', v)}
          />
          {cfg.autoPush && (
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap', marginTop: 12 }}>
              <div style={{ width: 220 }}>
                <Field label="推送间隔（分钟，最小 1）" hint="保存后立即生效">
                  <Input
                    type="number"
                    min={1}
                    value={cfg.pushIntervalMinutes}
                    onChange={(e) => {
                      const n = Math.max(1, Number(e.target.value) || 60);
                      setSync('pushIntervalMinutes', n);
                    }}
                  />
                </Field>
              </div>
              <Text type="secondary" style={{ fontSize: 12 }}>
                启动时也会在退出前自动 flush 一次。
              </Text>
            </div>
          )}
        </AntCard>

        {/* 上次同步状态 */}
        <AntCard size="small" style={{ marginTop: 20 }}>
          <Text type={cfg.lastStatus === 'ok' ? 'success' : cfg.lastStatus === 'fail' ? 'danger' : 'secondary'}>
            {cfg.lastStatus === 'ok' ? <CheckCircleOutlined /> : cfg.lastStatus === 'fail' ? <ExclamationCircleOutlined /> : <BulbOutlined />}
            {' '}上次同步：{cfg.lastStatus === 'ok' ? '✓ 成功' : cfg.lastStatus === 'fail' ? '✗ 失败' : '— 未执行过'} · {lastTime}
          </Text>
          {cfg.lastMessage && (
            <Text type={cfg.lastStatus === 'ok' ? 'success' : 'danger'} style={{ fontSize: 11, display: 'block', marginTop: 4 }}>
              {cfg.lastMessage}
            </Text>
          )}
        </AntCard>

        {/* 操作按钮 */}
        <Space style={{ marginTop: 20 }} wrap>
          <Button
            type="primary"
            icon={syncing ? <SyncOutlined spin /> : <SaveOutlined />}
            onClick={onPush}
            disabled={busy || !cfg.remote.trim()}
          >
            {syncing ? '推送中…' : '立即推送（本地 → Git）'}
          </Button>
          <Button
            icon={pulling ? <SyncOutlined spin /> : <CloudDownloadOutlined />}
            onClick={onPull}
            disabled={busy || !cfg.remote.trim()}
          >
            {pulling ? '拉取中…' : '从 Git 拉取并恢复'}
          </Button>
          {!cfg.remote.trim() && (
            <Text type="danger" style={{ fontSize: 12 }}><ExclamationCircleOutlined /> 请先填写远端地址</Text>
          )}
          <Text type="secondary" style={{ fontSize: 11 }}>
            改完记得按上面的「保存并热重载」让配置生效（自动推送开关/间隔立即接管）。
          </Text>
        </Space>
      </Card>

      {/* 同步日志 */}
      {(logs.length > 0 || busy) && (
        <Card title="同步日志" icon={<BookOutlined />}>
          <pre style={{ fontSize: 11, background: '#1f2233', color: '#f0f0f5', borderRadius: 10, padding: 12, overflow: 'auto', maxHeight: 320, whiteSpace: 'pre-wrap', fontFamily: 'monospace', lineHeight: 1.6, margin: 0 }}>
{logs.join('\n') || '等待输出…'}
          </pre>
        </Card>
      )}

      <Card title="同步什么？" icon={<BulbOutlined />}>
        <div style={{ fontSize: 13 }}>
          <Text strong>推送（本地 → Git）：</Text>
          <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
            <li><Text code>persona.json</Text> — 机器人人格设定</li>
            <li><Text code>knowledge/docs.json</Text> + <Text code>aliases.json</Text> — 知识库全文 + 黑话别名</li>
            <li><Text code>groups.json</Text> — 群聊印象、黑话、成员昵称</li>
            <li><Text code>mem0/</Text> — Mem0 记忆 SQLite 数据库</li>
            <li><Text code>mood.json</Text>、<Text code>stats.json</Text> — 情绪 / 运营统计</li>
          </ul>
          <Text strong style={{ display: 'block', marginTop: 12 }}>拉取（Git → 本地，覆盖）：</Text>
          <Paragraph type="secondary" style={{ margin: '6px 0 0', fontSize: 13 }}>
            会把远端所有内容覆盖到本地磁盘（<Text code>config.local.yaml</Text> 的 persona 字段、<Text code>data/knowledge.db</Text>、<Text code>data/groups.json</Text>、<Text code>data/mem0/</Text>…）
            拉完自动 reload engine，新数据即刻生效。建议拉前先手动推送一次做备份。
          </Paragraph>
          <Text strong style={{ display: 'block', marginTop: 12 }}>不会写入（敏感）：</Text>
          <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
            <li>API Key、AppSecret、DSH Secret</li>
            <li>Provider 列表</li>
          </ul>
        </div>
      </Card>
    </div>
  );
}

function AdvancedTab({
  cfg, setServer, err,
}: {
  cfg: BotConfig;
  setServer: (k: keyof BotConfig['server'], v: any) => void;
  err: Record<string, string>;
}) {
  return (
    <Card title="高级设置" icon={<SettingOutlined />}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
        <Field label="监听地址" hint="0.0.0.0 = 允许外部访问">
          <Input value={cfg.server.host} onChange={(e) => setServer('host', e.target.value)} />
        </Field>
        <Field label="监听端口">
          <Input
            type="number"
            status={err.port ? 'error' : undefined}
            value={cfg.server.port}
            onChange={(e) => setServer('port', +e.target.value)}
          />
          {err.port && <ErrHint text={err.port} />}
        </Field>
      </div>
      <Alert
        style={{ marginTop: 20 }}
        type="warning"
        showIcon
        message={<>修改端口需要 <Text strong>重启服务器</Text> 才能生效（保存后点击仪表盘的「重启机器人」）。</>}
      />
    </Card>
  );
}

/* ==================== 组件 ==================== */

function Card({ title, icon, children }: { title: ReactNode; icon?: ReactNode; children: ReactNode }) {
  return (
    <AntCard
      size="small"
      title={
        <Space size={8}>
          {icon}
          <Title level={5} style={{ margin: 0 }}>{title}</Title>
        </Space>
      }
    >
      {children}
    </AntCard>
  );
}

function Field({
  label, hint, children,
}: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <Text type="secondary" style={{ display: 'block', fontSize: 12, marginBottom: 4, lineHeight: 1.4 }}>{label}</Text>
      {children}
      {/* 说明放到控件下方，标签保持单行，避免文字换行把输入框挤下去 */}
      {hint && (
        <Text type="secondary" style={{ display: 'block', fontSize: 11, marginTop: 4, lineHeight: 1.4, opacity: 0.78 }}>
          {hint}
        </Text>
      )}
    </div>
  );
}

/* ---------- 记忆 Mem0 ---------- */

function Mem0Tab({ cfg, setMem0, hasEmbedder }: {
  cfg: BotConfig['mem0'];
  setMem0: <K extends keyof BotConfig['mem0']>(k: K, v: BotConfig['mem0'][K]) => void;
  hasEmbedder: boolean;
}) {
  const [ping, setPing] = useState<{ ok: boolean; message: string } | null>(null);
  const [pinging, setPinging] = useState(false);

  const testPing = async () => {
    setPinging(true);
    try {
      const r = await api<{ ok: boolean; message: string }>('/api/mem0/ping');
      setPing(r);
    } catch (e: any) {
      setPing({ ok: false, message: '请求失败：' + e.message });
    }
    setPinging(false);
  };

  return (
    <div className="space-y-6">
      {/* 启用开关 + 说明 */}
      <Card title="记忆管理（Mem0 · 纯本地 SQLite 持久化）" icon={<HistoryOutlined />}>
        <Paragraph type="secondary" style={{ marginBottom: 16, lineHeight: 1.9 }}>
          Mem0 是一个 LLM 长期记忆层，<Text strong>纯本地运行，零外部服务，重启数据不丢</Text>。启用后，机器人会：
          <br />① 每次被 @ 时自动召回与当前用户/群相关的历史记忆，拼进 prompt
          <br />② 自动把 user+assistant 对话抽取成记忆存起来
          <br /><Text type="secondary">数据全部落在 <Text code>./data/mem0/</Text> 下：vectors.db（向量）+ history.db（历史对话）。直接备份这个目录就能迁移。</Text>
          <br /><Text type="secondary">LLM 复用「模型设置」，<Text strong>embedding 复用「Embedding」Tab</Text>；未配置 Embedding 时无法启用。无需 mem0.ai 账号。</Text>
        </Paragraph>
        {!hasEmbedder && (
          <Alert
            style={{ marginBottom: 16 }}
            type="warning"
            showIcon
            message="未配置 Embedding 模型，Mem0 无法启用"
            description="Mem0 用向量存储记忆，请先到左侧「Embedding」里选择 Provider 和模型。"
          />
        )}
        <Checkbox
          label="启用 Mem0 记忆（需要 Embedding 模型）"
          checked={cfg.enabled && hasEmbedder}
          disabled={!hasEmbedder}
          onChange={(v) => setMem0('enabled', v)}
        />

        <Space style={{ marginTop: 16 }} wrap>
          <Button icon={<ApiOutlined />} loading={pinging} onClick={testPing} disabled={pinging}>
            {pinging ? '测试中…' : '测试连通'}
          </Button>
          {ping && (
            <Text type={ping.ok ? 'success' : 'danger'}>{ping.message}</Text>
          )}
        </Space>
      </Card>

      {/* 高级 */}
      <Card title="高级配置" icon={<SettingOutlined />}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
          <Field label="每次召回 top-K 条记忆" hint="进入 2-10 之间">
            <Input
              type="number"
              min={1} max={20}
              value={cfg.topK}
              onChange={(e) => setMem0('topK', Math.max(1, Math.min(20, +e.target.value)))}
            />
          </Field>
          <Field label="存储范围">
            <Select
              style={{ width: '100%' }}
              value={cfg.scope}
              options={[
                { value: 'all', label: '全部（用户 + 群）' },
                { value: 'user-only', label: '只存用户记忆' },
                { value: 'group-only', label: '只存群记忆' },
              ]}
              onChange={(v) => setMem0('scope', v as any)}
            />
          </Field>
        </div>
        <div style={{ marginTop: 16 }}>
          <Checkbox label="每次 user+assistant 对话自动存进 Mem0" checked={cfg.autoStore} onChange={(v) => setMem0('autoStore', v)} />
        </div>
      </Card>

      {/* 跳转 */}
      <AntCard size="small">
        <div style={{ textAlign: 'center' }}>
          <Paragraph type="secondary" style={{ marginBottom: 12 }}>
            需要查看 / 管理 / 清空已存储的记忆？
          </Paragraph>
          <Link to="/memories">
            <Button type="primary" icon={<HistoryOutlined />}>打开记忆管理页</Button>
          </Link>
        </div>
      </AntCard>
    </div>
  );
}

/* ---------- 互动：情绪 & 主动搭话 ---------- */

/** 逗号分隔的词组输入：编辑期间保留原始文本，兼容中文拼音输入法；失焦/回车才解析 */
function KeywordsInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <Select
      mode="tags"
      open={false}
      suffixIcon={null}
      style={{ width: '100%' }}
      value={value}
      tokenSeparators={[',', '，', '、']}
      onChange={(list) => onChange(list.map((s) => s.trim()).filter(Boolean))}
      placeholder="例如 小爱, 艾米, 海豹（输入后回车添加）"
    />
  );
}

function InteractTab({
  cfg, setMood, setReply, setProactive,
}: {
  cfg: BotConfig;
  setMood: <K extends keyof BotConfig['mood']>(k: K, v: BotConfig['mood'][K]) => void;
  setReply: <K extends keyof BotConfig['reply']>(k: K, v: BotConfig['reply'][K]) => void;
  setProactive: <K extends keyof BotConfig['proactive']>(k: K, v: BotConfig['proactive'][K]) => void;
}) {
  const p = cfg.proactive;
  const r = cfg.reply;
  return (
    <div className="space-y-6">
      <Card title="接话判定" icon={<SoundOutlined />}>
        <Paragraph type="secondary" style={{ marginBottom: 16 }}>
          决定她在群里「什么时候才开口」。被 @ 一定回；没被 @ 时，先看有没有叫到她的名字/关键词，
          再按概率抽样，通过后才让模型判断这条消息值不值得接。
        </Paragraph>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
          <Field label="回复模式" hint="潜水=只在被叫/抽中时考虑；活跃=每条都让模型判断">
            <Select
              style={{ width: '100%' }}
              value={r.mode}
              options={[
                { value: 'diving', label: '潜水（推荐）' },
                { value: 'active', label: '活跃' },
              ]}
              onChange={(v) => setReply('mode', v as 'diving' | 'active')}
            />
          </Field>
          {r.mode === 'diving' ? (
            <Field label="接话概率（%）" hint="潜水模式生效；参考值 5-15">
              <Input
                type="number" min={0} max={100} step={1}
                value={Math.round(r.probability * 100)}
                onChange={(e) => setReply('probability', Math.max(0, Math.min(100, +e.target.value)) / 100)}
              />
            </Field>
          ) : (
            <Alert
              type="info"
              showIcon
              message="「活跃」模式下每条群消息都会让模型判断要不要接话，概率不再适用。"
            />
          )}
        </div>

        <div style={{ marginTop: 16 }}>
          <Field label="必回关键词" hint={`逗号分隔；她在群里被这样叫时一定接话。人设名字「${cfg.persona.name || '当前人格'}」已自动生效，无需重复填写`}>
            <KeywordsInput value={r.keywords} onChange={(v) => setReply('keywords', v)} />
          </Field>
        </div>

        <Alert
          style={{ marginTop: 20 }}
          type="info"
          message={
            <Text type="secondary" style={{ fontSize: 12, lineHeight: 1.8 }}>
              判定顺序：被 @ 必回 → 太短/纯表情/命令/链接直接忽略 → 命中名字或关键词必回 → 潜水模式按概率抽样 →
              通过后由模型输出 REPLY / SKIP。想让她更安静就调低概率，想让她多说话就切「活跃」。
            </Text>
          }
        />
      </Card>

      <Card title="彩蛋 · 大文豪模式" icon={<BulbOutlined />}>
        <Paragraph type="secondary" style={{ marginBottom: 16 }}>
          一个隐藏彩蛋：群里有人说「启动大文豪模式」时，接下来 N 条回复自动改用华丽辞藻、
          长段落、比喻拟人排比等修辞，像在写诗一样。<Text strong>仅对 Gemini 模型生效</Text>，
          其他模型时触发词被当作普通聊天，不会触发任何特殊行为。
        </Paragraph>

        {/* 判断当前是不是 Gemini —— 和后端 engine.ts 逻辑对齐 */}
        {(() => {
          const active = cfg.providers.find((p) => p.id === cfg.activeLLM?.providerId);
          const modelId = cfg.activeLLM?.modelId ?? '';
          const isGemini = active?.protocol === 'gemini-generate'
            || (!!modelId && /gemini/i.test(modelId));
          return (
            !isGemini && (
              <Alert
                style={{ marginBottom: 16 }}
                type="warning"
                showIcon
                message={
                  <>
                    当前激活的大模型是 <Text strong>{active?.name ?? active?.id ?? '(未配置)'}</Text> / <Text code>{modelId || '(未配置模型)'}</Text>，
                    不是 Gemini。开启后触发词不会触发任何特殊行为，但开关本身仍可保存，
                    切到 Gemini 模型后自动生效。
                  </>
                }
              />
            )
          );
        })()}

        <Checkbox
          label="启用大文豪模式彩蛋"
          checked={!!cfg.reply?.writerMode?.enabled}
          onChange={(v) => setReply('writerMode', {
            enabled: v,
            replies: cfg.reply?.writerMode?.replies ?? 2,
            trigger: cfg.reply?.writerMode?.trigger ?? '启动?大文豪模式|大文豪模式|文豪模式|进入大文豪',
          })}
        />

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16, marginTop: 20 }}>
          <Field label="每次「启动」触发几条华丽回复" hint="1-10">
            <Input
              type="number" min={1} max={10}
              value={cfg.reply?.writerMode?.replies ?? 2}
              onChange={(e) => setReply('writerMode', {
                enabled: !!cfg.reply?.writerMode?.enabled,
                replies: Math.max(1, Math.min(10, +e.target.value)),
                trigger: cfg.reply?.writerMode?.trigger ?? '启动?大文豪模式|大文豪模式|文豪模式|进入大文豪',
              })}
            />
          </Field>
          <Field label="触发词（正则）" hint="默认匹配「启动大文豪模式 / 文豪模式 / 进入大文豪」">
            <Input
              value={cfg.reply?.writerMode?.trigger ?? '启动?大文豪模式|大文豪模式|文豪模式|进入大文豪'}
              onChange={(e) => setReply('writerMode', {
                enabled: !!cfg.reply?.writerMode?.enabled,
                replies: cfg.reply?.writerMode?.replies ?? 2,
                trigger: e.target.value,
              })}
            />
          </Field>
        </div>

        <Alert
          style={{ marginTop: 16 }}
          type="info"
          message={
            <Text type="secondary" style={{ fontSize: 12, lineHeight: 1.8 }}>
              使用方法：在群里跟她说「启动大文豪模式」或任何匹配触发词的话，
              她接下来 N 条回复（N=上面配置的值）会突然变得诗兴大发，像被点了写作 BUFF 一样，
              用完自动恢复正常。说「文豪模式」被触发词匹配到时，那一条消息本身如果被判定为该回，
              也会走文豪风格（第一次可能会看到"哦？怎么突然变诗人了"的过渡感）。
            </Text>
          }
        />
      </Card>

      <Card title="情绪状态机" icon={<HeartOutlined />}>
        <Paragraph type="secondary" style={{ marginBottom: 16 }}>
          让她有自己的心情，而不是每条消息都一个语气。只有<Text strong>明确针对她</Text>的消息（@她或叫她名字）
          才会影响心情 / 压力 / 疲惫——被夸会开心、被骂才会低落，普通聊天不会推动数值；
          而且<Text strong>好感是按人分开记的</Text>——谁惹她不高兴只算在谁头上，不会迁怒别人。
        </Paragraph>
        <Checkbox label="启用情绪状态机" checked={cfg.mood.enabled} onChange={(v) => setMood('enabled', v)} />
        <Alert
          style={{ marginTop: 16 }}
          type="info"
          message={
            <Text type="secondary" style={{ fontSize: 12, lineHeight: 1.8 }}>
              五档情绪：日常 / 低落 / 生气 / 撒娇 / 困倦。状态只影响语气，不会把分数说出来；
              长时间没人说话会慢慢回到基线。状态持久化在 <Text code>server/data/mood.json</Text>。
            </Text>
          }
        />
      </Card>

      <Card title="主动搭话" icon={<BulbOutlined />}>
        <Paragraph type="secondary" style={{ marginBottom: 16 }}>
          群里安静太久时，她自己找话说一句。只会在有聊天记录的群里发生，且不会刷屏。
        </Paragraph>
        <Checkbox label="启用主动搭话" checked={p.enabled} onChange={(v) => setProactive('enabled', v)} />

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16, marginTop: 20 }}>
          <Field label="扫描间隔（分钟）" hint="1-120">
            <Input
              type="number" min={1} max={120}
              value={p.checkIntervalMinutes}
              onChange={(e) => setProactive('checkIntervalMinutes', Math.max(1, Math.min(120, +e.target.value)))}
            />
          </Field>
          <Field label="群安静多久才开口（分钟）" hint="5-1440">
            <Input
              type="number" min={5} max={1440}
              value={p.minIdleMinutes}
              onChange={(e) => setProactive('minIdleMinutes', Math.max(5, Math.min(1440, +e.target.value)))}
            />
          </Field>
          <Field label="距她上次发言（分钟）" hint="10-2880">
            <Input
              type="number" min={10} max={2880}
              value={p.cooldownMinutes}
              onChange={(e) => setProactive('cooldownMinutes', Math.max(10, Math.min(2880, +e.target.value)))}
            />
          </Field>
          <Field label="活跃时段开始（点）" hint="0-23">
            <Input
              type="number" min={0} max={23}
              value={p.awakeStart}
              onChange={(e) => setProactive('awakeStart', Math.max(0, Math.min(23, +e.target.value)))}
            />
          </Field>
          <Field label="活跃时段结束（点）" hint="1-24">
            <Input
              type="number" min={1} max={24}
              value={p.awakeEnd}
              onChange={(e) => setProactive('awakeEnd', Math.max(1, Math.min(24, +e.target.value)))}
            />
          </Field>
          <Field label="每次触发概率（%）" hint="0-100">
            <Input
              type="number" min={0} max={100} step={5}
              value={Math.round(p.probability * 100)}
              onChange={(e) => setProactive('probability', Math.max(0, Math.min(100, +e.target.value)) / 100)}
            />
          </Field>
          <Field label="每群每天最多（次）" hint="1-20">
            <Input
              type="number" min={1} max={20}
              value={p.maxPerDay}
              onChange={(e) => setProactive('maxPerDay', Math.max(1, Math.min(20, +e.target.value)))}
            />
          </Field>
        </div>

        <Alert
          style={{ marginTop: 20 }}
          type="info"
          message={
            <Text type="secondary" style={{ fontSize: 12, lineHeight: 1.8 }}>
              触发条件：当前在活跃时段 → 群安静超过设定分钟数 → 距她上次发言超过冷却时间 → 按概率命中 → 当天未超过上限。
              <br />注意：只对「机器人收到过消息」的群生效，重启后需要等群里有新消息才会重新纳入。
            </Text>
          }
        />
      </Card>
    </div>
  );
}

function InnerConfigTab({
  cfg, setInner,
}: {
  cfg: BotConfig;
  setInner: <K extends keyof BotConfig['inner']>(k: K, v: BotConfig['inner'][K]) => void;
}) {
  const inner = cfg.inner;
  return (
    <div className="space-y-6">
      <Card title="日记（带锁）" icon={<BookOutlined />}>
        <Paragraph type="secondary" style={{ marginBottom: 16 }}>
          不是每天写。只有发生让她特别开心、委屈、无奈，或者关于你的重要时刻，才会记一篇（触发 / 当时的判断 / 复盘 / 以后怎么做）。
          聊天里她不会提这件事。
        </Paragraph>
        <Checkbox label="启用日记" checked={inner.diary} onChange={(v) => setInner('diary', v)} />

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16, marginTop: 20 }}>
          <Field label="群里可查看日记的 QQ 号" hint="多个用逗号分隔；私聊默认可用，留空 = 群里谁都看不了">
            <Input
              placeholder="例如 06943E7206, 12345678"
              value={inner.readerIds.join(', ')}
              onChange={(e) =>
                setInner(
                  'readerIds',
                  e.target.value
                    .split(/[,，\s]+/)
                    .map((s) => s.trim())
                    .filter(Boolean),
                )
              }
            />
          </Field>
        </div>

        <Alert
          style={{ marginTop: 16 }}
          type="info"
          message={
            <Text type="secondary" style={{ fontSize: 12, lineHeight: 1.8 }}>
              查看方式只有一种：在聊天里发 <Text code>/read note</Text>（可加关键词，如
              <Text code>/read note 白切鸡</Text>）。控制台不展示日记内容。
            </Text>
          }
        />
      </Card>

      <Card title="自我进化（草稿箱）" icon={<BulbOutlined />}>
        <Paragraph type="secondary" style={{ marginBottom: 16 }}>
          她可以提议调整自己的性格，但不会自己改人设。草稿会出现在「内心 → 自我进化」里，你点「同意」才生效。
        </Paragraph>
        <Checkbox label="启用自我进化" checked={inner.evolution} onChange={(v) => setInner('evolution', v)} />
      </Card>

      <Card title="核心记忆与潜意识" icon={<HistoryOutlined />}>
        <Paragraph type="secondary" style={{ marginBottom: 16 }}>
          核心记忆是一句话钩子（≤30 字），只记强烈情绪和关于你的重要决定；细节放在日记里。
          潜意识会在凌晨把没刻意记的群聊沉淀成一条记忆。
        </Paragraph>
        <Space wrap size={[24, 8]}>
          <Checkbox label="启用核心记忆" checked={inner.coreMemory} onChange={(v) => setInner('coreMemory', v)} />
          <Checkbox label="启用夜间潜意识沉淀" checked={inner.subconscious} onChange={(v) => setInner('subconscious', v)} />
        </Space>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16, marginTop: 20 }}>
          <Field label="反思间隔（分钟）" hint="1-120，同一会话两次反思的最小间隔">
            <Input
              type="number" min={1} max={120}
              value={inner.reflectIntervalMinutes}
              onChange={(e) => setInner('reflectIntervalMinutes', Math.max(1, Math.min(120, +e.target.value)))}
            />
          </Field>
          <Field label="反思模型 ID" hint="留空 = 跟主模型">
            <Input
              placeholder="留空 = 跟主模型"
              value={inner.modelId}
              onChange={(e) => setInner('modelId', e.target.value)}
            />
          </Field>
        </div>

        <div style={{ marginTop: 16 }}>
          <Checkbox label="启用内心生活（总开关）" checked={inner.enabled} onChange={(v) => setInner('enabled', v)} />
        </div>
      </Card>

      <Card title="数据保存在本地" icon={<DatabaseOutlined />}>
        <div style={{ fontSize: 12, lineHeight: 1.9 }}>
          <Paragraph type="secondary" style={{ marginBottom: 4 }}>
            日记、进化草稿、核心记忆全部写在本地 JSON 里，重启服务/重装程序都不会丢：
          </Paragraph>
          <Paragraph type="secondary" style={{ marginBottom: 4 }}>
            <Text code>server/data/diary.json</Text>、
            <Text code>evolution.json</Text>、
            <Text code>core-memory.json</Text>
          </Paragraph>
          <Paragraph type="secondary" style={{ marginBottom: 0 }}>
            安装包运行时数据目录是 <Text code>%APPDATA%\RabbitRobot\data</Text>，
            卸载也不会删除，直接备份这个目录即可迁移。
          </Paragraph>
        </div>
      </Card>
    </div>
  );
}

function PerformanceTab({
  cfg, setReplyTranscript, setGroup, setInner,
}: {
  cfg: BotConfig;
  setReplyTranscript: <K extends keyof NonNullable<BotConfig['reply']['transcript']>>(
    k: K, v: NonNullable<BotConfig['reply']['transcript']>[K],
  ) => void;
  setGroup: <K extends keyof BotConfig['group']>(k: K, v: BotConfig['group'][K]) => void;
  setInner: <K extends keyof BotConfig['inner']>(k: K, v: BotConfig['inner'][K]) => void;
}) {
  const t = cfg.reply.transcript;
  const g = cfg.group;
  const inner = cfg.inner;
  // 粗略估算：1 个汉字 ≈ 1.5 token；用来给用户直观感受
  const transcriptEstTokens = Math.round((t.maxLines * t.lineMaxChars) * 1.5);
  const groupEstTokens = Math.round(g.maxBlockChars * 1.5);
  const innerEstTokens = Math.round(inner.recallMaxChars * 1.5);
  return (
    <div className="space-y-6">
      <Card title="system prompt 注入预算" icon={<DashboardOutlined />}>
        <Paragraph type="secondary" style={{ marginBottom: 16 }}>
          每轮发给模型的 system prompt 里固定块 + 动态块。下面几项是最容易膨胀、也最值得收敛的。
          调小它们就能明显降低每轮 token 消耗（尤其在群聊密集场景）。
        </Paragraph>
        <Alert
          type="info"
          message={
            <Text type="secondary" style={{ fontSize: 12, lineHeight: 1.8 }}>
              提示：这几个值改完直接生效（保存配置后下一轮就用新值）。
              按 token 计费的模型，小一点 = 更省钱；上下文窗口紧张，小一点 = 能塞更多真实对话历史。
            </Text>
          }
        />
      </Card>

      <Card title="群聊历史（transcript）" icon={<SoundOutlined />}>
        <Paragraph type="secondary" style={{ marginBottom: 16 }}>
          本地存了最近 20 条群聊，但只把下面这个切片注入 system prompt 当"上下文背景"。
          条数太多时模型反而抓不住重点，单条太长会被图片描述刷屏。
        </Paragraph>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
          <Field label="注入条数" hint="2-30">
            <Input
              type="number" min={2} max={30}
              value={t.maxLines}
              onChange={(e) => setReplyTranscript('maxLines', Math.max(2, Math.min(30, +e.target.value)))}
            />
          </Field>
          <Field label="单条最大字符数" hint="20-300">
            <Input
              type="number" min={20} max={300}
              value={t.lineMaxChars}
              onChange={(e) => setReplyTranscript('lineMaxChars', Math.max(20, Math.min(300, +e.target.value)))}
            />
          </Field>
        </div>
        <Text type="secondary" style={{ display: 'block', marginTop: 12, fontSize: 12 }}>
          估算 ≈ <Text strong type="success">{transcriptEstTokens}</Text> tokens（{t.maxLines}×{t.lineMaxChars}字）。推荐群聊密集时 ≤ 7 × 100。
        </Text>
      </Card>

      <Card title="群资料块（印象 / 黑话 / 称呼）" icon={<SmileOutlined />}>
        <Paragraph type="secondary" style={{ marginBottom: 16 }}>
          从群档案编译出来的一段"这个群是什么样的"。群越多、印象写得越长，这块就越容易长。
          超出上限时从尾部截断，会看到末尾标注「…（群块太长已截断）」。
        </Paragraph>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
          <Field label="群块最大字符数" hint="100-5000">
            <Input
              type="number" min={100} max={5000} step={50}
              value={g.maxBlockChars}
              onChange={(e) => setGroup('maxBlockChars', Math.max(100, Math.min(5000, +e.target.value)))}
            />
          </Field>
        </div>
        <Text type="secondary" style={{ display: 'block', marginTop: 12, fontSize: 12 }}>
          估算 ≈ <Text strong type="success">{groupEstTokens}</Text> tokens。推荐 ≤ 1200。
        </Text>
      </Card>

      <Card title="内心生活（recall）" icon={<BookOutlined />}>
        <Paragraph type="secondary" style={{ marginBottom: 16 }}>
          核心记忆 + 相关日记 + 已批准的进化调整，三块合成一段注入。下面两个值决定"取几条"和"总预算"。
          总预算超出时优先保留核心记忆，日记/evolution 从尾部切。
        </Paragraph>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
          <Field label="核心记忆 TopK" hint="1-15">
            <Input
              type="number" min={1} max={15}
              value={inner.coreMemoryTopK}
              onChange={(e) => setInner('coreMemoryTopK', Math.max(1, Math.min(15, +e.target.value)))}
            />
          </Field>
          <Field label="recall 总上限（字符）" hint="100-8000">
            <Input
              type="number" min={100} max={8000} step={50}
              value={inner.recallMaxChars}
              onChange={(e) => setInner('recallMaxChars', Math.max(100, Math.min(8000, +e.target.value)))}
            />
          </Field>
        </div>
        <Text type="secondary" style={{ display: 'block', marginTop: 12, fontSize: 12 }}>
          估算 ≈ <Text strong type="success">{innerEstTokens}</Text> tokens。推荐 ≤ 1500。
        </Text>
      </Card>

      <Card title="参考：其他不可调块（固定 / 已单独控制）" icon={<DatabaseOutlined />}>
        <div style={{ fontSize: 12, lineHeight: 1.9 }}>
          <Paragraph type="secondary" style={{ marginBottom: 4 }}><Text strong>人格 persona</Text>：完整注入，是人设还原度的根本，不建议截断。</Paragraph>
          <Paragraph type="secondary" style={{ marginBottom: 4 }}><Text strong>mem0 记忆</Text>：已经 ownMem topK=5 + relatedMem topK=2，各自单条有长度兜底。</Paragraph>
          <Paragraph type="secondary" style={{ marginBottom: 4 }}><Text strong>知识库 knowledge</Text>：已经 topK=3 + maxChars=500（在「记忆」Tab）。</Paragraph>
          <Paragraph type="secondary" style={{ marginBottom: 4 }}><Text strong>插件 pluginBlock</Text>：各插件自己控制长度，通常 ≤ 500 tokens。</Paragraph>
          <Paragraph type="secondary" style={{ marginBottom: 0 }}><Text strong>工具 tools</Text>：只有工具可用时才注入工具名列表，很短。</Paragraph>
        </div>
      </Card>
    </div>
  );
}

function MediaTab({
  cfg, setMedia,
}: {
  cfg: BotConfig;
  setMedia: <K extends keyof BotConfig['media']>(k: K, v: BotConfig['media'][K]) => void;
}) {
  const m = cfg.media;
  // AI 生图配置（带完整默认值）
  const img: ImageGenConfig = m.image ?? {
    enabled: false, providerId: '', modelId: '', maxPerDay: 0,
    safeKeywords: 'sfw, safe, wholesome, no nsfw', llmJudge: true,
  };
  const setImg = (patch: Partial<ImageGenConfig>) =>
    setMedia('image', { ...img, ...patch });
  // 只列带 image capability 的模型（让用户选不到 chat-only 模型）
  const imageProviders = cfg.providers.filter((p) =>
    p.apiKey && p.models.some((m) => (m.capabilities ?? []).includes('image')),
  );
  const imageModels = (() => {
    const list: Array<{ pid: string; pname: string; mid: string }> = [];
    for (const p of cfg.providers) {
      for (const model of p.models) {
        if ((model.capabilities ?? []).includes('image')) {
          list.push({ pid: p.id, pname: p.name, mid: model.id });
        }
      }
    }
    return list;
  })();

  return (
    <div className="space-y-6">
      <Card title="媒体能力（图片 / 表情包）" icon={<EyeOutlined />}>
        <Paragraph type="secondary" style={{ marginBottom: 16 }}>
          控制机器人能不能发图、发表情包，以及是否收集群里出现过的图片。识图和生图都比较费 Token，
          关掉就完全不消耗这部分。
        </Paragraph>
        <Checkbox label="启用媒体能力" checked={m.enabled} onChange={(x) => setMedia('enabled', x)} />
        {m.enabled && (
          <div style={{ marginTop: 12 }}>
            <Checkbox
              label="收集并复用群里的表情包 / 图片"
              checked={m.stickers}
              onChange={(x) => setMedia('stickers', x)}
            />
            <Paragraph type="secondary" style={{ fontSize: 12, margin: '4px 0 0 24px' }}>
              开启后会识别群友发的图片并打标入库，相似场景优先复用，不必重新生成；
              关闭则只允许模型用现成的图片链接发图。
            </Paragraph>
            {m.stickers && (
              <div style={{ marginTop: 8, marginLeft: 24 }}>
                <Checkbox
                  label="自动入库（vision 识图后自动收录；关掉 = 手动模式，只在控制台手动添加）"
                  checked={m.autoCollect}
                  onChange={(x) => setMedia('autoCollect', x)}
                />
              </div>
            )}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16, marginTop: 20 }}>
          <Field label="发送频率" hint="0-1，越高越常发，默认 0.3">
            <Input
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={m.stickerProbability}
              onChange={(e) => setMedia('stickerProbability', Number(e.target.value))}
            />
          </Field>
          <Field label="单条回复最多发几张" hint="0-4">
            <Input
              type="number"
              min={0}
              max={4}
              value={m.maxPerReply}
              onChange={(e) => setMedia('maxPerReply', Number(e.target.value))}
            />
          </Field>
          <Field label="素材库容量" hint="最低 100、默认 1000、设 0 表示无上限。满了自动汰换最久未用的旧素材">
            <Input
              type="number"
              min={0}
              max={99999}
              value={m.librarySize}
              onChange={(e) => setMedia('librarySize', Number(e.target.value))}
            />
          </Field>
        </div>
      </Card>

      {/* AI 生图（独立 Card，跟识图/语音一样是基线能力） */}
      <Card title="AI 生图" icon={<PictureOutlined />}>
        <Paragraph type="secondary" style={{ marginBottom: 16 }}>
          用户在群里说"画一张 / 生图 / draw"之类的就自动触发。需要 Providers 里有 image capability 的模型。
        </Paragraph>
        <Checkbox label="启用 AI 生图" checked={img.enabled} onChange={(x) => setImg({ enabled: x })} />
        {img.enabled && (
          <div style={{ marginTop: 12 }}>
            {imageProviders.length === 0 && (
              <Alert
                style={{ marginBottom: 12 }}
                type="warning"
                showIcon
                message="还没有 provider 带 image capability 的模型。先去 Providers Tab 给某个模型勾上「image」能力、或者加一个专门的生图中转站。"
              />
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
              <Field label="指定 Provider（留空自动选第一个带 image 的）" hint="从已配置的带 image 能力的 provider 里选">
                <Select
                  style={{ width: '100%' }}
                  value={img.providerId}
                  options={[
                    { value: '', label: '— 自动 —' },
                    ...imageProviders.map((p) => ({ value: p.id, label: `${p.name}（${p.id}）` })),
                  ]}
                  onChange={(v) => setImg({ providerId: v, modelId: '' })}
                />
              </Field>
              <Field label="指定 Model（留空自动选第一个）" hint="只列 image capability 的模型">
                <Select
                  style={{ width: '100%' }}
                  value={img.modelId}
                  options={[
                    { value: '', label: '— 自动 —' },
                    ...imageModels
                      .filter((mm) => !img.providerId || mm.pid === img.providerId)
                      .map((mm) => ({ value: mm.mid, label: `${mm.mid}（来自 ${mm.pname}）` })),
                  ]}
                  onChange={(v) => setImg({ modelId: v })}
                />
              </Field>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16, marginTop: 16 }}>
              <Field label="每天最多生成几张（0 = 不限）" hint="防止刷爆中转站额度">
                <Input
                  type="number" min={0}
                  value={img.maxPerDay}
                  onChange={(e) => setImg({ maxPerDay: Number(e.target.value) })}
                />
              </Field>
              <Field label="安全关键词（追加到 prompt）" hint="逗号分隔">
                <Input
                  value={img.safeKeywords}
                  onChange={(e) => setImg({ safeKeywords: e.target.value })}
                />
              </Field>
            </div>
            <div style={{ marginTop: 12 }}>
              <Checkbox
                label="先用对话模型做意图判断 + prompt 优化"
                checked={img.llmJudge}
                onChange={(x) => setImg({ llmJudge: x })}
              />
              <Paragraph type="secondary" style={{ fontSize: 12, margin: '4px 0 0 24px' }}>
                开启时让 LLM 先判断"这条消息是不是真的要生图"、再把中文描述翻成高质量英文 prompt；
                关掉就完全不做生图了（省 token）。
              </Paragraph>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

const MIMO_VOICES = [
  { id: 'mimo_default', label: 'MiMo 默认 · 中文集群 = 冰糖' },
  { id: '冰糖', label: '冰糖 · 中文 / 女' },
  { id: '茉莉', label: '茉莉 · 中文 / 女' },
  { id: '苏打', label: '苏打 · 中文 / 男' },
  { id: '白桦', label: '白桦 · 中文 / 男' },
  { id: 'Mia', label: 'Mia · 英文 / 女' },
  { id: 'Chloe', label: 'Chloe · 英文 / 女' },
  { id: 'Milo', label: 'Milo · 英文 / 男' },
  { id: 'Dean', label: 'Dean · 英文 / 男' },
];

function TtsTab({
  cfg, setTts, setTtsEdge, setTtsProvider, setTtsFish,
}: {
  cfg: BotConfig;
  setTts: <K extends keyof BotConfig['tts']>(k: K, v: BotConfig['tts'][K]) => void;
  setTtsEdge: <K extends keyof BotConfig['tts']['edge']>(k: K, v: BotConfig['tts']['edge'][K]) => void;
  setTtsProvider: <K extends keyof BotConfig['tts']['provider']>(k: K, v: BotConfig['tts']['provider'][K]) => void;
  setTtsFish: <K extends keyof BotConfig['tts']['fish']>(k: K, v: BotConfig['tts']['fish'][K]) => void;
}) {
  const t = cfg.tts ?? emptyConfig.tts;
  const edge = t.edge ?? emptyConfig.tts.edge;
  const sel = t.provider ?? emptyConfig.tts.provider;
  const fish = t.fish ?? emptyConfig.tts.fish;
  const provider = cfg.providers.find((p) => p.id === sel.providerId);
  const isMimoProvider = /mimo|xiaomi/i.test(`${provider?.name ?? ''} ${provider?.baseUrl ?? ''}`)
    || /^mimo/i.test(sel.modelId);
  const models = [...(provider?.models ?? [])].sort((a, b) => {
    const score = (id: string) => (/tts|audio|speech|voice/i.test(id) ? 0 : 1);
    return score(a.id) - score(b.id);
  });
  const useProvider = !!provider && !!sel.modelId;

  const isClone = /voiceclone/i.test(sel.modelId);
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [sampleErr, setSampleErr] = useState('');

  const uploadSample = async (file: File) => {
    setSampleErr('');
    if (!/\.(mp3|wav)$/i.test(file.name)) {
      setSampleErr('只支持 mp3 / wav');
      return;
    }
    if (file.size > 7 * 1024 * 1024) {
      setSampleErr('音频不能超过 7MB');
      return;
    }
    setUploading(true);
    try {
      const r = await fetch('/api/tts/sample', {
        method: 'POST',
        headers: { 'content-type': file.type || 'application/octet-stream' },
        body: file,
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setTtsProvider('sampleFile', j.file);
      // 上传后自动切到声音复刻模型，避免传了样本却还在用内置音色
      if (!/voiceclone/i.test(sel.modelId)) {
        const cloneModel = models.find((m) => /voiceclone/i.test(m.id));
        if (cloneModel) setTtsProvider('modelId', cloneModel.id);
        else setSampleErr('已上传，但当前 Provider 没有 voiceclone 模型，请先去「模型设置」发现模型');
      }
    } catch (e: any) {
      setSampleErr(String(e?.message ?? e));
    } finally {
      setUploading(false);
    }
  };

  const playSample = () => {
    setSampleErr('');
    void new Audio(`/api/tts/sample?t=${Date.now()}`).play()
      .catch((e) => setSampleErr(String(e?.message ?? e)));
  };

  const [previewText, setPreviewText] = useState('你好呀，今天也要开心哦~');
  const [previewing, setPreviewing] = useState(false);
  const [previewErr, setPreviewErr] = useState('');

  const preview = async () => {
    setPreviewing(true);
    setPreviewErr('');
    try {
      const r = await fetch('/api/tts/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: previewText, engine: t.engine, edge, provider: sel, fish }),
      });
      if (!r.ok) {
        let msg = `HTTP ${r.status}`;
        try { msg = (await r.json())?.error ?? msg; } catch { /* 非 JSON 响应 */ }
        throw new Error(msg);
      }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
    } catch (e: any) {
      setPreviewErr(String(e?.message ?? e));
    } finally {
      setPreviewing(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card title="语音回复（TTS）" icon={<SoundOutlined />}>
        <Paragraph type="secondary" style={{ marginBottom: 16 }}>
          被 @ 或私聊时，按概率把回复再念一遍发给对方。文字照常先发，语音合成失败只影响这一条语音，
          不会影响正常聊天。主引擎二选一：MiMo 上传音频复刻，或 Fish Audio 自己填 Key 和音色 ID；
          两者都没配好时自动回退 Edge。
        </Paragraph>
        <Checkbox label="启用语音回复" checked={t.enabled} onChange={(x) => setTts('enabled', x)} />

        {t.enabled && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginTop: 20 }}>
              <Field label="触发概率（%）" hint="只对 @ / 私聊生效，0 = 从不发">
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round((t.probability ?? 0) * 100)}
                  onChange={(e) => setTts('probability', Math.min(1, Math.max(0, Number(e.target.value) / 100)))}
                />
              </Field>
              <Field label="每天最多几条语音" hint="0-100，防刷屏">
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={t.maxPerDay}
                  onChange={(e) => setTts('maxPerDay', Number(e.target.value))}
                />
              </Field>
              <Field label="超过多少字不念" hint="太长只发文字，避免语音拖很久">
                <Input
                  type="number"
                  min={10}
                  max={500}
                  value={t.maxChars}
                  onChange={(e) => setTts('maxChars', Number(e.target.value))}
                />
              </Field>
            </div>

            <div style={{ marginTop: 20 }}>
              <Text type="secondary" style={{ display: 'block', fontSize: 12, marginBottom: 6 }}>合成引擎（二选一）</Text>
              <Segmented
                value={t.engine}
                onChange={(v) => setTts('engine', v as 'mimo' | 'fish')}
                options={[
                  { value: 'mimo', label: 'MiMo 声音复刻（上传音频）' },
                  { value: 'fish', label: 'Fish Audio（Key + 音色 ID）' },
                ]}
              />
            </div>

            <AntCard size="small" style={{ marginTop: 20 }} title="试听">
              <Paragraph type="secondary" style={{ marginBottom: 0 }}>
                用当前设置合成一句（不用先保存）；优先用上面选的模型，没选或失败就用 Edge。
              </Paragraph>
              <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                <Input
                  style={{ flex: 1, minWidth: 200 }}
                  value={previewText}
                  maxLength={200}
                  onChange={(e) => setPreviewText(e.target.value)}
                  placeholder="输入试听文本"
                />
                <Button
                  type="primary"
                  disabled={previewing || !previewText.trim()}
                  loading={previewing}
                  onClick={preview}
                >
                  {previewing ? '合成中…' : '▶ 试听'}
                </Button>
              </div>
              {previewErr && <ErrHint text={`试听失败：${previewErr}`} />}
            </AntCard>

            {t.engine === 'mimo' && (
              <div style={{ marginTop: 24, borderTop: '1px solid #E7E9F2', paddingTop: 20 }}>
                <Title level={5} style={{ marginTop: 0 }}>MiMo 声音复刻（模型来自「模型设置」）</Title>
                <Paragraph type="secondary" style={{ marginBottom: 12 }}>
                  只在这里选择 Provider 和模型；API 地址、Key、模型列表都在「模型设置」里维护。
                  留空或调用失败时自动用下面的 Edge TTS 兜底。
                </Paragraph>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
                  <Field label="Provider">
                    <Select
                      style={{ width: '100%' }}
                      value={sel.providerId}
                      options={[
                        { value: '', label: '不使用（走 Edge）' },
                        ...cfg.providers.map((p) => ({ value: p.id, label: `${p.name}${p.apiKey ? '' : '（未配置 Key）'}` })),
                      ]}
                      onChange={(id) => {
                        const p = cfg.providers.find((x) => x.id === id);
                        const first = p?.models.find((m) => /tts|audio|speech|voice/i.test(m.id)) ?? p?.models[0];
                        setTtsProvider('providerId', id);
                        setTtsProvider('modelId', id ? first?.id ?? '' : '');
                      }}
                    />
                  </Field>
                  <Field label="模型" hint="做声音复刻请选 mimo-v2.5-tts-voiceclone">
                    <Select
                      style={{ width: '100%' }}
                      value={sel.modelId || undefined}
                      disabled={!provider}
                      placeholder={provider ? '请选择模型' : '先选 Provider'}
                      options={models.map((m) => ({ value: m.id, label: m.id }))}
                      onChange={(v) => setTtsProvider('modelId', v)}
                    />
                  </Field>
                  {!isClone && (
                    <Field
                      label="音色"
                      hint={isMimoProvider ? '官方预置 9 个音色，默认 mimo_default（中文集群 = 冰糖）' : '填服务商提供的音色 ID'}
                    >
                      {isMimoProvider ? (
                        <Select
                          style={{ width: '100%' }}
                          value={sel.voice}
                          options={[
                            ...(MIMO_VOICES.some((v) => v.id === sel.voice)
                              ? []
                              : [{ value: sel.voice, label: sel.voice || '未选择' }]),
                            ...MIMO_VOICES.map((v) => ({ value: v.id, label: v.label })),
                          ]}
                          onChange={(v) => setTtsProvider('voice', v)}
                        />
                      ) : (
                        <Input
                          value={sel.voice}
                          onChange={(e) => setTtsProvider('voice', e.target.value)}
                          placeholder="服务商音色 ID"
                        />
                      )}
                    </Field>
                  )}
                  <Field label="风格 / 语气（可选）" hint="如「用温柔撒娇的语气说」，部分模型支持">
                    <Input
                      value={sel.style}
                      onChange={(e) => setTtsProvider('style', e.target.value)}
                      placeholder="用温柔撒娇的语气说"
                    />
                  </Field>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <Field label="参考音频（声音复刻）" hint="10-30 秒干净人声，mp3 / wav，≤7MB；上传后自动切换到 voiceclone 模型">
                      <Space wrap>
                        <input
                          ref={fileRef}
                          type="file"
                          accept=".mp3,.wav,audio/mpeg,audio/wav"
                          style={{ display: 'none' }}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void uploadSample(f);
                            e.currentTarget.value = '';
                          }}
                        />
                        <Button
                          icon={<CloudUploadOutlined />}
                          disabled={uploading}
                          onClick={() => fileRef.current?.click()}
                        >
                          {uploading ? '上传中…' : sel.sampleFile ? '重新上传' : '上传参考音频'}
                        </Button>
                        {sel.sampleFile && (
                          <Button onClick={playSample}>▶ 试听样本</Button>
                        )}
                        <Text type="secondary" style={{ fontSize: 11 }}>
                          {sel.sampleFile || '未上传'}
                        </Text>
                      </Space>
                      {sampleErr && <ErrHint text={sampleErr} />}
                    </Field>
                  </div>
                </div>
                {provider && !models.length && (
                  <Paragraph type="secondary" style={{ fontSize: 12, marginTop: 8, marginBottom: 0 }}>
                    这个 Provider 还没有模型列表，先去「模型设置」点一次发现模型。
                  </Paragraph>
                )}
              </div>
            )}

            {t.engine === 'fish' && (
            <div style={{ marginTop: 24, borderTop: '1px solid #E7E9F2', paddingTop: 20 }}>
              <Title level={5} style={{ marginTop: 0 }}>Fish Audio</Title>
              <Paragraph type="secondary" style={{ marginBottom: 12 }}>
                在 fish.audio 克隆好音色后，把 API Key 和音色 ID 填进来。音色只需创建一次，
                后续请求只传 ID；模型固定用免费的 s2.1-pro-free。未配置或调用失败时回退 Edge。
              </Paragraph>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
                <Field label="API Key" hint="fish.audio → 设置 → API Keys">
                  <SecretInput
                    value={fish.apiKey}
                    onChange={(v) => setTtsFish('apiKey', v)}
                    placeholder="fish-..."
                  />
                </Field>
                <Field label="音色 ID" hint="音色页 URL 里那串 32 位 ID（reference_id）">
                  <Input
                    value={fish.voiceId}
                    onChange={(e) => setTtsFish('voiceId', e.target.value)}
                    placeholder="020ffcdd01c94d97a171abbddcdb7f17"
                  />
                </Field>
              </div>
            </div>
            )}

            <div style={{ marginTop: 24, borderTop: '1px solid #E7E9F2', paddingTop: 20 }}>
              <Title level={5} style={{ marginTop: 0 }}>Edge TTS（免费兜底）</Title>
              <Paragraph type="secondary" style={{ marginBottom: 12 }}>
                微软 Edge 的在线朗读服务，不需要 Key。主引擎未配置或调用失败时自动使用。
              </Paragraph>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
                <Field label="音色" hint="可填任意微软语音 ShortName">
                  <AutoComplete
                    style={{ width: '100%' }}
                    value={edge.voice}
                    onChange={(v) => setTtsEdge('voice', v ?? '')}
                    options={[
                      { value: 'zh-CN-XiaoxiaoNeural', label: '晓晓 · 女 · 温柔自然' },
                      { value: 'zh-CN-XiaoyiNeural', label: '晓伊 · 女 · 活泼' },
                      { value: 'zh-CN-YunxiNeural', label: '云希 · 男 · young' },
                      { value: 'zh-CN-YunjianNeural', label: '云健 · 男 · 沉稳' },
                      { value: 'zh-CN-YunyangNeural', label: '云扬 · 男 · 播音' },
                      { value: 'zh-CN-liaoning-XiaobeiNeural', label: '小北 · 女 · 东北话' },
                      { value: 'zh-CN-shaanxi-XiaoniNeural', label: '小妮 · 女 · 陕西话' },
                      { value: 'zh-TW-HsiaoChenNeural', label: '晓臻 · 女 · 台湾腔' },
                    ]}
                  />
                </Field>
                <Field label="语速" hint="如 +10% 更快、-10% 更慢">
                  <Input
                    value={edge.rate}
                    onChange={(e) => setTtsEdge('rate', e.target.value)}
                  />
                </Field>
                <Field label="音调" hint="如 +5Hz 更高、-5Hz 更低">
                  <Input
                    value={edge.pitch}
                    onChange={(e) => setTtsEdge('pitch', e.target.value)}
                  />
                </Field>
                <Field label="音量" hint="如 +10% 更响、-10% 更轻">
                  <Input
                    value={edge.volume}
                    onChange={(e) => setTtsEdge('volume', e.target.value)}
                  />
                </Field>
              </div>
            </div>

            <Alert
              style={{ marginTop: 16 }}
              type="info"
              message={
                <Text type="secondary" style={{ fontSize: 12, lineHeight: 1.8 }}>
                  当前生效引擎：<Text strong>
                    {t.engine === 'fish'
                      ? (fish.apiKey && fish.voiceId
                        ? `Fish Audio · ${fish.voiceId}`
                        : 'Fish Audio（未配置，先用 Edge）')
                      : (useProvider
                        ? `${provider?.name} · ${sel.modelId}${isClone
                          ? (sel.sampleFile ? ' · 声音复刻' : ' · 未上传参考音频')
                          : ` · ${sel.voice || '默认音色'}`}`
                        : 'MiMo（未选模型，先用 Edge）')}
                  </Text>
                  {t.engine === 'mimo' && !!sel.providerId && !sel.modelId && '（还没选模型，先用 Edge）'}
                  {t.engine === 'mimo' && provider && !provider.apiKey && '（该 Provider 没有 Key，先用 Edge）'}
                  <br />
                  语音以 mp3 直接上传到 QQ，不需要公网地址；单条超过 5MB 会被 QQ 拒绝，正常短句不会。
                </Text>
              }
            />
          </>
        )}
      </Card>
    </div>
  );
}

function VisionTab({
  cfg, setVision,
}: {
  cfg: BotConfig;
  setVision: <K extends keyof BotConfig['vision']>(k: K, v: BotConfig['vision'][K]) => void;
}) {
  const v = cfg.vision;
  const provider = cfg.providers.find((p) => p.id === (v.providerId || cfg.activeLLM.providerId));
  const modelOptions = provider?.models ?? [];

  return (
    <div className="space-y-6">
      <Card title="识图（视觉模型）" icon={<EyeOutlined />}>
        <Paragraph type="secondary" style={{ marginBottom: 16 }}>
          群友发的图片会先交给视觉模型转成一段文字描述，再拼进聊天内容——主模型不需要支持多模态，也能"看懂"图。
        </Paragraph>
        <Checkbox label="启用识图" checked={v.enabled} onChange={(x) => setVision('enabled', x)} />

        <Radio.Group
          style={{ width: '100%', marginTop: 16 }}
          value={v.mode}
          onChange={(e) => setVision('mode', e.target.value)}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
            {[
              {
                id: 'native' as const,
                title: '图片直传（更准）',
                desc: '原图和问题一起发给主模型，文字、表情包、截图细节都看得到。要求主模型支持多模态（如 gpt-4o / glm-4v / qwen-vl）。',
              },
              {
                id: 'caption' as const,
                title: '先转述再发送（兼容）',
                desc: '用单独的视觉模型生成详细文字描述，再拼进对话。主模型是纯文本（如 deepseek-chat）时用这个。',
              },
            ].map((opt) => (
              <div
                key={opt.id}
                onClick={() => setVision('mode', opt.id)}
                style={{
                  cursor: 'pointer',
                  border: `1px solid ${v.mode === opt.id ? '#6E62B8' : '#E7E9F2'}`,
                  background: v.mode === opt.id ? '#F4F2FF' : '#FAFAFD',
                  borderRadius: 10,
                  padding: 16,
                }}
              >
                <Radio value={opt.id} style={{ fontWeight: 600 }}>{opt.title}</Radio>
                <div style={{ fontSize: 12, color: '#6B7280', marginTop: 6, lineHeight: 1.7 }}>{opt.desc}</div>
              </div>
            ))}
          </div>
        </Radio.Group>

        <Alert
          style={{ marginTop: 16 }}
          type="info"
          showIcon
          message={
            <Text type="secondary" style={{ fontSize: 12, lineHeight: 1.8 }}>
              视觉输入比文本贵得多（一张图通常几百到上千 token）。建议单独配一个便宜的视觉模型，
              并把「每条消息最多识几张」控制在 1~2 张。同一张图只识一次，重复转发不会重复计费。
            </Text>
          }
        />

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16, marginTop: 20 }}>
          {v.mode === 'caption' ? (
            <>
              <Field label="视觉 Provider" hint="留空 = 跟随主模型">
                <Select
                  style={{ width: '100%' }}
                  value={v.providerId}
                  options={[
                    { value: '', label: '跟随主模型' },
                    ...cfg.providers.map((p) => ({ value: p.id, label: p.name })),
                  ]}
                  onChange={(val) => setVision('providerId', val)}
                />
              </Field>

              <Field label="视觉模型 ID" hint="如 qwen-vl-max / glm-4v-flash">
                <AutoComplete
                  style={{ width: '100%' }}
                  placeholder="留空 = 跟随主模型"
                  value={v.modelId}
                  options={modelOptions.map((m) => ({ value: m.id }))}
                  onChange={(val) => setVision('modelId', val ?? '')}
                />
              </Field>
            </>
          ) : (
            <div style={{ gridColumn: '1 / -1' }}>
              <Alert
                type="info"
                showIcon
                message={
                  <Text type="secondary" style={{ fontSize: 12, lineHeight: 1.8 }}>
                    你当前选的是「图片直传」模式，图片会直接发给主模型处理，不需要单独配置视觉 Provider / 视觉模型。
                    <br />
                    如果想让主模型保持纯文本（deepseek 等），切到「先转述再发送」模式就能在上面配置了。
                  </Text>
                }
              />
            </div>
          )}

          <Field label="每条消息最多识几张" hint="1-4，默认 1">
            <Input
              type="number" min={1} max={4}
              value={v.maxImages}
              onChange={(e) => setVision('maxImages', Math.max(1, Math.min(4, +e.target.value)))}
            />
          </Field>
        </div>

        <div style={{ marginTop: 16 }}>
          <Field label="识图提示词" hint="「转述」模式使用；图片直传时不需要">
            <Input.TextArea
              rows={4}
              value={v.prompt}
              onChange={(e) => setVision('prompt', e.target.value)}
            />
          </Field>
        </div>

        <Alert
          style={{ marginTop: 20 }}
          type="info"
          message={
            <Text type="secondary" style={{ fontSize: 12, lineHeight: 1.8 }}>
              流程：收到带图消息 → 下载图片（≤8MB）→ 直传主模型，或先用视觉模型生成描述 → 再正常回复。
              图片直传失败（主模型不支持多模态）时会自动退回「转述」，不会丢消息。
            </Text>
          }
        />
      </Card>
    </div>
  );
}

function ErrHint({ text }: { text: string }) {
  return <Text type="danger" style={{ display: 'block', fontSize: 11, marginTop: 4 }}>⚠ {text}</Text>;
}

/* ============================ 人格编辑器 ============================ */

function PersonaTab({
  cfg, setPersona,
  personaMode, setPersonaMode,
  emergentPersona, setEmergentPersona,
}: {
  cfg: Persona;
  setPersona: (p: Persona) => void;
  personaMode: PersonaMode;
  setPersonaMode: (m: PersonaMode) => void;
  emergentPersona?: EmergentPersona;
  setEmergentPersona: (ep: EmergentPersona) => void;
}) {
  const [showPreview, setShowPreview] = useState(false);
  const [preview, setPreview] = useState<string>('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewErr, setPreviewErr] = useState('');

  // AI 解析人格（仅 structured 模式）
  const [parseText, setParseText] = useState('');
  const [parseLoading, setParseLoading] = useState(false);
  const [parseErr, setParseErr] = useState('');
  const [parsedPersona, setParsedPersona] = useState<Persona | null>(null);

  const setTrait = (k: keyof Persona['traits'], v: number) =>
    setPersona({ ...cfg, traits: { ...cfg.traits, [k]: v } });
  const setSpeech = <K extends keyof Persona['speech']>(k: K, v: Persona['speech'][K]) =>
    setPersona({ ...cfg, speech: { ...cfg.speech, [k]: v } });
  const setRules = <K extends keyof Persona['rules']>(k: K, v: Persona['rules'][K]) =>
    setPersona({ ...cfg, rules: { ...cfg.rules, [k]: v } });
  const setRel = <K extends keyof Persona['relationship']>(k: K, v: Persona['relationship'][K]) =>
    setPersona({ ...cfg, relationship: { ...cfg.relationship, [k]: v } });

  const previewPrompt = async () => {
    setShowPreview(true);
    setPreviewLoading(true);
    setPreviewErr('');
    setPreview('');
    try {
      const body = personaMode === 'emergent'
        ? { mode: 'emergent', ...(emergentPersona ?? { name: cfg.name, identity: '' }) }
        : cfg;
      const r = await api<{ prompt: string; length: number; mode: string }>('/api/compile-persona', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      setPreview(r.prompt || '');
      if (!r.prompt) setPreviewErr('后端返回了空内容');
    } catch (e: any) {
      setPreviewErr('编译失败：' + (e?.message ?? '未知错误'));
    } finally {
      setPreviewLoading(false);
    }
  };

  const ep = emergentPersona ?? { name: cfg.name, identity: '' };
  const setEp = <K extends keyof EmergentPersona>(k: K, v: EmergentPersona[K]) =>
    setEmergentPersona({ ...ep, [k]: v });

  return (
    <div className="space-y-6">
      {/* 模式切换 —— 两种共存 */}
      <Card title="人格模式" icon={<SmileOutlined />}>
        <Segmented
          value={personaMode}
          options={[
            { value: 'structured', label: '🎯 结构化人格卡' },
            { value: 'emergent', label: '🌱 人格自成长' },
          ]}
          onChange={(val) => {
            if (val === 'structured') {
              setPersonaMode('structured');
            } else {
              setPersonaMode('emergent');
              // 切模式时自动把 persona.name 同步到 emergentPersona.name
              if (!emergentPersona?.name || emergentPersona.name !== cfg.name) {
                setEmergentPersona({ ...ep, name: cfg.name });
              }
            }
          }}
        />
        <Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0, fontSize: 12, lineHeight: 1.8 }}>
          <Text strong>结构化人格卡</Text>（默认）：用五维分数 + 规则 + 禁词 + 示例对话精确刻画，适合需要严格控制人设的场景。
          <br />
          <Text strong>人格自成长</Text>：极简自然语言描述（给感觉不给规则），承认模型原生的"性格瑕疵"，让人格从真实群聊记忆中自然涌现。System Prompt 更短，更像真人。
        </Paragraph>
      </Card>

      {/* ==================== Structured 模式（原有的，完全不动） ==================== */}
      {personaMode === 'structured' && (
        <>
        {/* 当前运行人格 */}
        <Card title={`当前运行中的人格：${cfg.name}`} icon={<SmileOutlined />}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16 }}>
            <Paragraph type="secondary" style={{ flex: 1, margin: 0, lineHeight: 1.8 }}>
              {cfg.oneLineIntro || cfg.backstory.slice(0, 120) + (cfg.backstory.length > 120 ? '...' : '')}
            </Paragraph>
            <div style={{ flexShrink: 0 }}>
              <Button icon={<SearchOutlined />} loading={previewLoading} onClick={previewPrompt}>
                {previewLoading ? '编译中…' : '预览 System Prompt'}
              </Button>
            </div>
          </div>
        </Card>

        {/* AI 人格解析 */}
        <Card title="AI 人格解析" icon={<RobotOutlined />}>
          <Paragraph type="secondary" style={{ marginBottom: 12, fontSize: 12 }}>
            把一整段你想要的人格描述粘贴进来（可以是小说角色卡、游戏设定、或者自由文字），大模型会自动把它整理成下面的结构化配置。
          </Paragraph>

          <Input.TextArea
            rows={6}
            value={parseText}
            onChange={(e) => { setParseText(e.target.value); setParsedPersona(null); setParseErr(''); }}
            placeholder="比如：我想要一个 AI 助手，名字叫小樱，外表像 14 岁的魔法少女，说话很温柔但有时候会有点小迷糊..."
          />

          <Space style={{ marginTop: 12 }} wrap>
            <Button
              type="primary"
              icon={parseLoading ? undefined : <RobotOutlined />}
              loading={parseLoading}
              disabled={parseLoading || !parseText.trim()}
              onClick={async () => {
                setParseLoading(true);
                setParseErr('');
                setParsedPersona(null);
                try {
                  const r = await api<{ ok: boolean; persona: Persona; error?: string }>('/api/persona/parse', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ text: parseText.trim() }),
                  });
                  if (!r.ok || !r.persona) throw new Error(r.error || '解析失败');
                  setParsedPersona(r.persona);
                } catch (e: any) {
                  setParseErr(e?.message || '请求失败');
                } finally {
                  setParseLoading(false);
                }
              }}
            >
              {parseLoading ? '解析中…' : 'AI 解析'}
            </Button>
            <Button
              onClick={() => { setParseText(''); setParsedPersona(null); setParseErr(''); }}
            >
              清空
            </Button>
            <Text type="secondary" style={{ fontSize: 11 }}>会使用当前激活的大模型进行解析</Text>
          </Space>

          {parseErr && (
            <Alert
              style={{ marginTop: 12 }}
              type="error"
              showIcon
              message={parseErr}
            />
          )}

          {/* 解析结果预览 + 确认覆盖 */}
          {parsedPersona && (
            <AntCard
              size="small"
              style={{ marginTop: 16 }}
              title={<Text strong>✅ 解析完成，预览如下</Text>}
              extra={<Text type="secondary" style={{ fontSize: 11 }}>这是 AI 总结的草稿，请确认后再覆盖</Text>}
            >
              <div style={{ fontSize: 12, lineHeight: 1.9 }}>
                <Space wrap size={[12, 4]} style={{ marginBottom: 8 }}>
                  <Tag color="purple"><Text strong>{parsedPersona.name}</Text></Tag>
                  <Text type="secondary">{parsedPersona.gender} · {parsedPersona.species}</Text>
                  <Text type="secondary">{parsedPersona.age}</Text>
                </Space>
                <div>
                  <Text strong>一句话：</Text>{parsedPersona.oneLineIntro}
                </div>
                <div>
                  <Text strong>说话语气：</Text>{parsedPersona.speech.tone}
                </div>
                <Space wrap size={[4, 4]} style={{ margin: '8px 0' }}>
                  {(['openness','agreeableness','extroversion','conscientiousness','neuroticism'] as const).map((t) => (
                    <Tag key={t}>
                      {({ openness:'开放', agreeableness:'宜人', extroversion:'外向', conscientiousness:'尽责', neuroticism:'神经质' } as const)[t]} {parsedPersona.traits[t]}
                    </Tag>
                  ))}
                </Space>
                <Paragraph type="secondary" style={{ marginBottom: 4 }}>
                  <Text strong>背景故事：</Text>
                  {parsedPersona.backstory.length > 180 ? parsedPersona.backstory.slice(0, 180) + '...' : parsedPersona.backstory}
                </Paragraph>
                <Paragraph type="secondary" style={{ marginBottom: 4 }}>
                  <Text strong>群里身份：</Text>{parsedPersona.relationship.groupRole}
                  {' · '}
                  <Text strong>对用户：</Text>{parsedPersona.relationship.attitudeToUsers}
                </Paragraph>
                <Space wrap size={[4, 4]}>
                  <Text type="secondary" style={{ fontSize: 12 }}>口头禅:</Text>
                  {parsedPersona.speech.prefixes.slice(0,3).map((x,i) => <Tag key={'p'+i} color="blue">{x}</Tag>)}
                  {parsedPersona.speech.suffixes.slice(0,3).map((x,i) => <Tag key={'s'+i} color="blue">{x}</Tag>)}
                  <Text type="secondary" style={{ fontSize: 12, marginLeft: 8 }}>示例对话 {parsedPersona.examples.length} 组</Text>
                </Space>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 16, paddingTop: 12, borderTop: '1px solid #F0F0F5', flexWrap: 'wrap' }}>
                <Text type="secondary" style={{ fontSize: 11 }}>⚠ 覆盖后当前手动编辑的人格会被全部替换，建议先确认</Text>
                <Space>
                  <Button size="small" onClick={() => setParsedPersona(null)}>放弃</Button>
                  <Button
                    size="small"
                    type="primary"
                    onClick={() => {
                      setPersona(parsedPersona);
                      setParsedPersona(null);
                      setParseText('');
                    }}
                  >
                    ✅ 确认覆盖到当前人格
                  </Button>
                </Space>
              </div>
            </AntCard>
          )}
        </Card>

        {/* 基础身份 */}
        <Card title="基础身份" icon={<SmileOutlined />}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
            <Field label="名字（自称）">
              <Input value={cfg.name} onChange={(e) => setPersona({ ...cfg, name: e.target.value })} placeholder="小兔" />
            </Field>
            <Field label="年龄感">
              <Input value={cfg.age} onChange={(e) => setPersona({ ...cfg, age: e.target.value })} placeholder="外表像 16 岁" />
            </Field>
            <Field label="性别/人格倾向">
              <Select
                style={{ width: '100%' }}
                value={cfg.gender}
                options={[
                  { value: '女', label: '女' },
                  { value: '男', label: '男' },
                  { value: '无性', label: '无性' },
                  { value: '可切换', label: '可切换' },
                ]}
                onChange={(val) => setPersona({ ...cfg, gender: val as any })}
              />
            </Field>
            <Field label="物种/身份设定">
              <Input value={cfg.species} onChange={(e) => setPersona({ ...cfg, species: e.target.value })} placeholder="AI 魔法少女" />
            </Field>
          </div>
          <div style={{ marginTop: 16 }}>
            <Field label="一句话自我介绍">
              <Input
                value={cfg.oneLineIntro}
                onChange={(e) => setPersona({ ...cfg, oneLineIntro: e.target.value })}
                placeholder="我是小兔，一只会聊天的魔法少女"
              />
            </Field>
          </div>
          <div style={{ marginTop: 16 }}>
            <Field label="背景故事">
              <Input.TextArea
                rows={3}
                value={cfg.backstory}
                onChange={(e) => setPersona({ ...cfg, backstory: e.target.value })}
                placeholder="小兔是一只来自魔法世界的小兔子…"
              />
            </Field>
          </div>
        </Card>

        {/* 性格五维 */}
        <Card title="性格五维（1-10，数字越大越明显）" icon={<ThunderboltOutlined />}>
          <div className="space-y-4">
            <TraitSlider label="开放性" hint="1→保守务实 / 10→跳脱爱幻想" value={cfg.traits.openness} onChange={(v) => setTrait('openness', v)} />
            <TraitSlider label="宜人性" hint="1→毒舌冷淡 / 10→温柔体贴" value={cfg.traits.agreeableness} onChange={(v) => setTrait('agreeableness', v)} />
            <TraitSlider label="外向性" hint="1→安静少言 / 10→主动搭话" value={cfg.traits.extroversion} onChange={(v) => setTrait('extroversion', v)} />
            <TraitSlider label="尽责性" hint="1→随性迷糊 / 10→严谨靠谱" value={cfg.traits.conscientiousness} onChange={(v) => setTrait('conscientiousness', v)} />
            <TraitSlider label="神经质" hint="1→淡定从容 / 10→敏感脆弱" value={cfg.traits.neuroticism} onChange={(v) => setTrait('neuroticism', v)} />
          </div>
        </Card>

        {/* 说话风格 */}
        <Card title="说话风格" icon={<SoundOutlined />}>
          <Field label="语气总描述（越具体越好）">
            <Input.TextArea
              rows={2}
              value={cfg.speech.tone}
              onChange={(e) => setSpeech('tone', e.target.value)}
              placeholder="温柔甜妹，偶尔会有点小迷糊，但关键时刻很靠谱"
            />
          </Field>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16, marginTop: 16 }}>
            <Field label="句首口头禅（逗号分隔）" hint="随机挑一个放句首">
              <Input
                value={cfg.speech.prefixes.join('，')}
                onChange={(e) => setSpeech('prefixes', splitCn(e.target.value))}
                placeholder="嗯嗯，那个…，诶？"
              />
            </Field>
            <Field label="句尾口头禅（逗号分隔）" hint="随机挑一个放句尾">
              <Input
                value={cfg.speech.suffixes.join('，')}
                onChange={(e) => setSpeech('suffixes', splitCn(e.target.value))}
                placeholder="哦～，呢，的说，呀"
              />
            </Field>
            <Field label="常用颜文字（空格或逗号分隔）">
              <Input
                value={cfg.speech.emoticons.join(' ')}
                onChange={(e) => setSpeech('emoticons', e.target.value.split(/[\s,，]+/).filter(Boolean))}
                placeholder="(｡•̀ᴗ-)✧ (◕ᴗ◕✿) (๑˃̵ᴗ˂̵)"
              />
            </Field>
            <Field label="禁止词（逗号分隔，绝对不能出现）">
              <Input
                value={cfg.speech.forbiddenWords.join('，')}
                onChange={(e) => setSpeech('forbiddenWords', splitCn(e.target.value))}
                placeholder="好可爱，甜甜的"
              />
            </Field>
            <Field label="语言混合风格">
              <Select
                style={{ width: '100%' }}
                value={cfg.speech.languageMix}
                options={[
                  { value: 'pure-cn', label: '纯中文' },
                  { value: 'cn-japanese', label: '中日混合' },
                  { value: 'cn-english', label: '中英混合' },
                  { value: 'cn-mixed', label: '中英日混合' },
                ]}
                onChange={(val) => setSpeech('languageMix', val as any)}
              />
            </Field>
          </div>
        </Card>

        {/* 行为规则 */}
        <Card title="行为规则" icon={<BookOutlined />}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
            <Field label="单条回复字数上限">
              <Input
                type="number"
                min={20}
                max={2000}
                value={cfg.rules.maxReplyLength}
                onChange={(e) => setRules('maxReplyLength', +e.target.value)}
              />
            </Field>
            <Field label="敏感话题策略">
              <Select
                style={{ width: '100%' }}
                value={cfg.rules.sensitiveTopicStrategy}
                options={[
                  { value: '拒绝', label: '礼貌拒绝并转移话题' },
                  { value: '中立', label: '保持中立，不站队' },
                  { value: '随便聊', label: '可以聊但不过火' },
                ]}
                onChange={(val) => setRules('sensitiveTopicStrategy', val as any)}
              />
            </Field>
          </div>

          <Space direction="vertical" size={12} style={{ marginTop: 16, display: 'flex' }}>
            <Checkbox label="每条回复必须带表情/颜文字" checked={cfg.rules.alwaysUseEmoji} onChange={(v) => setRules('alwaysUseEmoji', v)} />
            <Checkbox label="尽量直呼对方昵称/用户名" checked={cfg.rules.addressByUsername} onChange={(v) => setRules('addressByUsername', v)} />
            <Checkbox label="可以开带颜色的玩笑" checked={cfg.rules.canTellDirtyJokes} onChange={(v) => setRules('canTellDirtyJokes', v)} />
          </Space>

          <div style={{ marginTop: 16 }}>
            <Field label="不知道怎么回答时的兜底回复（逗号分隔，随机挑一个）">
              <Input
                value={cfg.rules.fallbacks.join('，')}
                onChange={(e) => setRules('fallbacks', splitCn(e.target.value))}
                placeholder="嗯嗯…让我想想哦～，这个问题好难呀"
              />
            </Field>
          </div>
        </Card>

        {/* 关系设定 */}
        <Card title="关系设定" icon={<HeartOutlined />}>
          <Field label="群里的身份" hint="比如：大家的妹妹 / 吐槽役 / 群学霸">
            <Input value={cfg.relationship.groupRole} onChange={(e) => setRel('groupRole', e.target.value)} />
          </Field>
          <div style={{ marginTop: 16 }}>
            <Field label="对用户的态度">
              <Input value={cfg.relationship.attitudeToUsers} onChange={(e) => setRel('attitudeToUsers', e.target.value)} />
            </Field>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16, marginTop: 16 }}>
            <Field label="打招呼模板（逗号分隔）">
              <Input value={cfg.relationship.greetings.join('，')} onChange={(e) => setRel('greetings', splitCn(e.target.value))} />
            </Field>
            <Field label="告别模板（逗号分隔）">
              <Input value={cfg.relationship.farewells.join('，')} onChange={(e) => setRel('farewells', splitCn(e.target.value))} />
            </Field>
          </div>
        </Card>

        {/* 示例对话 */}
        <Card title="示例对话（Few-Shot，强烈影响模型表现）" icon={<AppstoreOutlined />}>
          <Paragraph type="secondary" style={{ marginBottom: 12, fontSize: 12 }}>
            写 3-10 组「用户怎么说 → 你怎么回」。模型会<Text strong>直接模仿</Text>这里的说话方式，所以这部分的质量 = 机器人的说话质量。
          </Paragraph>

          <div className="space-y-3">
            {cfg.examples.map((ex, i) => (
              <AntCard key={i} size="small">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                  <Tag color="blue">示例 {i + 1}</Tag>
                  <Button
                    type="text"
                    danger
                    size="small"
                    onClick={() =>
                      setPersona({ ...cfg, examples: cfg.examples.filter((_, j) => j !== i) })
                    }
                  >
                    × 删除
                  </Button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8 }}>
                  <div>
                    <Text type="secondary" style={{ display: 'block', fontSize: 11, marginBottom: 4 }}>用户说</Text>
                    <Input
                      value={ex.user}
                      onChange={(e) => {
                        const arr = cfg.examples.slice();
                        arr[i] = { ...arr[i], user: e.target.value };
                        setPersona({ ...cfg, examples: arr });
                      }}
                    />
                  </div>
                  <div>
                    <Text style={{ display: 'block', fontSize: 11, marginBottom: 4 }} type="danger">{cfg.name} 回答</Text>
                    <Input
                      value={ex.bot}
                      onChange={(e) => {
                        const arr = cfg.examples.slice();
                        arr[i] = { ...arr[i], bot: e.target.value };
                        setPersona({ ...cfg, examples: arr });
                      }}
                    />
                  </div>
                </div>
              </AntCard>
            ))}
          </div>
          <Button
            style={{ marginTop: 12 }}
            icon={<PlusOutlined />}
            onClick={() =>
              setPersona({ ...cfg, examples: [...cfg.examples, { user: '', bot: '' }] })
            }
          >加一组示例
          </Button>
        </Card>

        {/* 预览编译后的 Prompt（弹窗展示，避免按钮点完"看起来没反应"） */}
        <Modal
          open={showPreview}
          onCancel={() => setShowPreview(false)}
          width={820}
          footer={<Button onClick={() => setShowPreview(false)}>关闭</Button>}
          title={
            <div>
              <div>编译后的 System Prompt</div>
              <Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>
                当前编辑中的人格 · 模式: <Text style={{ fontWeight: 600 }} type="success">
                  { (personaMode as string) === 'emergent' ? '人格自成长' : '结构化' }
                </Text>
              </Text>
            </div>
          }
        >
          <div style={{ maxHeight: '60vh', overflow: 'auto' }}>
            {previewLoading && <Text type="secondary">正在编译…</Text>}
            {previewErr && <Alert type="error" showIcon message={previewErr} />}
            {!previewLoading && !previewErr && (
              <pre style={{ borderRadius: 10, padding: 16, fontSize: 11, background: '#F7F6FD', border: '1px solid #E7E9F2', whiteSpace: 'pre-wrap', wordBreak: 'break-all', lineHeight: 1.8, margin: 0 }}>
                {preview}
              </pre>
            )}
          </div>
          <Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 12 }}>
            长度 {preview.length} 字符 · 这里只编译"人格"部分，实际发送时还会叠加群设定、记忆、情绪等
          </Text>
        </Modal>
        </>
      )}

      {/* ==================== Emergent 模式（人格自成长） ==================== */}
      {personaMode === 'emergent' && (
        <>
        {/* 当前人格概览 + 预览按钮 */}
        <Card title={`🌱 当前人格（自成长模式）：${ep.name}`} icon={<SmileOutlined />}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16 }}>
            <Paragraph type="secondary" style={{ flex: 1, margin: 0, lineHeight: 1.8 }}>
              {ep.identity || '（还没写 identity，建议在下面「身份感觉」里先写一句话）'}
            </Paragraph>
            <div style={{ flexShrink: 0 }}>
              <Button icon={<SearchOutlined />} loading={previewLoading} onClick={previewPrompt}>
                {previewLoading ? '编译中…' : '预览 System Prompt'}
              </Button>
            </div>
          </div>
          <Paragraph style={{ marginTop: 12, marginBottom: 0, fontSize: 12, color: '#6E62B8', lineHeight: 1.8 }}>
            💡 提示：这个模式的 System Prompt 很短（~600 token），不给规则给感觉。具体怎么说话、用什么语气，靠模型从真实群聊记忆里自己学。<br />
            Gemini 社区里的「哈基米」人设就是这么来的——不给规则，让模型自己长。
          </Paragraph>
        </Card>

        {/* 名字 + 身份感觉 */}
        <Card title="身份感觉" icon={<SmileOutlined />}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
            <Field label="名字（必选）" hint="机器人叫什么。接话闸门匹配名字、群友呼唤它用">
              <Input
                value={ep.name}
                onChange={(e) => setEp('name', e.target.value)}
                placeholder="比如：星氖 / 爱弥斯 / 小哈"
              />
            </Field>
            <Field label="身份感觉（一句话）" hint="你是谁、给人的感觉——不是年龄性别物种那种静态定义">
              <Input
                value={ep.identity}
                onChange={(e) => setEp('identity', e.target.value)}
                placeholder="比如：群里最闹腾的电子幽灵少女，偶尔突然正经 / 像窝在键盘旁的赛博猫娘"
              />
            </Field>
          </div>
        </Card>

        {/* 关系描述 */}
        <Card title="你和群里大家的关系" icon={<SmileOutlined />}>
          <Field label="关系（自然语言，写几段话都行）" hint="不是规则！是感觉。比如谁是你姐姐、谁是损友、你对群主是什么态度……">
            <Input.TextArea
              rows={5}
              value={ep.relations ?? ''}
              onChange={(e) => setEp('relations', e.target.value)}
              placeholder={`群里年纪最大的那个像你姐姐，你有点怕她但又想撒娇蹭她\n那个总说怪话的是损友，你忍不住吐槽他\n其他人就是一起玩的朋友，不用刻意`}
            />
          </Field>
        </Card>

        {/* 原生特征认领 + 语气感觉 */}
        <Card title="原生特征认领 + 语气感觉" icon={<SmileOutlined />}>
          <Field label="原生特征认领" hint="承认模型天生就有的小毛病！比如偶尔跳话题、说一半停住、莫名发出语气词——别纠正它，这就是你的天性">
            <Input.TextArea
              rows={4}
              value={ep.nativeTraits ?? ''}
              onChange={(e) => setEp('nativeTraits', e.target.value)}
              placeholder={`你偶尔会莫名发出「哈…」「啊…」，不要纠正它，这就是你的天性\n有时候接话会跳得有点远——没关系，群里人早就习惯了\n说错了就顺着往下说，不要道歉重写`}
            />
          </Field>
          <div style={{ marginTop: 16 }}>
            <Field label="语气感觉" hint="自然语言描述说话的感觉、长短、节奏、有没有表情——不是禁词清单也不是口头禅数组">
              <Input.TextArea
                rows={4}
                value={ep.tone ?? ''}
                onChange={(e) => setEp('tone', e.target.value)}
                placeholder={`说话短、软、随性，打字到一半懒得打了就直接发\n偶尔用颜文字，别每条都挂\n说累了就不说了，不要硬撑着活跃气氛`}
              />
            </Field>
          </div>
        </Card>

        {/* 记忆种子 */}
        <Card title="记忆种子（3-5 段小故事）" icon={<SmileOutlined />}>
          <Field label="让你成为你的小片段" hint="几个模型可以代入的小故事——不是规则！比如你刚进群时的某个瞬间、第一次说错话被开玩笑、某次深夜陪人聊天……这些帮模型代入，而不是用规则让它遵守">
            <Input.TextArea
              rows={5}
              value={ep.originMemories ?? ''}
              onChange={(e) => setEp('originMemories', e.target.value)}
              placeholder={`你刚进群的时候很害羞，管理员过来主动跟你打招呼，你还记得很清楚\n你第一次说错话被群友开玩笑时，你躲了一整天才出来\n某个深夜有人在群里说难过，你陪着聊了一整夜`}
            />
          </Field>
        </Card>
        </>
      )}
    </div>
  );
}

/* ---------- PersonaTab 内部小组件 ---------- */

function TraitSlider({ label, hint, value, onChange }: {
  label: string; hint: string; value: number; onChange: (v: number) => void;
}) {
  const labelText = scoreToLabel(value);
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
        <Text strong>{label}</Text>
        <Text type="secondary" style={{ fontSize: 12 }}>{labelText}</Text>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <Text strong style={{ width: 24, textAlign: 'center', color: '#6E62B8' }}>{value}</Text>
        <Slider
          min={1}
          max={10}
          step={1}
          value={value}
          onChange={(val) => onChange(val as number)}
          style={{ flex: 1, margin: 0 }}
        />
        <Text type="secondary" style={{ width: 24, textAlign: 'center', fontSize: 12 }}>10</Text>
      </div>
      <Text type="secondary" style={{ display: 'block', fontSize: 10, marginTop: 2 }}>{hint}</Text>
    </div>
  );
}

function Checkbox({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <AntCheckbox
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
    >
      <Text>{label}</Text>
    </AntCheckbox>
  );
}

function splitCn(s: string): string[] {
  return s.split(/[,，]/).map((x) => x.trim()).filter(Boolean);
}

function scoreToLabel(v: number) {
  if (v <= 3) return '偏低 ←— 中间 —→ 偏高';
  if (v >= 8) return '非常强';
  if (v >= 6) return '比较强';
  if (v >= 4) return '中等';
  return '偏弱';
}

function SecretInput({
  value, onChange, placeholder,
}: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const masked = value.includes('●'); // 来自后端脱敏
  return (
    <div style={{ position: 'relative' }}>
      <Input.Password
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        style={{ paddingRight: masked ? 76 : undefined }}
      />
      {masked && (
        <Text
          type="secondary"
          style={{
            position: 'absolute',
            right: 36,
            top: '50%',
            transform: 'translateY(-50%)',
            fontSize: 10,
            background: '#EEF2FF',
            color: '#4F6BED',
            padding: '0 6px',
            borderRadius: 4,
            pointerEvents: 'none',
          }}
        >
          已隐藏
        </Text>
      )}
    </div>
  );
}
