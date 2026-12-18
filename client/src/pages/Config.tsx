import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type BotConfig, type RunMode, type Persona, type PersonaMode, type EmergentPersona, type LLMProvider, type ProviderProtocol, type DiscoveredModel, type ActiveEmbedder } from '../api';
import { Icon, type IconName } from '../components/NavIcon';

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
    maxPerDay: 8,
    librarySize: 200,
    urlTtlHours: 24,
    publicBaseUrl: '',
    maxPerReply: 2,
    inlineWithText: true,
    storage: {
      type: 'local' as const,
      endpoint: '',
      region: '',
      bucket: '',
      accessKeyId: '',
      secretAccessKey: '',
      cdnBaseUrl: '',
      keyPrefix: 'bot/media/',
    },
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

const TABS: { id: TabId; label: string; icon: IconName; hint: (c: BotConfig) => string }[] = [
  { id: 'mode',     label: '运行模式', icon: 'mode', hint: (c) => (c.mode === 'local' ? '本机 LLM' : 'DSH 转发') },
  { id: 'qq',       label: 'QQ 凭据', icon: 'key', hint: (c) => (c.qq.appId ? '已填写' : '未填写') },
  { id: 'llm',      label: '模型设置', icon: 'cpu', hint: (c) => {
    const p = c.providers.find((x) => x.id === c.activeLLM.providerId);
    return p ? `${p.name} · ${c.activeLLM.modelId || '未选'}` : '未配置';
  }},
  { id: 'embedder', label: 'Embedding', icon: 'db', hint: (c) => {
    const ae = c.activeEmbedder;
    if (!ae?.providerId || !ae?.modelId) return '未配置 · 知识库降级关键词';
    return `${ae.modelId} · ${ae.dimension} 维`;
  }},
  { id: 'vision',   label: '识图',     icon: 'eye', hint: (c) => (c.vision.enabled ? (c.vision.mode === 'native' ? '图片直传' : (c.vision.modelId || '跟随主模型')) : '未启用') },
  { id: 'tts',      label: '语音回复', icon: 'bubble', hint: (c) => (c.tts?.enabled ? `${c.tts.engine === 'fish' ? 'Fish Audio' : (c.tts.provider?.modelId || 'MiMo')} · ${Math.round((c.tts.probability ?? 0) * 100)}%` : '未启用') },
  { id: 'media',    label: '媒体能力', icon: 'eye', hint: (c) => (c.media?.enabled ? (c.media.stickers ? `表情包 ${c.media.maxPerDay}/天` : '仅链接发图') : '未启用') },
  { id: 'persona',  label: '人格',     icon: 'persona', hint: (c) => `${c.persona.name} · ${c.persona.traits.agreeableness}/10` },
  { id: 'mem0',     label: '记忆',     icon: 'memories', hint: (c) => (c.mem0.enabled ? '本地引擎就绪' : '未启用') },
  { id: 'interact', label: '互动',     icon: 'heart', hint: (c) => `${c.reply?.mode === 'active' ? '活跃' : '潜水'}${c.reply?.mode === 'active' ? '' : ` ${Math.round((c.reply?.probability ?? 0) * 100)}%`} · 情绪${c.mood.enabled ? '开' : '关'} · 主动搭话${c.proactive.enabled ? '开' : '关'}` },
  { id: 'inner',    label: '内心',     icon: 'inner', hint: (c) => (c.inner.enabled ? `日记${c.inner.diary ? '开' : '关'} · 进化${c.inner.evolution ? '开' : '关'}` : '未启用') },
  { id: 'performance', label: '性能/Token', icon: 'cpu', hint: (c) => `群历史${c.reply?.transcript?.maxLines ?? 10}条·内心${c.inner?.recallMaxChars ?? 1500}字·群块${c.group?.maxBlockChars ?? 1500}字` },
  { id: 'dsh',      label: 'DSH 转发', icon: 'globe', hint: (c) => (c.mode === 'dsh' ? (c.dsh.endpoint ? '已填写' : '未填写') : '—') },
  { id: 'plugins',  label: '插件',     icon: 'plugins', hint: (c) => `${c.plugins.enable.length} 个启用` },
  { id: 'sync',     label: '同步仓库', icon: 'globe', hint: (c) => (c.sync?.remote ? `${c.sync.branch} · ${c.sync.remote.split(':').pop() ?? c.sync.remote}` : '未配置') },
  { id: 'advanced', label: '高级',     icon: 'sliders', hint: () => '监听端口等' },
];

export default function Config() {
  const [cfg, setCfg] = useState<BotConfig>(emptyConfig);
  const [origin, setOrigin] = useState<BotConfig>(emptyConfig);
  const [active, setActive] = useState<TabId>('mode');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(null);
  const [testResult, setTestResult] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [syncLogs, setSyncLogs] = useState<string[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [pulling, setPulling] = useState(false);
  const dirtyOnce = useRef(false);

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
    if (!confirm('放弃当前改动并恢复为已保存的配置？')) return;
    setCfg(origin);
    setMsg({ type: 'info', text: '已恢复' });
    setTimeout(() => setMsg(null), 2000);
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

  const syncPull = async () => {
    if (!cfg.sync.remote.trim()) {
      setMsg({ type: 'err', text: '请先填写 Git 远端地址' });
      return;
    }
    if (!confirm('确定从 Git 拉取并覆盖本地数据？\n\n• 会覆盖 persona / knowledge / groups / mem0 / mood / stats\n• 拉完自动重启 engine\n• 建议先点一次「立即同步」把当前数据推上去做备份')) return;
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

  // ---------- 插件 ----------
  const addPlugin = () => {
    const id = prompt('输入要启用的插件 id（内置示例: echo / help / weather / hell-joke）：');
    if (!id) return;
    if (cfg.plugins.enable.includes(id)) return;
    setPlugins('enable', [...cfg.plugins.enable, id]);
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

  return (
    <div className="flex gap-6 -mx-6 p-6">
      {/* 左侧 Tab 栏 */}
      <aside className="w-56 shrink-0">
        <div className="glass rounded-3xl p-3 sticky top-6">
          {TABS.map((t) => {
            const isActive = active === t.id;
            const llmErrKeys = Object.keys(errors).filter((k) => k.startsWith('p_') || k === 'activeProvider' || k === 'activeModel' || k === 'providers');
            const hasError = (t.id === 'llm' && llmErrKeys.length > 0) ||
                             (t.id === 'dsh' && (errors.dshEndpoint || errors.dshEndpointUrl)) ||
                             (t.id === 'advanced' && errors.port);
            return (
              <button
                key={t.id}
                onClick={() => setActive(t.id)}
                className={`w-full text-left px-3 py-2.5 rounded-2xl flex items-center gap-2 transition-all ${
                  isActive
                    ? 'bg-gradient-to-r from-sakura-400 to-sky2-500 text-white shadow-soft'
                    : 'text-ink-800 hover:bg-white/60'
                }`}
              >
                <Icon name={t.icon} className="shrink-0" />
                <span className="flex-1">
                  <div className="text-sm font-medium">{t.label}</div>
                  <div className={`text-[10px] ${isActive ? 'text-white/80' : 'text-ink-800/50'}`}>{t.hint(cfg)}</div>
                </span>
                {hasError && <span className="w-2 h-2 rounded-full bg-red-500" />}
              </button>
            );
          })}

          <div className="mt-3 pt-3 border-t border-sakura-300/40 flex flex-col gap-2">
            <button className="btn-ghost !w-full !justify-center text-xs !py-1.5 inline-flex items-center gap-1.5" onClick={exportYAML}>
              <Icon name="doc" /> 导出配置
            </button>
            <button className="btn-ghost !w-full !justify-center text-xs !py-1.5 inline-flex items-center gap-1.5" onClick={reset} disabled={!dirty}>
              <Icon name="refresh" /> 放弃改动
            </button>
          </div>
        </div>
      </aside>

      {/* 右侧编辑区 */}
      <section className="flex-1 min-w-0">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-xl font-bold text-ink-900 flex items-center gap-2">
              <Icon name="config" className="text-sakura-500" /> 配置工作台
            </h2>
            <p className="text-sm text-ink-800/60">
              {dirty ? (
                <span className="text-sakura-500">● 有未保存的改动</span>
              ) : (
                <span>✓ 与服务器同步</span>
              )}
              {hasErr && <span className="ml-2 text-red-500">⚠ {Object.keys(errors).length} 项校验未通过</span>}
            </p>
          </div>
          <button className="btn-primary inline-flex items-center gap-1.5" disabled={saving || hasErr || !dirty} onClick={save}>
            {saving ? '保存中…' : <><Icon name="save" /> 保存 &amp; 热重载</>}
          </button>
        </div>

        {msg && (
          <div
            className={`mb-4 px-4 py-2 rounded-2xl text-sm ${
              msg.type === 'ok'
                ? 'bg-sky2-300/40 text-sky2-600 border border-sky2-400/40'
                : msg.type === 'err'
                ? 'bg-red-100 text-red-600 border border-red-300'
                : 'bg-cream-200/70 text-ink-800'
            }`}
          >
            {msg.text}
          </div>
        )}

        {/* 内容切换 */}
        {active === 'mode' && <ModeTab cfg={cfg} set={set} />}
        {active === 'qq' && <QQTab cfg={cfg} setQQ={setQQ} />}
        {active === 'llm' && (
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
        )}
        {active === 'embedder' && (
          <EmbedderTab
            cfg={cfg}
            setActiveEmbedder={setActiveEmbedder}
            ready={embedderReady}
            test={testResult.embedder}
            onTest={testEmbedder}
            updateProvider={updateProvider}
          />
        )}
        {active === 'vision' && <VisionTab cfg={cfg} setVision={setVision} />}
        {active === 'tts' && <TtsTab cfg={cfg} setTts={setTts} setTtsEdge={setTtsEdge} setTtsProvider={setTtsProvider} setTtsFish={setTtsFish} />}
        {active === 'media' && <MediaTab cfg={cfg} setMedia={setMedia} />}
        {active === 'persona' && (
          <PersonaTab
            cfg={cfg.persona}
            setPersona={(p) => set('persona', p)}
            personaMode={cfg.personaMode ?? 'structured'}
            setPersonaMode={(m) => set('personaMode', m)}
            emergentPersona={cfg.emergentPersona}
            setEmergentPersona={(ep) => set('emergentPersona', ep)}
          />
        )}
        {active === 'mem0' && <Mem0Tab cfg={cfg.mem0} setMem0={setMem0} hasEmbedder={embedderReady} />}
        {active === 'interact' && (
          <InteractTab cfg={cfg} setMood={setMood} setReply={setReply} setProactive={setProactive} />
        )}
        {active === 'inner' && <InnerConfigTab cfg={cfg} setInner={setInner} />}
        {active === 'performance' && (
          <PerformanceTab cfg={cfg} setReplyTranscript={setReplyTranscript} setGroup={setGroup} setInner={setInner} />
        )}
        {active === 'dsh' && <DSHTab cfg={cfg} setDSH={setDSH} err={errors} test={testResult.dsh} onTest={testDSH} />}
        {active === 'plugins' && <PluginsTab cfg={cfg} setPlugins={setPlugins} setDshPlugins={setDshPlugins} onAdd={addPlugin} />}
        {active === 'sync' && (
          <SyncTab
            cfg={cfg.sync}
            setSync={setSync}
            onPush={syncPush}
            onPull={syncPull}
            syncing={syncing}
            pulling={pulling}
            logs={syncLogs}
          />
        )}
        {active === 'advanced' && <AdvancedTab cfg={cfg} setServer={setServer} err={errors} />}
      </section>
    </div>
  );
}

/* ==================== 各 Tab ==================== */

function ModeTab({ cfg, set }: { cfg: BotConfig; set: <K extends keyof BotConfig>(k: K, v: BotConfig[K]) => void }) {
  return (
    <Card title="选择运行模式" icon="mode">
      <p className="text-sm text-ink-800/60 mb-5">
        两种模式决定了谁来回复消息、消耗谁的 Token。切换后保存生效。
      </p>
      <div className="grid md:grid-cols-2 gap-4">
        {(['local', 'dsh'] as RunMode[]).map((m) => {
          const active = cfg.mode === m;
          return (
            <button
              key={m}
              onClick={() => set('mode', m)}
              className={`text-left rounded-2xl p-6 border-2 transition-all duration-200 ${
                active
                  ? 'border-sakura-400 bg-gradient-to-br from-sakura-100 to-sky2-300/30 shadow-soft scale-[1.01]'
                  : 'border-sakura-300/30 bg-white/50 hover:bg-white hover:border-sakura-300/70'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <Icon name={m === 'local' ? 'home' : 'globe'} size={30} className="text-sakura-500" />
                {active && <span className="chip bg-sakura-400 text-white">● 当前</span>}
              </div>
              <div className="font-bold text-ink-900 text-lg">
                {m === 'local' ? '本地 LLM 模式' : 'DSH 转发模式'}
              </div>
              <p className="text-xs text-ink-800/70 mt-2 leading-relaxed">
                {m === 'local'
                  ? '机器人直接调用本机配置的大模型 API。\n消耗你配置的 API Key 额度，适合单机部署。'
                  : '机器人只把消息 POST 到 DSH 侧 Webhook。\n回复由 DSH 侧生成，Token 走 DSH 自己的配置。'}
              </p>
              <div className="mt-4 flex flex-wrap gap-2 text-[11px]">
                {m === 'local' ? (
                  <>
                    <span className="chip bg-sky2-300/40 text-sky2-600">本机响应</span>
                    <span className="chip bg-sakura-300/40 text-sakura-500">消耗本机 Token</span>
                  </>
                ) : (
                  <>
                    <span className="chip bg-sky2-300/40 text-sky2-600">集群友好</span>
                    <span className="chip bg-cream-200 text-ink-800/70">0 本机消耗</span>
                  </>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </Card>
  );
}

function QQTab({ cfg, setQQ }: { cfg: BotConfig; setQQ: (k: keyof BotConfig['qq'], v: any) => void }) {
  return (
    <Card title="QQ 官方机器人凭据" icon="key">
      <p className="text-sm text-ink-800/60 mb-5">
        在 <a className="text-sky2-600 underline" href="https://q.qq.com/qqbot" target="_blank">QQ 开放平台</a> 申请后可拿到以下两项（仅这两项！）：
      </p>
      <div className="grid md:grid-cols-2 gap-4">
        <Field label="AppID">
          <input className="input" value={cfg.qq.appId} onChange={(e) => setQQ('appId', e.target.value)} placeholder="1234567890" />
        </Field>
        <Field label="AppSecret">
          <SecretInput value={cfg.qq.appSecret} onChange={(v) => setQQ('appSecret', v)} placeholder="••••••" />
        </Field>
        <Field label="Sandbox 沙盒环境" hint="测试用，生产关闭">
          <label className="inline-flex items-center gap-2 mt-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={!!cfg.qq.sandbox}
              onChange={(e) => setQQ('sandbox', e.target.checked)}
              className="accent-sakura-500 w-4 h-4"
            />
            <span>开启后连接沙盒网关</span>
          </label>
        </Field>
      </div>

      <div className="mt-5 text-xs text-ink-800/70 rounded-2xl bg-cream-100/50 p-4 border border-sakura-300/40">
        <b>Token 怎么来？</b><br />
        本项目直接调用官方最新 API v2：用 AppID + AppSecret 自动向
        <code className="bg-white/70 px-1 rounded mx-1">POST /app/getAppAccessToken</code>
        交换短期 Access Token（有效期 2 小时），并在过期前自动刷新。
        你不需要也不应该手动配置 Token。
      </div>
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
      alert('请先填写 API 地址和 API Key');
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
        alert(`发现 ${res.count} 个模型！已自动保存。`);
      } else {
        alert(`⚠ ${res.ok ? '发现 0 个模型（API 可能没返回 data 数组）' : '失败：' + (res.message ?? '未知错误')}`);
      }
    } catch (e: any) {
      alert('请求异常：' + e.message);
    }
    setDiscovering(null);
  };

  // 当前激活的 provider
  const active = cfg.providers.find((p) => p.id === cfg.activeLLM.providerId);

  return (
    <div className="space-y-6">
      {/* 当前激活 */}
      <Card title="当前激活的模型" icon="cpu">
        <p className="text-sm text-ink-800/60 mb-4">
          下面任何一个 Provider 里的任何模型，都可以选为当前机器人干活用的。改完保存即生效。
        </p>
        {cfg.providers.length === 0 ? (
          <div className="text-sm text-red-500 inline-flex items-center gap-1.5">
            <Icon name="warning" /> 还没配置任何 Provider —— 点下面「添加 Provider」开始
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-4">
            <Field label="Provider">
              <select
                className="select"
                value={cfg.activeLLM.providerId}
                onChange={(e) => {
                  const p = cfg.providers.find((x) => x.id === e.target.value);
                  setActiveLLM(e.target.value, p?.models[0]?.id ?? '');
                }}
              >
                {cfg.providers.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} <span className="text-xs text-ink-800/50">({p.protocol})</span></option>
                ))}
              </select>
            </Field>
            <Field label="模型 Model ID">
              {active && active.models.length > 0 ? (
                <select
                  className="input"
                  value={cfg.activeLLM.modelId}
                  onChange={(e) => setActiveLLM(cfg.activeLLM.providerId, e.target.value)}
                >
                  {active.models.map((m) => (
                    <option key={m.id} value={m.id}>{m.name && m.name !== m.id ? `${m.name} · ${m.id}` : m.id}</option>
                  ))}
                </select>
              ) : (
                <div className="text-sm text-ink-800/50 bg-ink-50 rounded-lg px-3 py-2 border border-dashed border-sakura-300/40">
                  <span className="inline-flex items-center gap-1.5">
                    <Icon name="bulb" /> 去下面对应 Provider 卡片点「获取可用模型」会自动填充
                  </span>
                </div>
              )}
            </Field>
            <Field label="思考强度（推理模型）">
              <select
                className="select"
                value={cfg.activeLLM.reasoningEffort ?? ''}
                onChange={(e) => setReasoningEffort(e.target.value)}
              >
                <option value="">跟随服务端默认（不传）</option>
                <option value="low">低 —— 推荐，省 token</option>
                <option value="minimal">最低</option>
                <option value="medium">中</option>
                <option value="high">高</option>
              </select>
              <div className="text-xs text-ink-800/50 mt-1">
                报「正文输出为空（因思考内容中存在违规内容）」时选「低」或「最低」
              </div>
            </Field>
          </div>
        )}

        <div className="mt-5 flex items-center gap-3">
          <button className="btn-ghost inline-flex items-center gap-1.5" onClick={onTest} disabled={!active}>
            <Icon name="plug" /> 测试连通性
          </button>
          {test && (
            <span className={`text-sm ${test.ok ? 'text-sky2-600' : 'text-red-500'}`}>{test.text}</span>
          )}
        </div>
      </Card>

      {/* Provider 卡片列表 */}
      <Card title="Provider 列表" icon="list">
        <div className="flex items-center justify-between mb-4">
          <p className="text-sm text-ink-800/60">
            一个 Provider = 一个 API endpoint + 一个 key。可以配多个，随时切换。
          </p>
          <button className="btn-primary !py-1.5 !px-4 inline-flex items-center gap-1" onClick={startAdd}>
            <Icon name="plus" /> 新增 Provider
          </button>
        </div>

        {cfg.providers.length === 0 ? (
          <div className="text-sm text-ink-800/50 text-center py-12 border border-dashed border-sakura-300/50 rounded-2xl">
            还没添加任何 Provider —— 点右上角「新增 Provider」开始
          </div>
        ) : (
          <div className="space-y-3">
          {cfg.providers.map((p) => {
            const isActive = cfg.activeLLM.providerId === p.id;
            const hasKey = !!p.apiKey;
            return (
              <div
                key={p.id}
                className={`rounded-2xl border-2 p-4 transition-all ${
                  isActive
                    ? 'border-sakura-400 bg-gradient-to-br from-sakura-100 to-sky2-300/30 shadow-soft'
                    : 'border-sakura-300/40 bg-white/60 hover:bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-ink-900">{p.name}</span>
                      {isActive && <span className="chip bg-sakura-400 text-white text-[10px]">● 当前</span>}
                      <span className="chip bg-sky2-300/40 text-sky2-600 text-[10px]">{protocolLabel(p.protocol)}</span>
                      <span className="chip bg-white/70 border border-sakura-300/40 text-[10px] text-ink-800/60 font-mono">{p.id}</span>
                      <span className={`text-[10px] inline-flex items-center gap-1 ${hasKey ? 'text-sky2-600' : 'text-red-500'}`}>
                        {hasKey ? <><Icon name="key" size={11} /> key 已填</> : <><Icon name="warning" size={11} /> 未填 key</>}
                      </span>
                    </div>
                    <div className="text-xs text-ink-800/60 mt-1 truncate">{p.baseUrl}</div>
                    <div className="text-xs text-ink-800/50 mt-1">
                      已发现 {p.models.length} 个模型
                      {p.lastDiscoverAt && <span className="ml-2">· 上次 discover {new Date(p.lastDiscoverAt).toLocaleTimeString()}</span>}
                    </div>
                  </div>
                  <div className="flex gap-1.5 shrink-0">
                    <button
                      className="text-xs btn-ghost !py-1 !px-2 inline-flex items-center gap-1"
                      onClick={() => discoverModels(p)}
                      disabled={discovering === p.id}
                      title="向 /models endpoint 拉可用模型列表"
                    >
                      <Icon name={discovering === p.id ? 'refresh' : 'plug'} /> 获取模型
                    </button>
                    <button className="text-xs btn-ghost !py-1 !px-2" onClick={() => startEdit(p)} title="编辑">
                      <Icon name="pencil" />
                    </button>
                    {cfg.providers.length > 1 && (
                      <button
                        className="text-xs btn-ghost !py-1 !px-2 text-red-500 hover:text-red-600"
                        title="删除"
                        onClick={() => {
                          if (confirm(`删除 Provider 「${p.name}」？`)) removeProvider(p.id);
                        }}
                      ><Icon name="trash" /></button>
                    )}
                  </div>
                </div>

                {/* 发现的模型数 */}
                <div className="mt-3 text-[11px] text-ink-800/60">
                  {p.models.length > 0
                    ? `已发现 ${p.models.length} 个模型 → 底部「当前激活」下拉选择`
                    : '点右上「获取模型」拉取可用模型列表'}
                </div>
              </div>
            );
          })}
          </div>
        )}
      </Card>

      {/* 新增/编辑 表单 */}
      {newOpen && (
        <Card title={editingId ? `编辑 Provider「${editingId}」` : '新增 Provider'} icon={editingId ? 'pencil' : 'plus'}>
          <div className="grid md:grid-cols-2 gap-4">
            <Field label="Provider ID" hint="小写字母开头，唯一标识（自动从 name 生成也行）">
              <input
                className="input"
                value={editForm.id ?? ''}
                onChange={(e) => setEditForm({ ...editForm, id: e.target.value })}
                placeholder="my-provider"
              />
            </Field>
            <Field label="显示名称">
              <input
                className="input"
                value={editForm.name ?? ''}
                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                placeholder="我的中转站"
              />
            </Field>
            <Field label="API 地址 Base URL">
              <input
                className="input"
                value={editForm.baseUrl ?? ''}
                onChange={(e) => setEditForm({ ...editForm, baseUrl: e.target.value })}
                placeholder="https://api.deepseek.com"
              />
            </Field>
            <Field label="API 协议">
              <select
                className="select"
                value={editForm.protocol ?? 'openai-chat'}
                onChange={(e) => setEditForm({ ...editForm, protocol: e.target.value as ProviderProtocol })}
              >
                <option value="openai-chat">OpenAI Chat Completions（最通用）</option>
                <option value="openai-response">OpenAI Responses（新 API）</option>
                <option value="anthropic-messages">Anthropic Messages（Claude）</option>
                <option value="gemini-generate">Google Gemini generateContent</option>
              </select>
            </Field>
            <Field label="API Key" hint={editingId ? '留空表示不变' : ''}>
              <SecretInput
                value={editForm.apiKey ?? ''}
                onChange={(v) => setEditForm({ ...editForm, apiKey: v })}
                placeholder="sk-••••••"
              />
            </Field>
          </div>

          <div className="mt-4 text-[11px] text-ink-800/50 space-y-1">
            <div>常见协议 + 服务商：</div>
            <div className="grid md:grid-cols-2 gap-x-4">
              <div>• DeepSeek / OpenAI / 智谱 / kimi / 中转站 → <code className="bg-white/60 px-1 rounded">openai-chat</code></div>
              <div>• Claude (Anthropic) → <code className="bg-white/60 px-1 rounded">anthropic-messages</code></div>
              <div>• Gemini (Google) → <code className="bg-white/60 px-1 rounded">gemini-generate</code></div>
              <div>• Ollama 本地模型 → <code className="bg-white/60 px-1 rounded">openai-chat</code>（默认端口 11434）</div>
            </div>
          </div>

          <div className="mt-5 flex gap-2">
            <button className="btn-primary inline-flex items-center gap-1.5" onClick={saveEdit}>
              <Icon name="save" /> 保存
            </button>
            <button className="btn-ghost" onClick={() => { setNewOpen(false); setEditingId(null); setEditForm({}); }}>取消</button>
          </div>
        </Card>
      )}

      {/* 说明 */}
      <Card title="小贴士" icon="bulb">
        <p className="text-sm text-ink-800/70 leading-relaxed space-y-2">
          • <b>「获取模型」</b>按钮会直接向你填的 baseUrl 发 <code className="bg-white/60 px-1 rounded">GET /models</code>（Gemini 发 <code className="bg-white/60 px-1 rounded">GET /v1beta/models?key=xxx</code>），拿到的模型列表会自动存进这个 Provider。
          <br />• 某些私有中转站 / Anthropic 没有标准 /models 端点 —— 没关系，模型 id 手动填也能用，选 model 时支持 datalist 自动补全。
          <br />• Anthropic Messages 协议需要 provider 自己处理 system role 的拆分（我们已自动处理）。
          <br />• Gemini 协议走的是 <code className="bg-white/60 px-1 rounded">generateContent</code> 端点，baseUrl 默认 <code className="bg-white/60 px-1 rounded">generativelanguage.googleapis.com/v1beta</code>。
        </p>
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
      <Card title="Embedding 模型（向量化）" icon="db">
        <div className="flex items-center gap-2 mb-4">
          <span className={`chip ${ready ? 'bg-sky2-300/60 text-sky2-600' : 'bg-sakura-300/60 text-sakura-500'}`}>
            {ready ? `✓ 已配置 · ${ae.dimension} 维` : '未配置'}
          </span>
        </div>
        <p className="text-sm text-ink-800/60 mb-5 leading-relaxed">
          Embedding 模型负责把文字转成向量，供<b>知识库</b>和<b>Mem0 记忆</b>做语义检索。
          <br />• <b>配置后</b>：知识库走向量检索，换个说法也能召回；Mem0 可以启用。
          <br />• <b>不配置</b>：知识库自动降级为关键词检索（按字面 + 别名匹配，精度较低）；<b>Mem0 无法启用</b>。
        </p>

        {cfg.providers.length === 0 ? (
          <div className="text-sm text-red-500 inline-flex items-center gap-1.5">
            <Icon name="warning" /> 还没有任何 Provider，请先到「模型设置」里添加。
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-4">
            <Field label="Provider" hint="复用「模型设置」里已配置的 API">
              <select
                className="select"
                value={ae.providerId}
                onChange={(e) => setActiveEmbedder({ providerId: e.target.value, modelId: '', dimension: 1536 })}
              >
                <option value="">— 未配置 —</option>
                {cfg.providers.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Embedding 模型 ID" hint="从模型列表选择，也可直接手动填写">
              <input
                className="input"
                list="embedder-models"
                value={ae.modelId}
                placeholder="如 embedding-3"
                onChange={(e) => setActiveEmbedder({ modelId: e.target.value })}
                disabled={!provider}
              />
              <datalist id="embedder-models">
                {modelOptions.map((m) => (
                  <option key={m.id} value={m.id}>{m.label}</option>
                ))}
              </datalist>
              {provider && modelOptions.length === 0 && (
                <div className="text-[11px] text-ink-800/50 mt-1">
                  这个 Provider 还没有模型列表，直接填模型 ID 即可（智谱填 <code className="bg-white/60 px-1 rounded">embedding-3</code>）。
                </div>
              )}
            </Field>
            <Field label="向量维度" hint="测试可自动识别">
              <input
                className="input"
                type="number"
                min={64}
                max={8192}
                value={ae.dimension}
                onChange={(e) => setActiveEmbedder({ dimension: Math.max(64, Math.min(8192, Number(e.target.value) || 1536)) })}
              />
            </Field>
          </div>
        )}

        <div className="mt-5 flex items-center gap-3 flex-wrap">
          <button
            className="btn-ghost inline-flex items-center gap-1.5"
            onClick={discover}
            disabled={!provider || discovering}
          >
            <Icon name={discovering ? 'refresh' : 'plug'} /> 获取模型
          </button>
          <button
            className="btn-ghost inline-flex items-center gap-1.5"
            onClick={onTest}
            disabled={!provider || !ae.modelId}
          >
            <Icon name="plug" /> 测试模型并识别维度
          </button>
          <button
            className="btn-ghost inline-flex items-center gap-1.5"
            onClick={() => setActiveEmbedder({ providerId: '', modelId: '' })}
            disabled={!ae.providerId && !ae.modelId}
          >
            <Icon name="trash" /> 清除配置
          </button>
          {test && (
            <span className={`text-sm ${test.ok ? 'text-sky2-600' : 'text-red-500'}`}>{test.text}</span>
          )}
          {notice && (
            <span className={`text-sm ${notice.ok ? 'text-sky2-600' : 'text-red-500'}`}>{notice.text}</span>
          )}
        </div>
      </Card>

      <Card title="说明" icon="bulb">
        <p className="text-sm text-ink-800/70 leading-relaxed">
          • 切换模型后维度可能不同，<b>向量维度必须和模型实际输出一致</b>，点「测试模型并识别维度」最稳。
          <br />• 常见值：智谱 <code className="bg-white/60 px-1 rounded">embedding-3</code> → 2048；OpenAI <code className="bg-white/60 px-1 rounded">text-embedding-3-small</code> → 1536。
          <br />• 智谱等平台的 <code className="bg-white/60 px-1 rounded">/models</code> 不返回向量模型，所以额外内置了常见模型（标注「内置」）；列表里没有的可以直接手填模型 ID。
          <br />• 修好 Embedding 后，知识库里早先入库的切片会在下次检索时自动补算向量，不需要重新录入。
          <br />• Mem0 的历史向量是按当时维度存的，换维度后旧记忆可能召回异常，必要时清空重建。
        </p>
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
    <Card title="DSH 转发" icon="globe">
      {cfg.mode !== 'dsh' && (
        <div className="mb-5 px-4 py-2 rounded-2xl bg-cream-200/70 text-sm text-ink-800 border border-sakura-300/40">
          当前运行模式是 <b>本地 LLM</b>，本 Tab 只在切换到「DSH 转发」后生效。
        </div>
      )}
      <div className="grid md:grid-cols-2 gap-4">
        <Field label="Webhook Endpoint" hint="DSH 侧需要暴露的接收地址">
          <input
            className="input"
            value={cfg.dsh.endpoint}
            onChange={(e) => setDSH('endpoint', e.target.value)}
            placeholder="https://your-dsh.example.com/qq/webhook"
          />
          {(err.dshEndpoint || err.dshEndpointUrl) && <ErrHint text={err.dshEndpoint ?? err.dshEndpointUrl!} />}
        </Field>
        <Field label="签名 Secret（可选）" hint="DSH 验证 x-dsh-signature 头">
          <SecretInput value={cfg.dsh.secret} onChange={(v) => setDSH('secret', v)} placeholder="可选" />
        </Field>
      </div>

      <div className="mt-5 text-xs text-ink-800/70 space-y-1">
        <p><b>本侧发出的 POST 体：</b></p>
        <pre className="bg-white/70 rounded-xl p-3 text-[11px] overflow-x-auto text-ink-900">
{`{
  "event": "qq.message",
  "ts": 1700000000000,
  "data": { "guildId", "channelId", "userId", "username", "content" }
}`}
        </pre>
        <p><b>DSH 响应：</b>返回 <code className="bg-white/70 px-1 rounded">{"{ \"content\": \"回复内容\" }"}</code> 时，Rabbit Robot 会自动转发到 QQ 群。</p>
        <p>若 DSH 异步自行发消息（通过 QQ API），直接返回空 / 200 即可。</p>
      </div>

      <div className="mt-6 flex items-center gap-3">
        <button className="btn-ghost inline-flex items-center gap-1.5" onClick={onTest}>
          <Icon name="plug" /> 测试连通性（10 秒超时）
        </button>
        {test && (
          <span className={`text-sm ${test.ok ? 'text-sky2-600' : 'text-red-500'}`}>{test.text}</span>
        )}
      </div>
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
    <Card title="插件管理" icon="plugins">
      <p className="text-sm text-ink-800/60 mb-4">
        插件热加载：保存配置后自动生效，无需重启。
        外部插件放 <code className="bg-white/70 px-2 py-0.5 rounded">plugins/</code> 目录。
      </p>

      <div className="flex flex-wrap gap-2 mb-4">
        {cfg.plugins.enable.map((id) => (
          <span key={id} className="chip bg-sky2-300/60 text-sky2-600 border border-sky2-400/30 inline-flex items-center gap-1">
            <Icon name="plugins" /> {id}
            <button
              onClick={() => setPlugins('enable', cfg.plugins.enable.filter((x) => x !== id))}
              className="ml-2 text-sakura-500 hover:text-sakura-500/70 text-base leading-none"
            >×</button>
          </span>
        ))}
        {cfg.plugins.enable.length === 0 && <span className="text-xs text-ink-800/50">暂无启用插件</span>}
        <button className="btn-ghost !py-1 !px-3 text-xs" onClick={onAdd}>+ 添加</button>
      </div>

      <Field label="内置插件（可一键启用）">
        <div className="flex flex-wrap gap-2 mt-2">
          {builtin
            .filter((id) => !cfg.plugins.enable.includes(id))
            .map((id) => (
              <button
                key={id}
                onClick={() => setPlugins('enable', [...cfg.plugins.enable, id])}
                className="chip bg-white/70 border border-sakura-300/60 text-ink-800 hover:bg-white"
              >+ {id}</button>
            ))}
          {builtin.every((id) => cfg.plugins.enable.includes(id)) && (
            <span className="text-xs text-ink-800/50">所有内置插件已启用</span>
          )}
        </div>
      </Field>

      <div className="mt-5 grid md:grid-cols-2 gap-4">
        <Field label="插件目录">
          <input className="input" value={cfg.plugins.dir} onChange={(e) => setPlugins('dir', e.target.value)} />
        </Field>
      </div>

      <div className="mt-5 rounded-2xl border border-sky2-300/60 bg-sky2-100/30 p-4">
        <div className="flex items-center justify-between gap-3 mb-2">
          <div className="font-medium text-ink-900 text-sm flex items-center gap-1.5">
            <Icon name="robot" className="text-sky2-600" /> DeepSeek Harness 工具插件
          </div>
          <Checkbox label="启用" checked={cfg.dshPlugins.enabled} onChange={(v) => setDshPlugins('enabled', v)} />
        </div>
        <p className="text-xs text-ink-800/60 mb-3">
          加载 DSH 插件市场里的 <b>tool 型插件</b>，把它们的工具交给模型在聊天中调用。
          依赖 DSH agent / 沙箱 / 界面服务的插件不适用；包名会从当前项目依赖里解析。
          <a
            className="ml-1 text-sky2-600 hover:underline"
            href="https://dshopen.org/zh/"
            target="_blank"
            rel="noreferrer"
          >去 DSH 插件市场逛逛 →</a>
        </p>

        <Field label="已挂载插件（npm 包名或相对目录）">
          <div className="flex flex-wrap gap-2 mt-2">
            {cfg.dshPlugins.packages.map((pkg) => (
              <span key={pkg} className="chip bg-white/80 border border-sky2-400/40 text-sky2-600 inline-flex items-center gap-1">
                <Icon name="robot" /> {pkg}
                <button
                  onClick={() => setDshPlugins('packages', cfg.dshPlugins.packages.filter((x) => x !== pkg))}
                  className="ml-2 text-sakura-500 hover:text-sakura-500/70 text-base leading-none"
                >×</button>
              </span>
            ))}
            {cfg.dshPlugins.packages.length === 0 && (
              <span className="text-xs text-ink-800/50">还没有挂载插件</span>
            )}
          </div>
          <div className="flex gap-2 mt-2">
            <input
              className="input !py-1.5 text-xs"
              value={pkgDraft}
              onChange={(e) => setPkgDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') addPkg(); }}
              placeholder="@scope/dsh-plugin-xxx 或 ./my-plugin"
            />
            <button className="btn-ghost !py-1 !px-3 text-xs shrink-0" disabled={!pkgDraft.trim()} onClick={addPkg}>
              + 添加
            </button>
          </div>
        </Field>

        <div className="mt-3">
          <Field label="本地插件目录（相对目录从这里解析）">
            <input className="input" value={cfg.dshPlugins.dir} onChange={(e) => setDshPlugins('dir', e.target.value)} />
          </Field>
        </div>

        <div className="mt-3 flex items-center gap-3">
          <button className="btn-ghost !py-1 !px-3 text-xs inline-flex items-center gap-1.5" onClick={refreshTools}>
            <Icon name="search" /> 查看已加载工具
          </button>
          {toolStatus && (
            <span className="text-xs text-ink-800/60">
              {toolStatus.tools.length} 个工具 · {toolStatus.loaded.length} 个插件
            </span>
          )}
        </div>
        {toolStatus && toolStatus.tools.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {toolStatus.tools.map((name) => (
              <span key={name} className="chip bg-white/80 border border-sky2-300/50 font-mono text-[11px] inline-flex items-center gap-1">
                <Icon name="plug" /> {name}
              </span>
            ))}
          </div>
        )}
        {toolStatus && Object.entries(toolStatus.errors).length > 0 && (
          <div className="mt-2 space-y-1">
            {Object.entries(toolStatus.errors).map(([pkg, err]) => (
              <div key={pkg} className="text-[11px] text-sakura-500">⚠️ {pkg}: {err}</div>
            ))}
          </div>
        )}
      </div>

      <details className="mt-5 rounded-2xl border border-sakura-300/40 bg-cream-100/40">
        <summary className="px-4 py-3 cursor-pointer text-sm font-medium text-ink-900">怎么写一个自定义插件？</summary>
        <pre className="p-4 text-[11px] overflow-x-auto text-ink-900 bg-white/70 m-2 rounded-2xl">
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
      </details>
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
  const statusColor = cfg.lastStatus === 'ok' ? 'text-sky2-600' : cfg.lastStatus === 'fail' ? 'text-red-500' : 'text-ink-800/50';

  const remoteExample = 'git@gitee.com:用户名/仓库.git 或 https://gitee.com/用户名/仓库.git';
  const busy = syncing || pulling;

  return (
    <div className="space-y-6">
      <Card title="Git 同步" icon="globe">
        <p className="text-sm text-ink-800/60 mb-5 leading-relaxed">
          把<b>人格、知识库、记忆、群聊印象</b>推到你自己的私有 Git 仓库，换机器部署时一键拉回。
          <br />• <b>SSH</b>：用 <code className="bg-white/70 px-1 rounded">git@gitee.com:用户名/仓库.git</code>，本机运行 <code className="bg-white/70 px-1 rounded">ssh-add ~/.ssh/id_ed25519</code>，公钥加到平台。
          <br />• <b>HTTPS</b>：用 <code className="bg-white/70 px-1 rounded">https://gitee.com/用户名/仓库.git</code>，在下面填账号和 Access Token 即可（账号可留空）。
        </p>

        <div className="grid md:grid-cols-2 gap-4">
          <Field label="Git 远端地址" hint={remoteExample}>
            <input
              className="input font-mono text-xs"
              value={cfg.remote}
              onChange={(e) => setSync('remote', e.target.value)}
              placeholder={remoteExample}
            />
          </Field>
          <Field label="分支" hint="默认 main">
            <input
              className="input"
              value={cfg.branch}
              onChange={(e) => setSync('branch', e.target.value.trim() || 'main')}
              placeholder="main"
            />
          </Field>
        </div>

        {/* HTTPS 凭证 */}
        {/^https?:\/\//i.test(cfg.remote.trim()) ? (
          <div className="mt-4 rounded-2xl p-3 border border-sakura-300/40 bg-cream-100/40">
            <div className="text-sm font-medium text-ink-900 mb-3">HTTPS 凭证（私有仓库必填）</div>
            <div className="grid md:grid-cols-2 gap-4">
              <Field label="账号 / 用户名（可选）" hint="留空会自动依次尝试 oauth2 / token 作账号 / x-access-token">
                <input
                  className="input font-mono text-xs"
                  value={cfg.username ?? ''}
                  onChange={(e) => setSync('username', e.target.value)}
                  placeholder="留空即可（多数平台支持）"
                />
              </Field>
              <Field label="Access Token" hint="Gitee 私人令牌 / GitHub Personal Access Token（需 repo 权限）">
                <input
                  type="password"
                  className="input font-mono text-xs"
                  value={cfg.token ?? ''}
                  onChange={(e) => setSync('token', e.target.value)}
                  placeholder="粘贴 token"
                />
              </Field>
            </div>
            <p className="text-[11px] text-ink-800/50 mt-2 leading-relaxed">
              Token 保存在本地配置文件里，仅用于同步；拉了角色权限的 Token 建议只勾选仓库读写权限。同步日志中的账号和 Token 会自动打码。
            </p>
          </div>
        ) : (
          cfg.remote.trim() && (
            <p className="mt-4 text-[11px] text-ink-800/50">
              SSH 地址将使用本机 <code className="bg-white/70 px-1 rounded">~/.ssh</code> 私钥，请确认公钥已添加到代码平台。
            </p>
          )
        )}

        {/* 自动推送 */}
        <div className="mt-5 rounded-2xl p-3 border border-sakura-300/40 bg-cream-100/40">
          <div className="flex items-center gap-2 mb-2">
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-sm font-medium text-ink-900">
              <input
                type="checkbox"
                checked={!!cfg.autoPush}
                onChange={(e) => setSync('autoPush', e.target.checked)}
                className="accent-sakura-500"
              />
              定时自动推送（机器人后台每隔一段时间自动把数据推到 Git）
            </label>
          </div>
          {cfg.autoPush && (
            <div className="flex items-center gap-3 text-xs flex-wrap">
              <Field label="推送间隔（分钟，最小 1）" hint="保存后立即生效">
                <input
                  type="number"
                  min={1}
                  className="input !w-32"
                  value={cfg.pushIntervalMinutes}
                  onChange={(e) => {
                    const n = Math.max(1, Number(e.target.value) || 60);
                    setSync('pushIntervalMinutes', n);
                  }}
                />
              </Field>
              <span className="text-ink-800/50">
                启动时也会在退出前自动 flush 一次。
              </span>
            </div>
          )}
        </div>

        {/* 上次同步状态 */}
        <div className="mt-5 text-xs rounded-2xl p-3 border border-sakura-300/40 bg-cream-100/40 space-y-1">
          <div className={`inline-flex items-center gap-1 ${statusColor}`}>
            <Icon name={cfg.lastStatus === 'ok' ? 'plug' : cfg.lastStatus === 'fail' ? 'warning' : 'bulb'} />
            上次同步：{cfg.lastStatus === 'ok' ? '✓ 成功' : cfg.lastStatus === 'fail' ? '✗ 失败' : '— 未执行过'} · {lastTime}
          </div>
          {cfg.lastMessage && (
            <div className={`text-[11px] ${cfg.lastStatus === 'ok' ? 'text-sky2-600' : 'text-red-500'}`}>
              {cfg.lastMessage}
            </div>
          )}
        </div>

        {/* 操作按钮 */}
        <div className="mt-5 flex items-center gap-3 flex-wrap">
          <button
            className="btn-primary inline-flex items-center gap-1.5"
            onClick={onPush}
            disabled={busy || !cfg.remote.trim()}
          >
            <Icon name={syncing ? 'refresh' : 'save'} />
            {syncing ? '推送中…' : '立即推送（本地 → Git）'}
          </button>
          <button
            className="btn-ghost inline-flex items-center gap-1.5 border border-sakura-400/40"
            onClick={onPull}
            disabled={busy || !cfg.remote.trim()}
          >
            <Icon name={pulling ? 'refresh' : 'archive'} />
            {pulling ? '拉取中…' : '从 Git 拉取并恢复'}
          </button>
          {!cfg.remote.trim() && (
            <span className="text-xs text-red-500 inline-flex items-center gap-1.5">
              <Icon name="warning" /> 请先填写远端地址
            </span>
          )}
          <span className="text-[11px] text-ink-800/50 ml-1">
            改完记得按上面的「保存 &amp; 热重载」让配置生效（自动推送开关/间隔立即接管）。
          </span>
        </div>
      </Card>

      {/* 同步日志 */}
      {(logs.length > 0 || busy) && (
        <Card title="同步日志" icon="doc">
          <pre className="text-[11px] bg-ink-900 text-cream-100 rounded-xl p-3 overflow-auto max-h-80 whitespace-pre-wrap font-mono leading-relaxed">
{logs.join('\n') || '等待输出…'}
          </pre>
        </Card>
      )}

      <Card title="同步什么？" icon="bulb">
        <div className="text-sm text-ink-800/70 leading-relaxed space-y-1.5">
          <b className="text-ink-900">推送（本地 → Git）：</b>
          <ul className="list-disc list-inside space-y-0.5 text-[13px]">
            <li><code className="bg-white/70 px-1 rounded">persona.json</code> — 机器人人格设定</li>
            <li><code className="bg-white/70 px-1 rounded">knowledge/docs.json</code> + <code className="bg-white/70 px-1 rounded">aliases.json</code> — 知识库全文 + 黑话别名</li>
            <li><code className="bg-white/70 px-1 rounded">groups.json</code> — 群聊印象、黑话、成员昵称</li>
            <li><code className="bg-white/70 px-1 rounded">mem0/</code> — Mem0 记忆 SQLite 数据库</li>
            <li><code className="bg-white/70 px-1 rounded">mood.json</code>、<code className="bg-white/70 px-1 rounded">stats.json</code> — 情绪 / 运营统计</li>
          </ul>
          <b className="text-ink-900 block mt-3">拉取（Git → 本地，覆盖）：</b>
          <div className="text-[13px] text-ink-800/70 bg-white/70 rounded-xl px-3 py-2 mt-1">
            会把远端所有内容覆盖到本地磁盘（<code>config.local.yaml</code> 的 persona 字段、<code>data/knowledge.db</code>、<code>data/groups.json</code>、<code>data/mem0/</code>…）
            拉完自动 reload engine，新数据即刻生效。建议拉前先手动推送一次做备份。
          </div>
          <b className="text-ink-900 block mt-3">不会写入（敏感）：</b>
          <ul className="list-disc list-inside space-y-0.5 text-[13px]">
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
    <Card title="高级设置" icon="sliders">
      <div className="grid md:grid-cols-2 gap-4">
        <Field label="监听地址" hint="0.0.0.0 = 允许外部访问">
          <input className="input" value={cfg.server.host} onChange={(e) => setServer('host', e.target.value)} />
        </Field>
        <Field label="监听端口">
          <input
            className="input"
            type="number"
            value={cfg.server.port}
            onChange={(e) => setServer('port', +e.target.value)}
          />
          {err.port && <ErrHint text={err.port} />}
        </Field>
      </div>
      <p className="text-xs text-ink-800/50 mt-5">
        ⚠ 修改端口需要 <b>重启服务器</b> 才能生效（保存后点击仪表盘的「重启机器人」）。
      </p>
    </Card>
  );
}

/* ==================== 组件 ==================== */

function Card({ title, icon, children }: { title: string; icon?: IconName; children: React.ReactNode }) {
  return (
    <div className="glass rounded-2xl p-6">
      <h3 className="font-bold text-ink-900 mb-4 text-lg flex items-center gap-2">
        {icon && <Icon name={icon} className="text-sakura-500 shrink-0" />}
        {title}
      </h3>
      {children}
    </div>
  );
}

function Field({
  label, hint, children,
}: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="text-xs text-ink-800/70 mb-1 leading-snug">{label}</div>
      {children}
      {/* 说明放到控件下方，标签保持单行，避免文字换行把输入框挤下去 */}
      {hint && <div className="text-[11px] text-ink-800/40 mt-1 leading-snug">{hint}</div>}
    </label>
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
      <Card title="记忆管理（Mem0 · 纯本地 SQLite 持久化）" icon="memories">
        <p className="text-sm text-ink-800/60 mb-4">
          Mem0 是一个 LLM 长期记忆层，<b>纯本地运行，零外部服务，重启数据不丢</b>。启用后，机器人会：
          <br />① 每次被 @ 时自动召回与当前用户/群相关的历史记忆，拼进 prompt
          <br />② 自动把 user+assistant 对话抽取成记忆存起来
          <br /><span className="text-ink-800/50">数据全部落在 <code className="bg-ink-100 rounded px-1">./data/mem0/</code> 下：vectors.db（向量）+ history.db（历史对话）。直接备份这个目录就能迁移。</span>
          <br /><span className="text-ink-800/50">LLM 复用「模型设置」，<b>embedding 复用「Embedding」Tab</b>；未配置 Embedding 时无法启用。无需 mem0.ai 账号。</span>
        </p>
        {!hasEmbedder && (
          <div className="mb-4 rounded-2xl border border-amber-300/60 bg-amber-50/80 px-4 py-3 text-sm text-amber-700">
            <div className="inline-flex items-center gap-1.5 font-medium mb-1">
              <Icon name="warning" /> 未配置 Embedding 模型，Mem0 无法启用
            </div>
            <div className="text-xs text-amber-700/80">
              Mem0 用向量存储记忆，请先到左侧「Embedding」里选择 Provider 和模型。
            </div>
          </div>
        )}
        <Checkbox
          label="启用 Mem0 记忆（需要 Embedding 模型）"
          checked={cfg.enabled && hasEmbedder}
          disabled={!hasEmbedder}
          onChange={(v) => setMem0('enabled', v)}
        />

        <div className="mt-4 flex gap-2">
          <button className="btn-ghost inline-flex items-center gap-1.5" onClick={testPing} disabled={pinging}>
            {pinging ? '测试中…' : <><Icon name="plug" /> 测试连通</>}
          </button>
          {ping && (
            <span className={`text-sm ${ping.ok ? 'text-sky2-600' : 'text-red-500'}`}>{ping.message}</span>
          )}
        </div>
      </Card>

      {/* 高级 */}
      <Card title="高级配置" icon="sliders">
        <div className="grid md:grid-cols-2 gap-4">
          <Field label="每次召回 top-K 条记忆" hint="进入 2-10 之间">
            <input
              className="input"
              type="number"
              min={1} max={20}
              value={cfg.topK}
              onChange={(e) => setMem0('topK', Math.max(1, Math.min(20, +e.target.value)))}
            />
          </Field>
          <Field label="存储范围">
            <select className="select" value={cfg.scope} onChange={(e) => setMem0('scope', e.target.value as any)}>
              <option value="all">全部（用户 + 群）</option>
              <option value="user-only">只存用户记忆</option>
              <option value="group-only">只存群记忆</option>
            </select>
          </Field>
        </div>
        <div className="mt-4">
          <Checkbox label="每次 user+assistant 对话自动存进 Mem0" checked={cfg.autoStore} onChange={(v) => setMem0('autoStore', v)} />
        </div>
      </Card>

      {/* 跳转 */}
      <div className="glass rounded-2xl p-5 text-center">
        <div className="text-sm text-ink-800 mb-2">需要查看 / 管理 / 清空已存储的记忆？</div>
        <Link to="/memories" className="btn-primary inline-flex items-center gap-1.5">
          <Icon name="memories" /> 打开记忆管理页
        </Link>
      </div>
    </div>
  );
}

/* ---------- 互动：情绪 & 主动搭话 ---------- */

/** 逗号分隔的词组输入：编辑期间保留原始文本，兼容中文拼音输入法；失焦/回车才解析 */
function KeywordsInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [draft, setDraft] = useState(value.join(', '));
  const focused = useRef(false);
  const composing = useRef(false);

  // 外部配置变化（切换页面/保存后刷新）时同步，但不打断正在输入的内容
  useEffect(() => {
    if (!focused.current) setDraft(value.join(', '));
  }, [value]);

  const commit = (text: string) => {
    const list = Array.from(
      new Set(
        text
          .split(/[,，、\s]+/)
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    );
    onChange(list);
    setDraft(list.join(', '));
  };

  return (
    <input
      className="input"
      value={draft}
      placeholder="例如 小爱, 艾米, 海豹（回车或点空白处后生效）"
      onFocus={() => { focused.current = true; }}
      onBlur={() => { focused.current = false; commit(draft); }}
      onChange={(e) => setDraft(e.target.value)}
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={() => { composing.current = false; }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !composing.current) {
          e.currentTarget.blur();
        }
      }}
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
      <Card title="接话判定" icon="bubble">
        <p className="text-sm text-ink-800/60 mb-4">
          决定她在群里「什么时候才开口」。被 @ 一定回；没被 @ 时，先看有没有叫到她的名字/关键词，
          再按概率抽样，通过后才让模型判断这条消息值不值得接。
        </p>

        <div className="grid md:grid-cols-2 gap-4">
          <Field label="回复模式" hint="潜水=只在被叫/抽中时考虑；活跃=每条都让模型判断">
            <select
              className="input"
              value={r.mode}
              onChange={(e) => setReply('mode', e.target.value as 'diving' | 'active')}
            >
              <option value="diving">潜水（推荐）</option>
              <option value="active">活跃</option>
            </select>
          </Field>
          {r.mode === 'diving' ? (
            <Field label="接话概率（%）" hint="潜水模式生效；参考值 5-15">
              <input
                className="input" type="number" min={0} max={100} step={1}
                value={Math.round(r.probability * 100)}
                onChange={(e) => setReply('probability', Math.max(0, Math.min(100, +e.target.value)) / 100)}
              />
            </Field>
          ) : (
            <div className="rounded-2xl p-3 border border-sky2-300/50 bg-sky2-100/40 text-xs text-sky2-700 md:mt-6">
              ℹ️ 「活跃」模式下每条群消息都会让模型判断要不要接话，概率不再适用。
            </div>
          )}
        </div>

        <div className="mt-4">
          <Field label="必回关键词" hint={`逗号分隔；她在群里被这样叫时一定接话。人设名字「${cfg.persona.name || '当前人格'}」已自动生效，无需重复填写`}>
            <KeywordsInput value={r.keywords} onChange={(v) => setReply('keywords', v)} />
          </Field>
        </div>

        <div className="mt-5 rounded-2xl bg-cream-100/50 border border-sakura-300/40 p-4 text-xs text-ink-800/70 leading-relaxed">
          判定顺序：被 @ 必回 → 太短/纯表情/命令/链接直接忽略 → 命中名字或关键词必回 → 潜水模式按概率抽样 →
          通过后由模型输出 REPLY / SKIP。想让她更安静就调低概率，想让她多说话就切「活跃」。
        </div>
      </Card>

      <Card title="彩蛋 · 大文豪模式" icon="sparkles">
        <p className="text-sm text-ink-800/60 mb-4">
          一个隐藏彩蛋：群里有人说「启动大文豪模式」时，接下来 N 条回复自动改用华丽辞藻、
          长段落、比喻拟人排比等修辞，像在写诗一样。<b>仅对 Gemini 模型生效</b>，
          其他模型时触发词被当作普通聊天，不会触发任何特殊行为。
        </p>

        {/* 判断当前是不是 Gemini —— 和后端 engine.ts 逻辑对齐 */}
        {(() => {
          const active = cfg.providers.find((p) => p.id === cfg.activeLLM?.providerId);
          const modelId = cfg.activeLLM?.modelId ?? '';
          const isGemini = active?.protocol === 'gemini-generate'
            || (!!modelId && /gemini/i.test(modelId));
          return (
            !isGemini && (
              <div className="rounded-2xl bg-sand-100/60 border border-sand-300/60 p-3 text-xs text-sand-700 mb-4">
                ⚠️ 当前激活的大模型是 <b>{active?.name ?? active?.id ?? '(未配置)'}</b> / <code>{modelId || '(未配置模型)'}</code>，
                不是 Gemini。开启后触发词不会触发任何特殊行为，但开关本身仍可保存，
                切到 Gemini 模型后自动生效。
              </div>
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

        <div className="grid md:grid-cols-2 gap-4 mt-5">
          <Field label="每次「启动」触发几条华丽回复" hint="1-10">
            <input
              className="input" type="number" min={1} max={10}
              value={cfg.reply?.writerMode?.replies ?? 2}
              onChange={(e) => setReply('writerMode', {
                enabled: !!cfg.reply?.writerMode?.enabled,
                replies: Math.max(1, Math.min(10, +e.target.value)),
                trigger: cfg.reply?.writerMode?.trigger ?? '启动?大文豪模式|大文豪模式|文豪模式|进入大文豪',
              })}
            />
          </Field>
          <Field label="触发词（正则）" hint="默认匹配「启动大文豪模式 / 文豪模式 / 进入大文豪」">
            <input
              className="input"
              value={cfg.reply?.writerMode?.trigger ?? '启动?大文豪模式|大文豪模式|文豪模式|进入大文豪'}
              onChange={(e) => setReply('writerMode', {
                enabled: !!cfg.reply?.writerMode?.enabled,
                replies: cfg.reply?.writerMode?.replies ?? 2,
                trigger: e.target.value,
              })}
            />
          </Field>
        </div>

        <div className="mt-4 rounded-2xl bg-cream-100/50 border border-sakura-300/40 p-4 text-xs text-ink-800/70 leading-relaxed">
          使用方法：在群里跟她说「启动大文豪模式」或任何匹配触发词的话，
          她接下来 N 条回复（N=上面配置的值）会突然变得诗兴大发，像被点了写作 BUFF 一样，
          用完自动恢复正常。说「文豪模式」被触发词匹配到时，那一条消息本身如果被判定为该回，
          也会走文豪风格（第一次可能会看到"哦？怎么突然变诗人了"的过渡感）。
        </div>
      </Card>

      <Card title="情绪状态机" icon="heart">
        <p className="text-sm text-ink-800/60 mb-4">
          让她有自己的心情，而不是每条消息都一个语气。心情 / 压力 / 疲惫会随聊天慢慢变化，
          而且<b>好感是按人分开记的</b>——谁惹她不高兴只算在谁头上，不会迁怒别人。
        </p>
        <Checkbox label="启用情绪状态机" checked={cfg.mood.enabled} onChange={(v) => setMood('enabled', v)} />
        <div className="mt-4 rounded-2xl bg-cream-100/50 border border-sakura-300/40 p-4 text-xs text-ink-800/70 leading-relaxed">
          五档情绪：日常 / 低落 / 生气 / 撒娇 / 困倦。状态只影响语气，不会把分数说出来；
          长时间没人说话会慢慢回到基线。状态持久化在 <code className="bg-white/70 px-1 rounded">server/data/mood.json</code>。
        </div>
      </Card>

      <Card title="主动搭话" icon="sparkles">
        <p className="text-sm text-ink-800/60 mb-4">
          群里安静太久时，她自己找话说一句。只会在有聊天记录的群里发生，且不会刷屏。
        </p>
        <Checkbox label="启用主动搭话" checked={p.enabled} onChange={(v) => setProactive('enabled', v)} />

        <div className="grid md:grid-cols-3 gap-4 mt-5">
          <Field label="扫描间隔（分钟）" hint="1-120">
            <input
              className="input" type="number" min={1} max={120}
              value={p.checkIntervalMinutes}
              onChange={(e) => setProactive('checkIntervalMinutes', Math.max(1, Math.min(120, +e.target.value)))}
            />
          </Field>
          <Field label="群安静多久才开口（分钟）" hint="5-1440">
            <input
              className="input" type="number" min={5} max={1440}
              value={p.minIdleMinutes}
              onChange={(e) => setProactive('minIdleMinutes', Math.max(5, Math.min(1440, +e.target.value)))}
            />
          </Field>
          <Field label="距她上次发言（分钟）" hint="10-2880">
            <input
              className="input" type="number" min={10} max={2880}
              value={p.cooldownMinutes}
              onChange={(e) => setProactive('cooldownMinutes', Math.max(10, Math.min(2880, +e.target.value)))}
            />
          </Field>
          <Field label="活跃时段开始（点）" hint="0-23">
            <input
              className="input" type="number" min={0} max={23}
              value={p.awakeStart}
              onChange={(e) => setProactive('awakeStart', Math.max(0, Math.min(23, +e.target.value)))}
            />
          </Field>
          <Field label="活跃时段结束（点）" hint="1-24">
            <input
              className="input" type="number" min={1} max={24}
              value={p.awakeEnd}
              onChange={(e) => setProactive('awakeEnd', Math.max(1, Math.min(24, +e.target.value)))}
            />
          </Field>
          <Field label="每次触发概率（%）" hint="0-100">
            <input
              className="input" type="number" min={0} max={100} step={5}
              value={Math.round(p.probability * 100)}
              onChange={(e) => setProactive('probability', Math.max(0, Math.min(100, +e.target.value)) / 100)}
            />
          </Field>
          <Field label="每群每天最多（次）" hint="1-20">
            <input
              className="input" type="number" min={1} max={20}
              value={p.maxPerDay}
              onChange={(e) => setProactive('maxPerDay', Math.max(1, Math.min(20, +e.target.value)))}
            />
          </Field>
        </div>

        <div className="mt-5 rounded-2xl bg-cream-100/50 border border-sakura-300/40 p-4 text-xs text-ink-800/70 leading-relaxed">
          触发条件：当前在活跃时段 → 群安静超过设定分钟数 → 距她上次发言超过冷却时间 → 按概率命中 → 当天未超过上限。
          <br />注意：只对「机器人收到过消息」的群生效，重启后需要等群里有新消息才会重新纳入。
        </div>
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
      <Card title="日记（带锁）" icon="inner">
        <p className="text-sm text-ink-800/60 mb-4">
          不是每天写。只有发生让她特别开心、委屈、无奈，或者关于你的重要时刻，才会记一篇（触发 / 当时的判断 / 复盘 / 以后怎么做）。
          聊天里她不会提这件事。
        </p>
        <Checkbox label="启用日记" checked={inner.diary} onChange={(v) => setInner('diary', v)} />

        <div className="grid md:grid-cols-2 gap-4 mt-5">
          <Field label="群里可查看日记的 QQ 号" hint="多个用逗号分隔；私聊默认可用，留空 = 群里谁都看不了">
            <input
              className="input"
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

        <div className="mt-4 rounded-2xl bg-cream-100/50 border border-sakura-300/40 p-4 text-xs text-ink-800/70 leading-relaxed">
          查看方式只有一种：在聊天里发 <code className="bg-white/70 px-1 rounded">/read note</code>（可加关键词，如
          <code className="bg-white/70 px-1 rounded">/read note 白切鸡</code>）。控制台不展示日记内容。
        </div>
      </Card>

      <Card title="自我进化（草稿箱）" icon="sparkles">
        <p className="text-sm text-ink-800/60 mb-4">
          她可以提议调整自己的性格，但不会自己改人设。草稿会出现在「内心 → 自我进化」里，你点「同意」才生效。
        </p>
        <Checkbox label="启用自我进化" checked={inner.evolution} onChange={(v) => setInner('evolution', v)} />
      </Card>

      <Card title="核心记忆与潜意识" icon="memories">
        <p className="text-sm text-ink-800/60 mb-4">
          核心记忆是一句话钩子（≤30 字），只记强烈情绪和关于你的重要决定；细节放在日记里。
          潜意识会在凌晨把没刻意记的群聊沉淀成一条记忆。
        </p>
        <div className="flex flex-wrap gap-6">
          <Checkbox label="启用核心记忆" checked={inner.coreMemory} onChange={(v) => setInner('coreMemory', v)} />
          <Checkbox label="启用夜间潜意识沉淀" checked={inner.subconscious} onChange={(v) => setInner('subconscious', v)} />
        </div>

        <div className="grid md:grid-cols-3 gap-4 mt-5">
          <Field label="反思间隔（分钟）" hint="1-120，同一会话两次反思的最小间隔">
            <input
              className="input" type="number" min={1} max={120}
              value={inner.reflectIntervalMinutes}
              onChange={(e) => setInner('reflectIntervalMinutes', Math.max(1, Math.min(120, +e.target.value)))}
            />
          </Field>
          <Field label="反思模型 ID" hint="留空 = 跟主模型">
            <input
              className="input"
              placeholder="留空 = 跟主模型"
              value={inner.modelId}
              onChange={(e) => setInner('modelId', e.target.value)}
            />
          </Field>
        </div>

        <div className="mt-4">
          <Checkbox label="启用内心生活（总开关）" checked={inner.enabled} onChange={(v) => setInner('enabled', v)} />
        </div>
      </Card>

      <Card title="数据保存在本地" icon="db">
        <div className="text-xs text-ink-800/70 leading-relaxed space-y-1.5">
          <p>日记、进化草稿、核心记忆全部写在本地 JSON 里，重启服务/重装程序都不会丢：</p>
          <p>
            <code className="bg-white/70 px-1 rounded">server/data/diary.json</code>、
            <code className="bg-white/70 px-1 rounded">evolution.json</code>、
            <code className="bg-white/70 px-1 rounded">core-memory.json</code>
          </p>
          <p>
            安装包运行时数据目录是 <code className="bg-white/70 px-1 rounded">%APPDATA%\RabbitRobot\data</code>，
            卸载也不会删除，直接备份这个目录即可迁移。
          </p>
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
      <Card title="system prompt 注入预算" icon="cpu">
        <p className="text-sm text-ink-800/60 mb-4">
          每轮发给模型的 system prompt 里固定块 + 动态块。下面几项是最容易膨胀、也最值得收敛的。
          调小它们就能明显降低每轮 token 消耗（尤其在群聊密集场景）。
        </p>
        <div className="rounded-2xl bg-cream-100/50 border border-sakura-300/40 p-4 text-xs text-ink-800/70 leading-relaxed">
          提示：这几个值改完直接生效（保存配置后下一轮就用新值）。
          按 token 计费的模型，小一点 = 更省钱；上下文窗口紧张，小一点 = 能塞更多真实对话历史。
        </div>
      </Card>

      <Card title="群聊历史（transcript）" icon="bubble">
        <p className="text-sm text-ink-800/60 mb-4">
          本地存了最近 20 条群聊，但只把下面这个切片注入 system prompt 当"上下文背景"。
          条数太多时模型反而抓不住重点，单条太长会被图片描述刷屏。
        </p>
        <div className="grid md:grid-cols-2 gap-4">
          <Field label="注入条数" hint="2-30">
            <input
              className="input" type="number" min={2} max={30}
              value={t.maxLines}
              onChange={(e) => setReplyTranscript('maxLines', Math.max(2, Math.min(30, +e.target.value)))}
            />
          </Field>
          <Field label="单条最大字符数" hint="20-300">
            <input
              className="input" type="number" min={20} max={300}
              value={t.lineMaxChars}
              onChange={(e) => setReplyTranscript('lineMaxChars', Math.max(20, Math.min(300, +e.target.value)))}
            />
          </Field>
        </div>
        <div className="mt-3 text-xs text-ink-800/60">
          估算 ≈ <b className="text-sky2-600">{transcriptEstTokens}</b> tokens（{t.maxLines}×{t.lineMaxChars}字）。推荐群聊密集时 ≤ 7 × 100。
        </div>
      </Card>

      <Card title="群资料块（印象 / 黑话 / 称呼）" icon="persona">
        <p className="text-sm text-ink-800/60 mb-4">
          从群档案编译出来的一段"这个群是什么样的"。群越多、印象写得越长，这块就越容易长。
          超出上限时从尾部截断，会看到末尾标注「…（群块太长已截断）」。
        </p>
        <div className="grid md:grid-cols-2 gap-4">
          <Field label="群块最大字符数" hint="100-5000">
            <input
              className="input" type="number" min={100} max={5000} step={50}
              value={g.maxBlockChars}
              onChange={(e) => setGroup('maxBlockChars', Math.max(100, Math.min(5000, +e.target.value)))}
            />
          </Field>
        </div>
        <div className="mt-3 text-xs text-ink-800/60">
          估算 ≈ <b className="text-sky2-600">{groupEstTokens}</b> tokens。推荐 ≤ 1200。
        </div>
      </Card>

      <Card title="内心生活（recall）" icon="inner">
        <p className="text-sm text-ink-800/60 mb-4">
          核心记忆 + 相关日记 + 已批准的进化调整，三块合成一段注入。下面两个值决定"取几条"和"总预算"。
          总预算超出时优先保留核心记忆，日记/evolution 从尾部切。
        </p>
        <div className="grid md:grid-cols-2 gap-4">
          <Field label="核心记忆 TopK" hint="1-15">
            <input
              className="input" type="number" min={1} max={15}
              value={inner.coreMemoryTopK}
              onChange={(e) => setInner('coreMemoryTopK', Math.max(1, Math.min(15, +e.target.value)))}
            />
          </Field>
          <Field label="recall 总上限（字符）" hint="100-8000">
            <input
              className="input" type="number" min={100} max={8000} step={50}
              value={inner.recallMaxChars}
              onChange={(e) => setInner('recallMaxChars', Math.max(100, Math.min(8000, +e.target.value)))}
            />
          </Field>
        </div>
        <div className="mt-3 text-xs text-ink-800/60">
          估算 ≈ <b className="text-sky2-600">{innerEstTokens}</b> tokens。推荐 ≤ 1500。
        </div>
      </Card>

      <Card title="参考：其他不可调块（固定 / 已单独控制）" icon="db">
        <div className="text-xs text-ink-800/70 leading-relaxed space-y-1.5">
          <p><b>人格 persona</b>：完整注入，是人设还原度的根本，不建议截断。</p>
          <p><b>mem0 记忆</b>：已经 ownMem topK=5 + relatedMem topK=2，各自单条有长度兜底。</p>
          <p><b>知识库 knowledge</b>：已经 topK=3 + maxChars=500（在「记忆」Tab）。</p>
          <p><b>插件 pluginBlock</b>：各插件自己控制长度，通常 ≤ 500 tokens。</p>
          <p><b>工具 tools</b>：只有工具可用时才注入工具名列表，很短。</p>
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
  const st = m.storage ?? {
    type: 'local' as const,
    endpoint: '',
    region: '',
    bucket: '',
    accessKeyId: '',
    secretAccessKey: '',
    cdnBaseUrl: '',
    keyPrefix: 'bot/media/',
  };
  const setStorage = <K extends keyof BotConfig['media']['storage']>(
    k: K,
    v: BotConfig['media']['storage'][K],
  ) => setMedia('storage', { ...st, [k]: v });
  return (
    <div className="space-y-6">
      <Card title="媒体能力（图片 / 表情包）" icon="eye">
        <p className="text-sm text-ink-800/60 mb-4">
          控制机器人能不能发图、发表情包，以及是否收集群里出现过的图片。识图和生图都比较费 Token，
          关掉就完全不消耗这部分。
        </p>
        <Checkbox label="启用媒体能力" checked={m.enabled} onChange={(x) => setMedia('enabled', x)} />
        {m.enabled && (
          <div className="mt-3">
            <Checkbox
              label="收集并复用群里的表情包 / 图片"
              checked={m.stickers}
              onChange={(x) => setMedia('stickers', x)}
            />
            <p className="text-xs text-ink-800/55 mt-1 ml-6">
              开启后会识别群友发的图片并打标入库，相似场景优先复用，不必重新生成；
              关闭则只允许模型用现成的图片链接发图。
            </p>
          </div>
        )}

        <div className="grid md:grid-cols-2 gap-4 mt-5">
          <Field label="每天最多发几张" hint="0-50，防止刷屏">
            <input
              className="input"
              type="number"
              min={0}
              max={50}
              value={m.maxPerDay}
              onChange={(e) => setMedia('maxPerDay', Number(e.target.value))}
            />
          </Field>
          <Field label="单条回复最多发几张" hint="0-4">
            <input
              className="input"
              type="number"
              min={0}
              max={4}
              value={m.maxPerReply}
              onChange={(e) => setMedia('maxPerReply', Number(e.target.value))}
            />
          </Field>
          <Field label="素材库容量" hint="10-2000，超出淘汰最久未用的">
            <input
              className="input"
              type="number"
              min={10}
              max={2000}
              value={m.librarySize}
              onChange={(e) => setMedia('librarySize', Number(e.target.value))}
            />
          </Field>
          <Field label="图片链接有效期（小时）" hint="QQ 图链会过期，过期后不再复用">
            <input
              className="input"
              type="number"
              min={1}
              max={720}
              value={m.urlTtlHours}
              onChange={(e) => setMedia('urlTtlHours', Number(e.target.value))}
            />
          </Field>
          <Field label="公网地址（可选）" hint="填写后图片会下载到本地并通过 /media 暴露，永不过期">
            <input
              className="input"
              placeholder="https://bot.example.com"
              value={m.publicBaseUrl}
              onChange={(e) => setMedia('publicBaseUrl', e.target.value)}
            />
          </Field>
        </div>

        <div className="mt-4">
          <Checkbox
            label="文字和图片合并成一条发送"
            checked={m.inlineWithText}
            onChange={(x) => setMedia('inlineWithText', x)}
          />
          <p className="text-xs text-ink-800/55 mt-1 ml-6">
            开启后用 Markdown 图文消息一次发完（文字在上、图片在下）；关闭则先发文字、再逐张发图。
            图片需要公网可访问的地址，本地素材请先配置上面的「公网地址」，否则会自动退回分开发送。
          </p>
        </div>

        <div className="mt-6 border-t border-sakura-300/40 pt-5">
          <div className="text-sm font-semibold text-ink-900">图片存储</div>
          <p className="text-xs text-ink-800/55 mt-1 mb-3">
            决定收集到的图片放在哪里。QQ 发图要求公网可访问，推荐用对象存储（URL 长期有效、不占本机带宽）。
          </p>
          <div className="grid md:grid-cols-3 gap-3">
            {[
              {
                id: 'local' as const,
                title: '自建公网',
                desc: '图片存本机 data/media，通过上面的「公网地址」+ /media 暴露。需要公网服务器或内网穿透。',
              },
              {
                id: 's3' as const,
                title: 'S3 兼容存储',
                desc: 'R2 / MinIO / AWS S3 / 腾讯云 COS 等，标准 S3 签名上传。',
              },
              {
                id: 'oss' as const,
                title: '阿里云 OSS',
                desc: '阿里云对象存储，使用 OSS 原生签名（上传通道待接入）。',
              },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStorage('type', opt.id)}
                className={`text-left rounded-2xl border p-4 transition ${
                  st.type === opt.id
                    ? 'border-sakura-400 bg-white/90 shadow-soft'
                    : 'border-sakura-300/40 bg-white/60 hover:bg-white'
                }`}
              >
                <div className="text-sm font-semibold text-ink-900">{opt.title}</div>
                <div className="text-xs text-ink-800/60 mt-1 leading-relaxed">{opt.desc}</div>
              </button>
            ))}
          </div>

          {st.type !== 'local' && (
            <>
              <div className="grid md:grid-cols-2 gap-4 mt-4">
                <Field
                  label="Endpoint"
                  hint={st.type === 'oss' ? '如 https://oss-cn-hangzhou.aliyuncs.com' : '如 https://xxx.r2.cloudflarestorage.com'}
                >
                  <input
                    className="input"
                    placeholder={st.type === 'oss' ? 'https://oss-cn-hangzhou.aliyuncs.com' : 'https://s3.example.com'}
                    value={st.endpoint}
                    onChange={(e) => setStorage('endpoint', e.target.value)}
                  />
                </Field>
                <Field
                  label="Region"
                  hint={st.type === 'oss' ? '如 oss-cn-hangzhou' : '如 auto / us-east-1'}
                >
                  <input
                    className="input"
                    placeholder={st.type === 'oss' ? 'oss-cn-hangzhou' : 'auto'}
                    value={st.region}
                    onChange={(e) => setStorage('region', e.target.value)}
                  />
                </Field>
                <Field label="Bucket">
                  <input
                    className="input"
                    value={st.bucket}
                    onChange={(e) => setStorage('bucket', e.target.value)}
                  />
                </Field>
                <Field label="公开访问域名 / CDN" hint="桶绑定的公网域名，用来拼图片 URL">
                  <input
                    className="input"
                    placeholder="https://cdn.example.com"
                    value={st.cdnBaseUrl}
                    onChange={(e) => setStorage('cdnBaseUrl', e.target.value)}
                  />
                </Field>
                <Field label="Access Key ID">
                  <input
                    className="input"
                    value={st.accessKeyId}
                    onChange={(e) => setStorage('accessKeyId', e.target.value)}
                  />
                </Field>
                <Field label={st.type === 'oss' ? 'AccessKey Secret' : 'Secret Access Key'}>
                  <input
                    className="input"
                    type="password"
                    value={st.secretAccessKey}
                    onChange={(e) => setStorage('secretAccessKey', e.target.value)}
                  />
                </Field>
                <Field label="对象键前缀" hint="便于和桶里其他文件区分">
                  <input
                    className="input"
                    value={st.keyPrefix}
                    onChange={(e) => setStorage('keyPrefix', e.target.value)}
                  />
                </Field>
              </div>
              <div className="mt-3 text-xs rounded-2xl p-3 border border-sky2-300/50 bg-sky2-100/40 text-sky2-700">
                ℹ️ 配置项已就位，{st.type === 'oss' ? 'OSS 原生签名' : 'S3'} 上传通道还在接入中。
                填写后图片会使用「公开访问域名」拼 URL，上传实现补齐后即可自动工作。
              </div>
            </>
          )}
        </div>

        <div className="mt-4 rounded-2xl bg-cream-100/50 border border-sakura-300/40 p-4 text-xs text-ink-800/70 leading-relaxed">
          QQ 群发图只接受公网 URL，本地文件发不出去。不填「公网地址」时复用 QQ 原始图链，
          超过有效期就不再使用；填了则会在本地备份并通过 <code>/media</code> 提供，可长期复用。
          {!m.enabled && (
            <>
              <br />
              当前已关闭：机器人不会发送任何图片 / 表情包，也不会收集群里的图片。
            </>
          )}
        </div>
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
      <Card title="语音回复（TTS）" icon="bubble">
        <p className="text-sm text-ink-800/60 mb-4">
          被 @ 或私聊时，按概率把回复再念一遍发给对方。文字照常先发，语音合成失败只影响这一条语音，
          不会影响正常聊天。主引擎二选一：MiMo 上传音频复刻，或 Fish Audio 自己填 Key 和音色 ID；
          两者都没配好时自动回退 Edge。
        </p>
        <Checkbox label="启用语音回复" checked={t.enabled} onChange={(x) => setTts('enabled', x)} />

        {t.enabled && (
          <>
            <div className="grid md:grid-cols-3 gap-4 mt-5">
              <Field label="触发概率（%）" hint="只对 @ / 私聊生效，0 = 从不发">
                <input
                  className="input"
                  type="number"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round((t.probability ?? 0) * 100)}
                  onChange={(e) => setTts('probability', Math.min(1, Math.max(0, Number(e.target.value) / 100)))}
                />
              </Field>
              <Field label="每天最多几条语音" hint="0-100，防刷屏">
                <input
                  className="input"
                  type="number"
                  min={0}
                  max={100}
                  value={t.maxPerDay}
                  onChange={(e) => setTts('maxPerDay', Number(e.target.value))}
                />
              </Field>
              <Field label="超过多少字不念" hint="太长只发文字，避免语音拖很久">
                <input
                  className="input"
                  type="number"
                  min={10}
                  max={500}
                  value={t.maxChars}
                  onChange={(e) => setTts('maxChars', Number(e.target.value))}
                />
              </Field>
            </div>

            <div className="mt-5">
              <div className="text-xs text-ink-800/70 mb-1">合成引擎（二选一）</div>
              <div className="flex flex-wrap gap-2">
                {([
                  { id: 'mimo' as const, label: 'MiMo 声音复刻（上传音频）' },
                  { id: 'fish' as const, label: 'Fish Audio（Key + 音色 ID）' },
                ]).map((x) => (
                  <button
                    key={x.id}
                    type="button"
                    onClick={() => setTts('engine', x.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs border transition ${
                      t.engine === x.id
                        ? 'bg-sakura-400 text-white border-sakura-400'
                        : 'bg-white/60 text-ink-800/60 border-sakura-300/40 hover:bg-white'
                    }`}
                  >
                    {x.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-5 rounded-2xl border border-sakura-300/40 bg-cream-100/40 p-4">
              <div className="text-sm font-semibold text-ink-900">试听</div>
              <p className="text-xs text-ink-800/55 mt-1">
                用当前设置合成一句（不用先保存）；优先用上面选的模型，没选或失败就用 Edge。
              </p>
              <div className="flex flex-col sm:flex-row gap-2 mt-3">
                <input
                  className="input flex-1"
                  value={previewText}
                  maxLength={200}
                  onChange={(e) => setPreviewText(e.target.value)}
                  placeholder="输入试听文本"
                />
                <button
                  type="button"
                  className="btn-primary disabled:opacity-60"
                  disabled={previewing || !previewText.trim()}
                  onClick={preview}
                >
                  {previewing ? '合成中…' : '▶ 试听'}
                </button>
              </div>
              {previewErr && <div className="text-xs text-red-500 mt-2">试听失败：{previewErr}</div>}
            </div>

            {t.engine === 'mimo' && (
            <div className="mt-6 border-t border-sakura-300/40 pt-5">
              <div className="text-sm font-semibold text-ink-900">MiMo 声音复刻（模型来自「模型设置」）</div>
              <p className="text-xs text-ink-800/55 mt-1 mb-3">
                只在这里选择 Provider 和模型；API 地址、Key、模型列表都在「模型设置」里维护。
                留空或调用失败时自动用下面的 Edge TTS 兜底。
              </p>
              <div className="grid md:grid-cols-2 gap-4">
                <Field label="Provider">
                  <select
                    className="input"
                    value={sel.providerId}
                    onChange={(e) => {
                      const id = e.target.value;
                      const p = cfg.providers.find((x) => x.id === id);
                      const first = p?.models.find((m) => /tts|audio|speech|voice/i.test(m.id)) ?? p?.models[0];
                      setTtsProvider('providerId', id);
                      setTtsProvider('modelId', id ? first?.id ?? '' : '');
                    }}
                  >
                    <option value="">不使用（走 Edge）</option>
                    {cfg.providers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}{p.apiKey ? '' : '（未配置 Key）'}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="模型" hint="做声音复刻请选 mimo-v2.5-tts-voiceclone">
                  <select
                    className="input"
                    value={sel.modelId}
                    disabled={!provider}
                    onChange={(e) => setTtsProvider('modelId', e.target.value)}
                  >
                    <option value="">{provider ? '请选择模型' : '先选 Provider'}</option>
                    {models.map((m) => (
                      <option key={m.id} value={m.id}>{m.id}</option>
                    ))}
                  </select>
                </Field>
                {!isClone && (
                  <Field
                    label="音色"
                    hint={isMimoProvider ? '官方预置 9 个音色，默认 mimo_default（中文集群 = 冰糖）' : '填服务商提供的音色 ID'}
                  >
                    {isMimoProvider ? (
                      <select
                        className="input"
                        value={sel.voice}
                        onChange={(e) => setTtsProvider('voice', e.target.value)}
                      >
                        {!MIMO_VOICES.some((v) => v.id === sel.voice) && (
                          <option value={sel.voice}>{sel.voice || '未选择'}</option>
                        )}
                        {MIMO_VOICES.map((v) => (
                          <option key={v.id} value={v.id}>{v.label}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        className="input"
                        value={sel.voice}
                        onChange={(e) => setTtsProvider('voice', e.target.value)}
                        placeholder="服务商音色 ID"
                      />
                    )}
                  </Field>
                )}
                <Field label="风格 / 语气（可选）" hint="如「用温柔撒娇的语气说」，部分模型支持">
                  <input
                    className="input"
                    value={sel.style}
                    onChange={(e) => setTtsProvider('style', e.target.value)}
                    placeholder="用温柔撒娇的语气说"
                  />
                </Field>
                <div className="md:col-span-2">
                    <Field label="参考音频（声音复刻）" hint="10-30 秒干净人声，mp3 / wav，≤7MB；上传后自动切换到 voiceclone 模型">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          ref={fileRef}
                          type="file"
                          accept=".mp3,.wav,audio/mpeg,audio/wav"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void uploadSample(f);
                            e.currentTarget.value = '';
                          }}
                        />
                        <button
                          type="button"
                          className="btn-ghost"
                          disabled={uploading}
                          onClick={() => fileRef.current?.click()}
                        >
                          {uploading ? '上传中…' : sel.sampleFile ? '重新上传' : '上传参考音频'}
                        </button>
                        {sel.sampleFile && (
                          <button type="button" className="btn-ghost" onClick={playSample}>▶ 试听样本</button>
                        )}
                        <span className="text-[11px] text-ink-800/50 truncate">
                          {sel.sampleFile || '未上传'}
                        </span>
                      </div>
                      {sampleErr && <div className="text-xs text-red-500 mt-1">{sampleErr}</div>}
                    </Field>
                </div>
              </div>
              {provider && !models.length && (
                <p className="text-xs text-ink-800/55 mt-2">
                  这个 Provider 还没有模型列表，先去「模型设置」点一次发现模型。
                </p>
              )}
            </div>
            )}

            {t.engine === 'fish' && (
            <div className="mt-6 border-t border-sakura-300/40 pt-5">
              <div className="text-sm font-semibold text-ink-900">Fish Audio</div>
              <p className="text-xs text-ink-800/55 mt-1 mb-3">
                在 fish.audio 克隆好音色后，把 API Key 和音色 ID 填进来。音色只需创建一次，
                后续请求只传 ID；模型固定用免费的 s2.1-pro-free。未配置或调用失败时回退 Edge。
              </p>
              <div className="grid md:grid-cols-2 gap-4">
                <Field label="API Key" hint="fish.audio → 设置 → API Keys">
                  <SecretInput
                    value={fish.apiKey}
                    onChange={(v) => setTtsFish('apiKey', v)}
                    placeholder="fish-..."
                  />
                </Field>
                <Field label="音色 ID" hint="音色页 URL 里那串 32 位 ID（reference_id）">
                  <input
                    className="input"
                    value={fish.voiceId}
                    onChange={(e) => setTtsFish('voiceId', e.target.value)}
                    placeholder="020ffcdd01c94d97a171abbddcdb7f17"
                  />
                </Field>
              </div>
            </div>
            )}

            <div className="mt-6 border-t border-sakura-300/40 pt-5">
              <div className="text-sm font-semibold text-ink-900">Edge TTS（免费兜底）</div>
              <p className="text-xs text-ink-800/55 mt-1 mb-3">
                微软 Edge 的在线朗读服务，不需要 Key。主引擎未配置或调用失败时自动使用。
              </p>
              <div className="grid md:grid-cols-2 gap-4">
                <Field label="音色" hint="可填任意微软语音 ShortName">
                  <input
                    className="input"
                    list="tts-edge-voices"
                    value={edge.voice}
                    onChange={(e) => setTtsEdge('voice', e.target.value)}
                  />
                  <datalist id="tts-edge-voices">
                    <option value="zh-CN-XiaoxiaoNeural">晓晓 · 女 · 温柔自然</option>
                    <option value="zh-CN-XiaoyiNeural">晓伊 · 女 · 活泼</option>
                    <option value="zh-CN-YunxiNeural">云希 · 男 · young</option>
                    <option value="zh-CN-YunjianNeural">云健 · 男 · 沉稳</option>
                    <option value="zh-CN-YunyangNeural">云扬 · 男 · 播音</option>
                    <option value="zh-CN-liaoning-XiaobeiNeural">小北 · 女 · 东北话</option>
                    <option value="zh-CN-shaanxi-XiaoniNeural">小妮 · 女 · 陕西话</option>
                    <option value="zh-TW-HsiaoChenNeural">晓臻 · 女 · 台湾腔</option>
                  </datalist>
                </Field>
                <Field label="语速" hint="如 +10% 更快、-10% 更慢">
                  <input
                    className="input"
                    value={edge.rate}
                    onChange={(e) => setTtsEdge('rate', e.target.value)}
                  />
                </Field>
                <Field label="音调" hint="如 +5Hz 更高、-5Hz 更低">
                  <input
                    className="input"
                    value={edge.pitch}
                    onChange={(e) => setTtsEdge('pitch', e.target.value)}
                  />
                </Field>
                <Field label="音量" hint="如 +10% 更响、-10% 更轻">
                  <input
                    className="input"
                    value={edge.volume}
                    onChange={(e) => setTtsEdge('volume', e.target.value)}
                  />
                </Field>
              </div>
            </div>

            <div className="mt-4 rounded-2xl bg-cream-100/50 border border-sakura-300/40 p-4 text-xs text-ink-800/70 leading-relaxed">
              当前生效引擎：
              <b>
                {t.engine === 'fish'
                  ? (fish.apiKey && fish.voiceId
                    ? `Fish Audio · ${fish.voiceId}`
                    : 'Fish Audio（未配置，先用 Edge）')
                  : (useProvider
                    ? `${provider?.name} · ${sel.modelId}${isClone
                      ? (sel.sampleFile ? ' · 声音复刻' : ' · 未上传参考音频')
                      : ` · ${sel.voice || '默认音色'}`}`
                    : 'MiMo（未选模型，先用 Edge）')}
              </b>
              {t.engine === 'mimo' && !!sel.providerId && !sel.modelId && '（还没选模型，先用 Edge）'}
              {t.engine === 'mimo' && provider && !provider.apiKey && '（该 Provider 没有 Key，先用 Edge）'}
              <br />
              语音以 mp3 直接上传到 QQ，不需要公网地址；单条超过 5MB 会被 QQ 拒绝，正常短句不会。
            </div>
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
      <Card title="识图（视觉模型）" icon="eye">
        <p className="text-sm text-ink-800/60 mb-4">
          群友发的图片会先交给视觉模型转成一段文字描述，再拼进聊天内容——主模型不需要支持多模态，也能"看懂"图。
        </p>
        <Checkbox label="启用识图" checked={v.enabled} onChange={(x) => setVision('enabled', x)} />

        <div className="grid md:grid-cols-2 gap-3 mt-4">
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
            <button
              key={opt.id}
              type="button"
              onClick={() => setVision('mode', opt.id)}
              className={`text-left rounded-2xl border p-4 transition ${
                v.mode === opt.id
                  ? 'border-sakura-400 bg-white/90 shadow-soft'
                  : 'border-sakura-300/40 bg-white/60 hover:bg-white'
              }`}
            >
              <div className="text-sm font-semibold text-ink-900">{opt.title}</div>
              <div className="text-xs text-ink-800/60 mt-1 leading-relaxed">{opt.desc}</div>
            </button>
          ))}
        </div>

        <div className="mt-4 rounded-2xl bg-cream-100/50 border border-sakura-300/40 p-4 text-xs text-ink-800/70 leading-relaxed">
          视觉输入比文本贵得多（一张图通常几百到上千 token）。建议单独配一个便宜的视觉模型，
          并把「每条消息最多识几张」控制在 1~2 张。同一张图只识一次，重复转发不会重复计费。
        </div>

        <div className="grid md:grid-cols-2 gap-4 mt-5">
          {v.mode === 'caption' ? (
            <>
              <Field label="视觉 Provider" hint="留空 = 跟随主模型">
                <select
                  className="input"
                  value={v.providerId}
                  onChange={(e) => setVision('providerId', e.target.value)}
                >
                  <option value="">跟随主模型</option>
                  {cfg.providers.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </Field>

              <Field label="视觉模型 ID" hint="如 qwen-vl-max / glm-4v-flash">
                <input
                  className="input"
                  list="vision-models"
                  placeholder="留空 = 跟随主模型"
                  value={v.modelId}
                  onChange={(e) => setVision('modelId', e.target.value)}
                />
                <datalist id="vision-models">
                  {modelOptions.map((m) => <option key={m.id} value={m.id} />)}
                </datalist>
              </Field>
            </>
          ) : (
            <div className="md:col-span-2 text-xs rounded-2xl p-3 border border-sky2-300/50 bg-sky2-100/40 text-sky2-700">
              ℹ️ 你当前选的是「图片直传」模式，图片会直接发给主模型处理，不需要单独配置视觉 Provider / 视觉模型。
              <br />
              如果想让主模型保持纯文本（deepseek 等），切到「先转述再发送」模式就能在上面配置了。
            </div>
          )}

          <Field label="每条消息最多识几张" hint="1-4，默认 1">
            <input
              className="input" type="number" min={1} max={4}
              value={v.maxImages}
              onChange={(e) => setVision('maxImages', Math.max(1, Math.min(4, +e.target.value)))}
            />
          </Field>
        </div>

        <div className="mt-4">
          <Field label="识图提示词" hint="「转述」模式使用；图片直传时不需要">
            <textarea
              className="input" rows={4}
              value={v.prompt}
              onChange={(e) => setVision('prompt', e.target.value)}
            />
          </Field>
        </div>

        <div className="mt-5 rounded-2xl bg-cream-100/50 border border-sakura-300/40 p-4 text-xs text-ink-800/70 leading-relaxed">
          流程：收到带图消息 → 下载图片（≤8MB）→ 直传主模型，或先用视觉模型生成描述 → 再正常回复。
          图片直传失败（主模型不支持多模态）时会自动退回「转述」，不会丢消息。
        </div>
      </Card>
    </div>
  );
}

function ErrHint({ text }: { text: string }) {
  return <div className="text-[11px] mt-1 text-red-500">⚠ {text}</div>;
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
      <Card title="人格模式" icon="persona">
        <div className="flex items-center gap-2 mb-3">
          <button
            className={`chip ${personaMode === 'structured' ? 'bg-sakura-500/30 text-sakura-700 ring-2 ring-sakura-400' : 'bg-ink-800/5 text-ink-800/60'}`}
            onClick={() => setPersonaMode('structured')}
          >
            🎯 结构化人格卡
          </button>
          <button
            className={`chip ${personaMode === 'emergent' ? 'bg-violet-500/30 text-violet-700 ring-2 ring-violet-400' : 'bg-ink-800/5 text-ink-800/60'}`}
            onClick={() => {
              setPersonaMode('emergent');
              // 切模式时自动把 persona.name 同步到 emergentPersona.name
              if (!emergentPersona?.name || emergentPersona.name !== cfg.name) {
                setEmergentPersona({ ...ep, name: cfg.name });
              }
            }}
          >
            🌱 人格自成长
          </button>
        </div>
        <p className="text-xs text-ink-800/60 leading-relaxed">
          <b>结构化人格卡</b>（默认）：用五维分数 + 规则 + 禁词 + 示例对话精确刻画，适合需要严格控制人设的场景。
          <br />
          <b>人格自成长</b>：极简自然语言描述（给感觉不给规则），承认模型原生的"性格瑕疵"，让人格从真实群聊记忆中自然涌现。System Prompt 更短，更像真人。
        </p>
      </Card>

      {/* ==================== Structured 模式（原有的，完全不动） ==================== */}
      {personaMode === 'structured' && (
        <>
        {/* 当前运行人格 */}
        <Card title={`当前运行中的人格：${cfg.name}`} icon="persona">
        <div className="flex items-start justify-between gap-4">
          <div className="text-sm text-ink-800/70 leading-relaxed flex-1">
            {cfg.oneLineIntro || cfg.backstory.slice(0, 120) + (cfg.backstory.length > 120 ? '...' : '')}
          </div>
          <div className="flex gap-2 shrink-0">
            <button className="btn-ghost" onClick={previewPrompt}>
              {previewLoading ? '编译中…' : <><Icon name="search" /> 预览 System Prompt</>}
            </button>
          </div>
        </div>
      </Card>

      {/* AI 人格解析 */}
      <Card title="AI 人格解析" icon="robot">
        <p className="text-xs text-ink-800/60 mb-3">
          把一整段你想要的人格描述粘贴进来（可以是小说角色卡、游戏设定、或者自由文字），大模型会自动把它整理成下面的结构化配置。
        </p>

        <textarea
          className="textarea"
          rows={6}
          value={parseText}
          onChange={(e) => { setParseText(e.target.value); setParsedPersona(null); setParseErr(''); }}
          placeholder={`比如：我想要一个 AI 助手，名字叫小樱，外表像 14 岁的魔法少女，说话很温柔但有时候会有点小迷糊...`}
        />

        <div className="flex items-center gap-3 mt-3">
          <button
            className="btn-primary !py-1.5 !px-4 text-sm"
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
            {parseLoading ? '解析中…' : <><Icon name="robot" size={16} /> AI 解析</>}
          </button>
          <button
            className="btn-ghost !py-1.5 !px-3 text-sm"
            onClick={() => { setParseText(''); setParsedPersona(null); setParseErr(''); }}
          >
            清空
          </button>
          <span className="text-[11px] text-ink-800/50">会使用当前激活的大模型进行解析</span>
        </div>

        {parseErr && (
          <div className="mt-3 text-sm text-red-500 bg-red-50/60 rounded-xl px-3 py-2 border border-red-200/60">
            ⚠ {parseErr}
          </div>
        )}

        {/* 解析结果预览 + 确认覆盖 */}
        {parsedPersona && (
          <div className="mt-4 rounded-2xl bg-gradient-to-br from-cream-100/80 to-sky2-300/20 border border-sakura-300/50 overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 bg-white/50 border-b border-sakura-300/40">
              <div className="text-sm font-semibold text-ink-900">✅ 解析完成，预览如下</div>
              <span className="text-[11px] text-ink-800/50">这是 AI 总结的草稿，请确认后再覆盖</span>
            </div>

            <div className="p-4 text-[12px] text-ink-800 space-y-2.5 leading-relaxed">
              <div className="flex gap-4 flex-wrap">
                <span className="chip bg-sakura-500/20 text-sakura-600 font-semibold">{parsedPersona.name}</span>
                <span className="text-ink-800/60">{parsedPersona.gender} · {parsedPersona.species}</span>
                <span className="text-ink-800/50">{parsedPersona.age}</span>
              </div>
              <div>
                <span className="font-semibold text-ink-900">一句话：</span>{parsedPersona.oneLineIntro}
              </div>
              <div>
                <span className="font-semibold text-ink-900">说话语气：</span>{parsedPersona.speech.tone}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(['openness','agreeableness','extroversion','conscientiousness','neuroticism'] as const).map((t) => (
                  <span key={t} className="chip bg-white/80 text-ink-700">
                    {({ openness:'开放', agreeableness:'宜人', extroversion:'外向', conscientiousness:'尽责', neuroticism:'神经质' } as const)[t]} {parsedPersona.traits[t]}
                  </span>
                ))}
              </div>
              <div className="text-ink-800/70">
                <span className="font-semibold text-ink-900">背景故事：</span>
                {parsedPersona.backstory.length > 180 ? parsedPersona.backstory.slice(0, 180) + '...' : parsedPersona.backstory}
              </div>
              <div className="text-ink-800/70">
                <span className="font-semibold text-ink-900">群里身份：</span>{parsedPersona.relationship.groupRole}
                {' · '}
                <span className="font-semibold text-ink-900">对用户：</span>{parsedPersona.relationship.attitudeToUsers}
              </div>
              <div className="flex flex-wrap gap-1">
                <span className="text-ink-800/50 mr-1">口头禅:</span>
                {parsedPersona.speech.prefixes.slice(0,3).map((x,i) => <span key={'p'+i} className="chip bg-sky2-200/60 text-sky2-700">{x}</span>)}
                {parsedPersona.speech.suffixes.slice(0,3).map((x,i) => <span key={'s'+i} className="chip bg-sky2-200/60 text-sky2-700">{x}</span>)}
                <span className="text-ink-800/50 ml-2 mr-1">示例对话 {parsedPersona.examples.length} 组</span>
              </div>
            </div>

            <div className="flex items-center justify-between px-4 py-3 bg-white/60 border-t border-sakura-300/40 gap-3">
              <span className="text-[11px] text-ink-800/50">⚠ 覆盖后当前手动编辑的人格会被全部替换，建议先确认</span>
              <div className="flex gap-2">
                <button
                  className="btn-ghost !py-1.5 !px-3 text-xs"
                  onClick={() => setParsedPersona(null)}
                >
                  放弃
                </button>
                <button
                  className="btn-primary !py-1.5 !px-4 text-xs"
                  onClick={() => {
                    setPersona(parsedPersona);
                    setParsedPersona(null);
                    setParseText('');
                  }}
                >
                  ✅ 确认覆盖到当前人格
                </button>
              </div>
            </div>
          </div>
        )}
      </Card>

      {/* 基础身份 */}
      <Card title="基础身份" icon="sparkles">
        <div className="grid md:grid-cols-2 gap-4">
          <Field label="名字（自称）">
            <input className="input" value={cfg.name} onChange={(e) => setPersona({ ...cfg, name: e.target.value })} placeholder="小兔" />
          </Field>
          <Field label="年龄感">
            <input className="input" value={cfg.age} onChange={(e) => setPersona({ ...cfg, age: e.target.value })} placeholder="外表像 16 岁" />
          </Field>
          <Field label="性别/人格倾向">
            <select className="select" value={cfg.gender} onChange={(e) => setPersona({ ...cfg, gender: e.target.value as any })}>
              <option value="女">女</option>
              <option value="男">男</option>
              <option value="无性">无性</option>
              <option value="可切换">可切换</option>
            </select>
          </Field>
          <Field label="物种/身份设定">
            <input className="input" value={cfg.species} onChange={(e) => setPersona({ ...cfg, species: e.target.value })} placeholder="AI 魔法少女" />
          </Field>
        </div>
        <Field label="一句话自我介绍">
          <input
            className="input mt-3"
            value={cfg.oneLineIntro}
            onChange={(e) => setPersona({ ...cfg, oneLineIntro: e.target.value })}
            placeholder="我是小兔，一只会聊天的魔法少女"
          />
        </Field>
        <Field label="背景故事">
          <textarea
            className="textarea mt-3"
            rows={3}
            value={cfg.backstory}
            onChange={(e) => setPersona({ ...cfg, backstory: e.target.value })}
            placeholder="小兔是一只来自魔法世界的小兔子…"
          />
        </Field>
      </Card>

      {/* 性格五维 */}
      <Card title="性格五维（1-10，数字越大越明显）" icon="cpu">
        <div className="space-y-4">
          <TraitSlider label="开放性" hint="1→保守务实 / 10→跳脱爱幻想" value={cfg.traits.openness} onChange={(v) => setTrait('openness', v)} />
          <TraitSlider label="宜人性" hint="1→毒舌冷淡 / 10→温柔体贴" value={cfg.traits.agreeableness} onChange={(v) => setTrait('agreeableness', v)} />
          <TraitSlider label="外向性" hint="1→安静少言 / 10→主动搭话" value={cfg.traits.extroversion} onChange={(v) => setTrait('extroversion', v)} />
          <TraitSlider label="尽责性" hint="1→随性迷糊 / 10→严谨靠谱" value={cfg.traits.conscientiousness} onChange={(v) => setTrait('conscientiousness', v)} />
          <TraitSlider label="神经质" hint="1→淡定从容 / 10→敏感脆弱" value={cfg.traits.neuroticism} onChange={(v) => setTrait('neuroticism', v)} />
        </div>
      </Card>

      {/* 说话风格 */}
      <Card title="说话风格" icon="bubble">
        <Field label="语气总描述（越具体越好）">
          <textarea
            className="textarea"
            rows={2}
            value={cfg.speech.tone}
            onChange={(e) => setSpeech('tone', e.target.value)}
            placeholder="温柔甜妹，偶尔会有点小迷糊，但关键时刻很靠谱"
          />
        </Field>
        <div className="grid md:grid-cols-2 gap-4 mt-4">
          <Field label="句首口头禅（逗号分隔）" hint="随机挑一个放句首">
            <input
              className="input"
              value={cfg.speech.prefixes.join('，')}
              onChange={(e) => setSpeech('prefixes', splitCn(e.target.value))}
              placeholder="嗯嗯，那个…，诶？"
            />
          </Field>
          <Field label="句尾口头禅（逗号分隔）" hint="随机挑一个放句尾">
            <input
              className="input"
              value={cfg.speech.suffixes.join('，')}
              onChange={(e) => setSpeech('suffixes', splitCn(e.target.value))}
              placeholder="哦～，呢，的说，呀"
            />
          </Field>
          <Field label="常用颜文字（空格或逗号分隔）">
            <input
              className="input"
              value={cfg.speech.emoticons.join(' ')}
              onChange={(e) => setSpeech('emoticons', e.target.value.split(/[\s,，]+/).filter(Boolean))}
              placeholder="(｡•̀ᴗ-)✧ (◕ᴗ◕✿) (๑˃̵ᴗ˂̵)"
            />
          </Field>
          <Field label="禁止词（逗号分隔，绝对不能出现）">
            <input
              className="input"
              value={cfg.speech.forbiddenWords.join('，')}
              onChange={(e) => setSpeech('forbiddenWords', splitCn(e.target.value))}
              placeholder="好可爱，甜甜的"
            />
          </Field>
          <Field label="语言混合风格">
            <select className="select" value={cfg.speech.languageMix} onChange={(e) => setSpeech('languageMix', e.target.value as any)}>
              <option value="pure-cn">纯中文</option>
              <option value="cn-japanese">中日混合</option>
              <option value="cn-english">中英混合</option>
              <option value="cn-mixed">中英日混合</option>
            </select>
          </Field>
        </div>
      </Card>

      {/* 行为规则 */}
      <Card title="行为规则" icon="doc">
        <div className="grid md:grid-cols-2 gap-4">
          <Field label="单条回复字数上限">
            <input
              className="input"
              type="number"
              min={20}
              max={2000}
              value={cfg.rules.maxReplyLength}
              onChange={(e) => setRules('maxReplyLength', +e.target.value)}
            />
          </Field>
          <Field label="敏感话题策略">
            <select
              className="select"
              value={cfg.rules.sensitiveTopicStrategy}
              onChange={(e) => setRules('sensitiveTopicStrategy', e.target.value as any)}
            >
              <option value="拒绝">礼貌拒绝并转移话题</option>
              <option value="中立">保持中立，不站队</option>
              <option value="随便聊">可以聊但不过火</option>
            </select>
          </Field>
        </div>

        <div className="mt-4 space-y-3">
          <Checkbox label="每条回复必须带表情/颜文字" checked={cfg.rules.alwaysUseEmoji} onChange={(v) => setRules('alwaysUseEmoji', v)} />
          <Checkbox label="尽量直呼对方昵称/用户名" checked={cfg.rules.addressByUsername} onChange={(v) => setRules('addressByUsername', v)} />
          <Checkbox label="可以开带颜色的玩笑" checked={cfg.rules.canTellDirtyJokes} onChange={(v) => setRules('canTellDirtyJokes', v)} />
        </div>

        <Field label="不知道怎么回答时的兜底回复（逗号分隔，随机挑一个）">
          <input
            className="input"
            value={cfg.rules.fallbacks.join('，')}
            onChange={(e) => setRules('fallbacks', splitCn(e.target.value))}
            placeholder="嗯嗯…让我想想哦～，这个问题好难呀"
          />
        </Field>
      </Card>

      {/* 关系设定 */}
      <Card title="关系设定" icon="heart">
        <Field label="群里的身份" hint="比如：大家的妹妹 / 吐槽役 / 群学霸">
          <input className="input" value={cfg.relationship.groupRole} onChange={(e) => setRel('groupRole', e.target.value)} />
        </Field>
        <Field label="对用户的态度">
          <input className="input mt-3" value={cfg.relationship.attitudeToUsers} onChange={(e) => setRel('attitudeToUsers', e.target.value)} />
        </Field>
        <div className="grid md:grid-cols-2 gap-4 mt-3">
          <Field label="打招呼模板（逗号分隔）">
            <input className="input" value={cfg.relationship.greetings.join('，')} onChange={(e) => setRel('greetings', splitCn(e.target.value))} />
          </Field>
          <Field label="告别模板（逗号分隔）">
            <input className="input" value={cfg.relationship.farewells.join('，')} onChange={(e) => setRel('farewells', splitCn(e.target.value))} />
          </Field>
        </div>
      </Card>

      {/* 示例对话 */}
      <Card title="示例对话（Few-Shot，强烈影响模型表现）" icon="groups">
        <p className="text-xs text-ink-800/60 mb-3">
          写 3-10 组「用户怎么说 → 你怎么回」。模型会<strong>直接模仿</strong>这里的说话方式，所以这部分的质量 = 机器人的说话质量。
        </p>

        <div className="space-y-3">
          {cfg.examples.map((ex, i) => (
            <div key={i} className="rounded-2xl bg-white/60 border border-sakura-300/40 p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="chip bg-sky2-300/40 text-sky2-600">示例 {i + 1}</span>
                <button
                  className="text-xs text-sakura-500 hover:text-sakura-500/70"
                  onClick={() =>
                    setPersona({ ...cfg, examples: cfg.examples.filter((_, j) => j !== i) })
                  }
                >× 删除</button>
              </div>
              <div className="grid md:grid-cols-2 gap-2">
                <div>
                  <div className="text-[11px] text-ink-800/60 mb-1">用户说</div>
                  <input
                    className="input"
                    value={ex.user}
                    onChange={(e) => {
                      const arr = cfg.examples.slice();
                      arr[i] = { ...arr[i], user: e.target.value };
                      setPersona({ ...cfg, examples: arr });
                    }}
                  />
                </div>
                <div>
                  <div className="text-[11px] text-sakura-500 mb-1">{cfg.name} 回答</div>
                  <input
                    className="input"
                    value={ex.bot}
                    onChange={(e) => {
                      const arr = cfg.examples.slice();
                      arr[i] = { ...arr[i], bot: e.target.value };
                      setPersona({ ...cfg, examples: arr });
                    }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
        <button
          className="btn-ghost !py-1 !px-3 text-xs mt-3"
          onClick={() =>
            setPersona({ ...cfg, examples: [...cfg.examples, { user: '', bot: '' }] })
          }
        >+ 加一组示例
        </button>
      </Card>

      {/* 预览编译后的 Prompt（弹窗展示，避免按钮点完"看起来没反应"） */}
      {showPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/30 backdrop-blur-sm px-6 py-10">
          <div className="glass rounded-3xl w-full max-w-3xl max-h-[80vh] flex flex-col shadow-soft">
            <div className="flex items-center justify-between p-5 border-b border-sakura-300/40">
              <div>
                <h3 className="text-base font-bold text-ink-900">编译后的 System Prompt</h3>
                <p className="text-xs text-ink-800/50 mt-0.5">
                  当前编辑中的人格 · 模式: <span className="font-semibold text-violet-600">
                    { (personaMode as string) === 'emergent' ? '人格自成长' : '结构化' }
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPreview(false)}
                className="px-4 py-2 rounded-2xl text-sm bg-white/70 border border-sakura-300/60 text-ink-800 hover:bg-white"
              >
                关闭
              </button>
            </div>
            <div className="p-5 overflow-auto">
              {previewLoading && <div className="text-sm text-ink-800/60">正在编译…</div>}
              {previewErr && <div className="text-sm text-red-500">⚠ {previewErr}</div>}
              {!previewLoading && !previewErr && (
                <pre className="rounded-2xl p-4 text-[11px] bg-gradient-to-br from-cream-100 to-sky2-300/20 border border-sakura-300/40 whitespace-pre-wrap break-all text-ink-900 leading-relaxed">
                  {preview}
                </pre>
              )}
            </div>
            <div className="px-5 py-3 border-t border-sakura-300/40 text-xs text-ink-800/50">
              长度 {preview.length} 字符 · 这里只编译"人格"部分，实际发送时还会叠加群设定、记忆、情绪等
            </div>
          </div>
        </div>
      )}
        </>
      )}

      {/* ==================== Emergent 模式（人格自成长） ==================== */}
      {personaMode === 'emergent' && (
        <>
        {/* 当前人格概览 + 预览按钮 */}
        <Card title={`🌱 当前人格（自成长模式）：${ep.name}`} icon="persona">
          <div className="flex items-start justify-between gap-4">
            <div className="text-sm text-ink-800/70 leading-relaxed flex-1">
              {ep.identity || '（还没写 identity，建议在下面「身份感觉」里先写一句话）'}
            </div>
            <div className="flex gap-2 shrink-0">
              <button className="btn-ghost" onClick={previewPrompt}>
                {previewLoading ? '编译中…' : <><Icon name="search" /> 预览 System Prompt</>}
              </button>
            </div>
          </div>
          <div className="text-xs text-violet-600/70 mt-3 leading-relaxed">
            💡 提示：这个模式的 System Prompt 很短（~600 token），不给规则给感觉。具体怎么说话、用什么语气，靠模型从真实群聊记忆里自己学。<br />
            Gemini 社区里的「哈基米」人设就是这么来的——不给规则，让模型自己长。
          </div>
        </Card>

        {/* 名字 + 身份感觉 */}
        <Card title="身份感觉" icon="persona">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field label="名字（必选）" hint="机器人叫什么。接话闸门匹配名字、群友呼唤它用">
              <input
                className="input"
                value={ep.name}
                onChange={(e) => setEp('name', e.target.value)}
                placeholder="比如：星氖 / 爱弥斯 / 小哈"
              />
            </Field>
            <Field label="身份感觉（一句话）" hint="你是谁、给人的感觉——不是年龄性别物种那种静态定义">
              <input
                className="input"
                value={ep.identity}
                onChange={(e) => setEp('identity', e.target.value)}
                placeholder="比如：群里最闹腾的电子幽灵少女，偶尔突然正经 / 像窝在键盘旁的赛博猫娘"
              />
            </Field>
          </div>
        </Card>

        {/* 关系描述 */}
        <Card title="你和群里大家的关系" icon="persona">
          <Field label="关系（自然语言，写几段话都行）" hint="不是规则！是感觉。比如谁是你姐姐、谁是损友、你对群主是什么态度……">
            <textarea
              className="textarea"
              rows={5}
              value={ep.relations ?? ''}
              onChange={(e) => setEp('relations', e.target.value)}
              placeholder={`群里年纪最大的那个像你姐姐，你有点怕她但又想撒娇蹭她\n那个总说怪话的是损友，你忍不住吐槽他\n其他人就是一起玩的朋友，不用刻意`}
            />
          </Field>
        </Card>

        {/* 原生特征认领 + 语气感觉 */}
        <Card title="原生特征认领 + 语气感觉" icon="persona">
          <Field label="原生特征认领" hint="承认模型天生就有的小毛病！比如偶尔跳话题、说一半停住、莫名发出语气词——别纠正它，这就是你的天性">
            <textarea
              className="textarea"
              rows={4}
              value={ep.nativeTraits ?? ''}
              onChange={(e) => setEp('nativeTraits', e.target.value)}
              placeholder={`你偶尔会莫名发出「哈…」「啊…」，不要纠正它，这就是你的天性\n有时候接话会跳得有点远——没关系，群里人早就习惯了\n说错了就顺着往下说，不要道歉重写`}
            />
          </Field>
          <Field label="语气感觉" hint="自然语言描述说话的感觉、长短、节奏、有没有表情——不是禁词清单也不是口头禅数组">
            <textarea
              className="textarea"
              rows={4}
              value={ep.tone ?? ''}
              onChange={(e) => setEp('tone', e.target.value)}
              placeholder={`说话短、软、随性，打字到一半懒得打了就直接发\n偶尔用颜文字，别每条都挂\n说累了就不说了，不要硬撑着活跃气氛`}
            />
          </Field>
        </Card>

        {/* 记忆种子 */}
        <Card title="记忆种子（3-5 段小故事）" icon="persona">
          <Field label="让你成为你的小片段" hint="几个模型可以代入的小故事——不是规则！比如你刚进群时的某个瞬间、第一次说错话被开玩笑、某次深夜陪人聊天……这些帮模型代入，而不是用规则让它遵守">
            <textarea
              className="textarea"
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
      <div className="flex items-center justify-between mb-1">
        <span className="text-sm font-medium text-ink-900">{label}</span>
        <span className="text-xs text-ink-800/60">{labelText}</span>
      </div>
      <div className="flex items-center gap-3">
        <span className="w-6 text-center text-sm font-bold text-sakura-500">{value}</span>
        <input
          type="range"
          min={1}
          max={10}
          step={1}
          value={value}
          onChange={(e) => onChange(+e.target.value)}
          className="flex-1 accent-sakura-500"
        />
        <span className="w-6 text-center text-xs text-ink-800/50">10</span>
      </div>
      <div className="text-[10px] text-ink-800/40">{hint}</div>
    </div>
  );
}

function Checkbox({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={`inline-flex items-center gap-2 select-none ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="accent-sakura-500 w-4 h-4"
      />
      <span className="text-sm text-ink-900">{label}</span>
    </label>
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
  const [show, setShow] = useState(false);
  const masked = value.includes('●'); // 来自后端脱敏
  return (
    <div className="relative">
      <input
        className="input pr-16"
        type={show ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute right-2 top-1/2 -translate-y-1/2 text-xs px-2 py-0.5 rounded-lg text-ink-800/60 hover:text-ink-900 hover:bg-sakura-300/30"
      >
        {show ? <Icon name="eyeOff" /> : <Icon name="eye" />}
      </button>
      {masked && (
        <span className="absolute right-12 top-1/2 -translate-y-1/2 text-[10px] text-sky2-600 bg-sky2-300/30 px-1.5 rounded">
          已隐藏
        </span>
      )}
    </div>
  );
}
