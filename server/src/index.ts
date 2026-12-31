/**
 * Express API 入口 + HTTP Server 生命周期 + WebSocket /ws
 */

import express from 'express';
import multer from 'multer';
import cors from 'cors';
import { WebSocketServer } from 'ws';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { CLIENT_DIST, BUILTIN_PLUGIN_DIR, DATA_DIR } from './paths.js';
import { loadConfig, saveConfig, schema } from './config.js';
import type { BotConfig, LLMProvider } from './types.js';
import { NewBotEngine } from './engine.js';
import { MediaLibrary } from './media-library.js';
import { describeImageBuffer } from './vision.js';
import { STICKER_TAG_GROUPS } from './sticker-tags.js';
import { classifyStickers } from './sticker-tagger.js';
import { logger } from './logger.js';
import { generateFromDescription, parseRawTextIntoDocs, extractTextFromFile } from './kb-ai.js';
import { compilePersona, compileEmergentPersona } from './persona-compiler.js';
import { normalizePersona } from './persona.js';
import { discoverModels, chat, embed } from './llm-provider.js';
import { synthesize } from './tts.js';
import { usageReport, type UsageRange } from './usage.js';
import { GitSyncer } from './sync.js';
import {
  BOT_ID,
  IS_MANAGER,
  listBots,
  createBot,
  startBot,
  stopBot,
  removeBot,
  autoStartBots,
  findCredentialConflict,
  setSelfLifecycle,
  setSelfRunning,
  isSelfRunning,
  desiredRunningOf,
  type SyncKey,
} from './bots.js';

// 兜底：Express 4 的 async 路由未捕获的 rejection 会按 Node 默认行为直接结束进程
// （记忆管理页曾因一行损坏的 payload 打挂整个 bot 进程）。这里只记录错误、保持进程存活。
process.on('unhandledRejection', (err: any) => {
  logger.error('[process] unhandledRejection（已拦截，进程继续）', err?.stack ?? err?.message ?? String(err));
});

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
// ws 会把 http server 的 error 事件再 emit 一次；没有监听器会让进程直接崩溃（如端口被占用）
wss.on('error', () => { /* 实际处理见下方 server.on('error') */ });
logger.attach(wss);

let config = loadConfig();
// 多机器人：子进程由管理器分配端口，env 优先级高于配置文件
if (process.env.RABBIT_PORT) {
  const p = Number(process.env.RABBIT_PORT);
  if (Number.isFinite(p) && p > 0) config.server.port = p;
}
let engine = new NewBotEngine(config);
const syncer = new GitSyncer(() => engine, () => config);

// 当前进程内机器人的启停实现：控制台进程本身也是一个普通机器人，可随时启停（控制台继续存活）
setSelfLifecycle({
  start: async () => {
    await engine.start();
    syncer.start();
  },
  stop: async () => {
    syncer.stop();
    await engine.stop();
  },
});

// ---------- Config（脱敏只用于日志，GET 返回完整值） ----------
function maskKey(key: string): string {
  if (!key) return '';
  if (key.length <= 8) return '●'.repeat(key.length);
  return key.slice(0, 3) + '●'.repeat(Math.max(0, key.length - 6)) + key.slice(-3);
}

// ╔══════════════════════════════════════════════════════╗
// ║ ① 配置 / TTS / Provider / DSH 测试                  ║
// ╚══════════════════════════════════════════════════════╝
app.get('/api/config', (_req, res) => {
  // 返回完整 config（含真实 apiKey），前端自己做脱敏显示
  res.json(config);
});

app.post('/api/config', async (req, res) => {
  try {
    const raw = req.body as any;
    console.log(`[config:POST] incoming providers=${raw.providers?.length ?? 0} active=${JSON.stringify(raw.activeLLM)}`);

    // === 用 zod schema 校验 + 补所有默认值 ===
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      const errs = parsed.error.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join('; ');
      console.error('[config:POST] ❌ zod 校验失败:', errs);
      return res.status(400).json({ ok: false, error: '配置校验失败: ' + errs });
    }

    const incoming = parsed.data as BotConfig;

    // === 保留原密钥（如果前端传的是脱敏版本） ===
    incoming.providers = incoming.providers.map((p) => {
      if (p.apiKey?.includes('●')) {
        const orig = config.providers.find((x) => x.id === p.id);
        return { ...p, apiKey: orig?.apiKey ?? p.apiKey };
      }
      return p;
    });
    if (incoming.qq.appSecret?.includes('●')) incoming.qq.appSecret = config.qq.appSecret;
    if (incoming.dsh.secret?.includes('●')) incoming.dsh.secret = config.dsh.secret;
    if (incoming.sync?.token?.includes('●')) incoming.sync.token = config.sync?.token ?? '';
    if (incoming.tts?.fish?.apiKey?.includes('●')) incoming.tts.fish.apiKey = config.tts.fish.apiKey;

    // === 强制校验：AppID / AppSecret 不能与其它机器人相同 ===
    const appId = String(incoming.qq.appId ?? '').trim();
    const appSecret = String(incoming.qq.appSecret ?? '').trim();
    if (!appId || !appSecret) {
      return res.status(400).json({ ok: false, error: 'AppID 和 AppSecret 不能为空' });
    }
    const conflict = findCredentialConflict(appId, appSecret, BOT_ID);
    if (conflict) {
      const msg = conflict.field === 'appId'
        ? `AppID 与机器人「${conflict.botName}」重复，同一个机器人不能接入两个配置`
        : `AppSecret 与机器人「${conflict.botName}」重复，同一个机器人不能接入两个配置`;
      console.error(`[config:POST] ❌ 凭据冲突: ${msg}`);
      return res.status(400).json({ ok: false, error: msg });
    }
    incoming.qq.appId = appId;
    incoming.qq.appSecret = appSecret;

    config = incoming;
    saveConfig(config);
    console.log(`[config:POST] ✅ saved providers=${config.providers.length} persona=${config.persona.name}`);
    await engine.reloadConfig(config);
    res.json({ ok: true });
  } catch (err: any) {
    console.error('[config:POST] ❌ error:', err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ---------- TTS 试听：用前端当前（未保存）的音色设置合成一句 ----------
app.post('/api/tts/preview', async (req, res) => {
  try {
    const body = req.body ?? {};
    const text = String(body.text ?? '').trim() || '你好呀，今天也要开心哦~';
    const tts = {
      ...config.tts,
      maxChars: 300,
      engine: body.engine === 'fish' || body.engine === 'mimo' ? body.engine : config.tts.engine,
      fish: {
        apiKey: String(body.fish?.apiKey ?? config.tts.fish.apiKey),
        voiceId: String(body.fish?.voiceId ?? config.tts.fish.voiceId),
        model: String(body.fish?.model ?? config.tts.fish.model),
      },
      edge: {
        voice: String(body.edge?.voice ?? config.tts.edge.voice),
        rate: String(body.edge?.rate ?? config.tts.edge.rate),
        pitch: String(body.edge?.pitch ?? config.tts.edge.pitch),
        volume: String(body.edge?.volume ?? config.tts.edge.volume),
      },
      provider: {
        providerId: String(body.provider?.providerId ?? config.tts.provider.providerId),
        modelId: String(body.provider?.modelId ?? config.tts.provider.modelId),
        voice: String(body.provider?.voice ?? config.tts.provider.voice),
        style: String(body.provider?.style ?? config.tts.provider.style),
        sampleFile: String(body.provider?.sampleFile ?? config.tts.provider.sampleFile),
      },
    };
    const audio = await synthesize(text, tts, config.providers);
    if (!audio) {
      return res.status(502).json({ ok: false, error: '合成失败，请检查所选 Provider 或稍后重试' });
    }
    res.setHeader('Content-Type', audio.mime);
    res.setHeader('Cache-Control', 'no-store');
    res.send(audio.data);
  } catch (err: any) {
    console.error('[tts:preview] ❌', err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ---------- TTS 声音复刻：参考音频上传 / 播放 ----------
const TTS_DIR = path.join(DATA_DIR, 'tts');

app.post(
  '/api/tts/sample',
  express.raw({ type: ['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'application/octet-stream'], limit: '7mb' }),
  async (req, res) => {
    try {
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!buf.length) return res.status(400).json({ ok: false, error: '音频为空' });

      const isMp3 = buf.subarray(0, 3).toString() === 'ID3'
        || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0);
      const isWav = buf.subarray(0, 4).toString() === 'RIFF';
      if (!isMp3 && !isWav) {
        return res.status(400).json({ ok: false, error: '只支持 mp3 / wav 音频' });
      }

      const fileName = isWav ? 'voice-sample.wav' : 'voice-sample.mp3';
      fs.mkdirSync(TTS_DIR, { recursive: true });
      // 清掉旧格式，避免配置还指向旧文件
      for (const f of fs.readdirSync(TTS_DIR)) {
        if (f.startsWith('voice-sample.')) fs.rmSync(path.join(TTS_DIR, f), { force: true });
      }
      fs.writeFileSync(path.join(TTS_DIR, fileName), buf);

      config.tts.provider.sampleFile = fileName;
      saveConfig(config);
      await engine.reloadConfig(config);
      console.log(`[tts:sample] ✅ ${fileName} ${(buf.length / 1024).toFixed(0)}KB`);
      res.json({ ok: true, file: fileName, size: buf.length });
    } catch (err: any) {
      console.error('[tts:sample] ❌', err.message);
      res.status(500).json({ ok: false, error: err.message });
    }
  },
);

app.get('/api/tts/sample', (req, res) => {
  const name = path.basename(config.tts.provider.sampleFile || '');
  const p = name ? path.join(TTS_DIR, name) : '';
  if (!p || !fs.existsSync(p)) return res.status(404).json({ ok: false, error: '还没有上传参考音频' });
  res.setHeader('Content-Type', /\.wav$/i.test(name) ? 'audio/wav' : 'audio/mpeg');
  res.setHeader('Cache-Control', 'no-store');
  fs.createReadStream(p).pipe(res);
});

// ---------- Provider 管理 ----------
app.post('/api/providers/discover', async (req, res) => {
  try {
    // body: { provider: LLMProvider }  —— 完整 Provider 对象（含真实 apiKey，后端不回传）
    const p = (req.body as any)?.provider as LLMProvider;
    if (!p?.baseUrl || !p?.protocol) throw new Error('baseUrl / protocol 必填');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const models = await discoverModels(p);
    clearTimeout(timer);

    res.json({ ok: true, models, count: models.length });
  } catch (err: any) {
    res.json({ ok: false, message: err.name === 'AbortError' ? '请求超时' : err.message });
  }
});

app.post('/api/providers/test', async (req, res) => {
  try {
    // body: { provider: LLMProvider, modelId: string }
    const body = req.body as any;
    const p = body?.provider as LLMProvider;
    const modelId: string = body?.modelId;
    if (!p?.apiKey) throw new Error('API Key 不能为空');
    if (!modelId) throw new Error('modelId 不能为空');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const reply = await chat(p, {
      model: modelId,
      messages: [{ role: 'user', content: 'ping' }],
      max_tokens: 8,
    });
    clearTimeout(timer);

    res.json({ ok: true, modelId, reply: reply.slice(0, 30) });
  } catch (err: any) {
    res.json({ ok: false, message: err.name === 'AbortError' ? '请求超时' : err.message });
  }
});

app.post('/api/test-dsh', async (req, res) => {
  try {
    const body = req.body ?? {};
    const endpoint = body.endpoint ?? config.dsh.endpoint;
    const secret = body.secret ?? config.dsh.secret;
    if (!endpoint) throw new Error('Webhook Endpoint 不能为空');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);

    const r = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(secret ? { 'x-dsh-signature': secret } : {}),
      },
      body: JSON.stringify({ event: 'qq.test', data: { ping: true } }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const text = await r.text();
    res.json({ ok: r.ok, status: r.status, body: text.slice(0, 300) });
  } catch (err: any) {
    res.json({ ok: false, message: err.name === 'AbortError' ? '请求超时' : err.message });
  }
});

// QQ 凭据一键连通性测试：用请求里的 AppID/AppSecret 独立换取 Token 并探测 /gateway，
// 不改动正在运行的 engine.qq 实例
app.post('/api/qq/test', async (req, res) => {
  try {
    const body = (req.body ?? {}) as any;
    const appId = String(body.appId ?? config.qq.appId ?? '').trim();
    const rawSecret = String(body.appSecret ?? '').trim();
    const storedAppId = String(config.qq.appId ?? '').trim();
    const storedSecret = String(config.qq.appSecret ?? '').trim();
    // 前端回显的密钥是脱敏值（含 ●）或未填时，仅在 appId 与已保存配置一致时回退到已保存密钥，
    // 避免拿旧密钥去测一个新 AppID
    const appSecret =
      !rawSecret || rawSecret.includes('●')
        ? appId === storedAppId
          ? storedSecret
          : ''
        : rawSecret;
    const sandbox = typeof body.sandbox === 'boolean' ? body.sandbox : !!config.qq.sandbox;

    if (!appId || !appSecret) {
      return res.json({ ok: false, message: '请先填写完整的 AppID 和 AppSecret' });
    }
    if (!/^\d{5,}$/.test(appId)) {
      return res.json({ ok: false, message: 'AppID 格式不正确（应为纯数字，可在 QQ 开放平台「开发管理」查看）' });
    }

    const apiBase = sandbox ? 'https://sandbox.api.bot.qq.com' : 'https://api.bot.qq.com';

    // 1. 换取 Access Token（与 qq-client.ts 的 ensureToken 完全一致）
    const r = await fetch(`${apiBase}/app/getAppAccessToken`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ appId, clientSecret: appSecret }),
      signal: AbortSignal.timeout(10_000),
    });
    const data: any = await r.json().catch(() => ({}));

    if (!data?.access_token) {
      const code = data?.code;
      const rawMsg = String(data?.message ?? `HTTP ${r.status}`);
      const codeStr = String(code ?? '');
      let hint = '';
      if (/whitelist|11292|白名单|\bip\b/i.test(rawMsg) || codeStr === '11292') {
        hint = '服务器公网 IP 未加入 QQ 开放平台的 IP 白名单，请前往开放平台 → 开发管理 → IP 白名单添加本机出口 IP';
      } else if (
        /secret|appid|clientsecret|鉴权|认证失败/i.test(rawMsg) ||
        ['100007', '100005', '401', '403'].includes(codeStr)
      ) {
        hint = 'AppID 或 AppSecret 不正确，请核对 QQ 开放平台开发设置中的密钥（重置过密钥需填最新值）';
      }
      return res.json({
        ok: false,
        code,
        message: hint ? `${rawMsg}（${hint}）` : `换取 Access Token 失败：${rawMsg}`,
      });
    }

    const token = String(data.access_token);
    const authHeaders = { authorization: `QQBot ${token}`, 'content-type': 'application/json' };

    // 2. 调用 /gateway 验证网关权限与 IP 白名单（换 token 阶段通常不校验白名单，调 REST 才会触发 11292）；
    //    /users/@me 取机器人昵称，失败不阻塞
    const [gwRes, meRes] = await Promise.all([
      fetch(`${apiBase}/gateway`, { headers: authHeaders, signal: AbortSignal.timeout(10_000) }),
      fetch(`${apiBase}/users/@me`, { headers: authHeaders, signal: AbortSignal.timeout(10_000) }).catch(() => null),
    ]);

    if (!gwRes.ok) {
      const errText = await gwRes.text().catch(() => '');
      let errJson: any = null;
      try {
        errJson = JSON.parse(errText);
      } catch {
        /* 非 JSON 响应，保留原始文本 */
      }
      const gwCode = errJson?.code;
      const gwMsg = String(errJson?.message ?? (errText || `HTTP ${gwRes.status}`));
      if (/whitelist|11292|白名单|\bip\b/i.test(gwMsg) || String(gwCode ?? '') === '11292') {
        return res.json({
          ok: false,
          code: gwCode,
          message: 'Token 换取成功，但调用网关接口被拒：服务器出口 IP 未加入 QQ 开放平台 IP 白名单！',
        });
      }
      return res.json({
        ok: false,
        code: gwCode,
        message: `Token 换取成功，但调用网关接口失败：${gwMsg}`,
      });
    }

    const gwData: any = await gwRes.json().catch(() => null);
    const meData: any = meRes?.ok ? await meRes.json().catch(() => null) : null;

    res.json({
      ok: true,
      expiresIn: Number(data.expires_in ?? 7200),
      gatewayUrl: gwData?.url ?? '',
      botUsername: meData?.username ?? undefined,
      sandbox,
      message: `凭据有效${meData?.username ? `（机器人：${meData.username}）` : ''}，网关可正常连接`,
    });
  } catch (err: any) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      return res.json({ ok: false, message: '连接 QQ 官方接口超时（10s），请检查本机网络' });
    }
    res.json({ ok: false, message: err?.message ?? String(err) });
  }
});

// ╔══════════════════════════════════════════════════════╗
// ║ ② 系统状态（日志 / 统计 / Token 用量）                      ║
// ╚══════════════════════════════════════════════════════╝
app.get('/api/logs', (_req, res) => {
  res.json(logger.getHistory());
});

/** 首页统计：今日 @ 次数 / 回复条数（落盘，重启与跨天都准确） */
app.get('/api/stats', (_req, res) => {
  res.json(engine.stats.snapshot());
});

/** Token 用量：按 Provider + 模型 + 用途分桶，绝不跨模型合并 */
app.get('/api/usage', (req, res) => {
  const raw = String(req.query.range ?? 'today');
  const range: UsageRange = raw === '7d' || raw === '30d' || raw === 'all' ? raw : 'today';
  res.json(usageReport(range));
});


// ╔══════════════════════════════════════════════════════╗
// ║ ③ 多机器人管理（列表 / 创建 / 启停 / 删除）                     ║
// ╚══════════════════════════════════════════════════════╝

app.get('/api/bot-info', (_req, res) => {
  res.json({
    botId: BOT_ID,
    port: config.server.port,
    name: config.persona?.name ?? '',
    canManage: IS_MANAGER,
    running: isSelfRunning(),
  });
});

app.get('/api/bots', async (_req, res) => {
  try {
    res.json({ ok: true, canManage: IS_MANAGER, selfId: BOT_ID, bots: await listBots() });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/bots', async (req, res) => {
  if (!IS_MANAGER) return res.status(403).json({ ok: false, error: '请在控制台创建' });
  try {
    const b = req.body ?? {};
    const result = await createBot({
      name: String(b.name ?? ''),
      appId: String(b.appId ?? ''),
      appSecret: String(b.appSecret ?? ''),
      sourceBotId: b.sourceBotId ? String(b.sourceBotId) : '',
      sync: Array.isArray(b.sync) ? (b.sync as SyncKey[]) : [],
    });
    res.json({ ok: true, bot: result.entry, url: result.url });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/bots/:id/start', async (req, res) => {
  if (!IS_MANAGER) return res.status(403).json({ ok: false, error: '请在控制台操作' });
  try {
    const ok = await startBot(req.params.id);
    res.json({ ok, bots: await listBots() });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/bots/:id/stop', async (req, res) => {
  if (!IS_MANAGER) return res.status(403).json({ ok: false, error: '请在控制台操作' });
  try {
    await stopBot(req.params.id);
    res.json({ ok: true, bots: await listBots() });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/bots/:id', async (req, res) => {
  if (!IS_MANAGER) return res.status(403).json({ ok: false, error: '请在控制台操作' });
  try {
    await removeBot(req.params.id);
    res.json({ ok: true, bots: await listBots() });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// ╔══════════════════════════════════════════════════════╗
// ║ ④ 人格编译 / AI 解析 / 重启                             ║
// ╚══════════════════════════════════════════════════════╝
app.post('/api/compile-persona', (req, res) => {
  try {
    // 请求体可以是 Persona（structured）或 EmergentPersona（emergent）
    // emergent 模式会带 mode='emergent' 或 body 里没有 traits/speech 这些 Persona 字段
    const isEmergent = req.body.mode === 'emergent'
      || (req.body && typeof req.body.name === 'string' && !req.body.traits);
    let prompt: string;
    if (isEmergent) {
      const ep = req.body;
      if (!ep?.name) throw new Error('emergentPersona.name 不能为空');
      prompt = compileEmergentPersona(ep);
    } else {
      const persona = normalizePersona(req.body);
      prompt = compilePersona(persona);
    }
    res.json({ prompt, length: prompt.length, mode: isEmergent ? 'emergent' : 'structured' });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// ---------- AI 人格解析：用户输入自由文本 → LLM 总结为结构化 Persona ----------
const PERSONA_PARSE_PROMPT = `你是一个人格配置解析器。用户会给你一段完整的、描述某个角色/人格的自由文本（可能是小说角色设定、游戏角色卡、原创角色介绍、或者随便一段"我想要一个怎样的机器人"的描述）。

请从这段文本中提取关键信息，输出一个 JSON 对象，严格符合下面的 schema。输出必须是纯 JSON，不要包裹在 markdown 代码块中，不要加任何解释性文字。

schema 各字段说明：
- name: 角色名字
- age: 年龄感描述（可以是"外表像 XX 岁"或具体数字或"永远年轻"等）
- gender: 只能是 "女" 或 "男" 或 "无性" 或 "可切换"
- species: 物种/身份设定，比如"人类"/"精灵"/"AI"/"恶魔"/"机器猫"
- oneLineIntro: 一句话自我介绍，让别人一听就知道是谁
- traits: 性格五维，每项 1-10 的整数
  - openness: 开放性（1→保守务实 / 10→跳脱爱幻想）
  - agreeableness: 宜人性（1→毒舌冷淡 / 10→温柔体贴）
  - extroversion: 外向性（1→安静少言 / 10→主动搭话）
  - conscientiousness: 尽责性（1→随性迷糊 / 10→严谨靠谱）
  - neuroticism: 神经质（1→淡定从容 / 10→敏感脆弱）
- speech: 说话风格
  - tone: 语气总描述，越具体越好
  - prefixes: 句首口头禅数组（空字符串不允许）
  - suffixes: 句尾口头禅数组
  - emoticons: 常用颜文字/表情数组
  - forbiddenWords: 禁止出现的词数组（没有就空数组）
  - languageMix: 只能是 "pure-cn" | "cn-japanese" | "cn-english" | "cn-mixed"
- rules: 行为规则
  - maxReplyLength: 单条回复字数上限，100-800 之间的整数
  - alwaysUseEmoji: boolean
  - addressByUsername: boolean
  - canTellDirtyJokes: boolean
  - sensitiveTopicStrategy: "拒绝" | "中立" | "随便聊"
  - fallbacks: 不知道怎么回答时的兜底回复数组（至少 2 条）
- relationship: 关系设定
  - groupRole: 在群里的身份，比如"大家的妹妹"/"吐槽役"/"群学霸"
  - attitudeToUsers: 对用户的态度描述
  - greetings: 打招呼模板数组（至少 2 条，要有个性）
  - farewells: 告别模板数组（至少 2 条）
- backstory: 背景故事，一段完整的描述（至少 100 字），包含角色的来历、经历、喜好、目标等
- examples: 示例对话数组（3-6 组），每组有 user（用户说的话）和 bot（角色的回复）。这部分直接影响模型模仿效果，要让对话自然、符合角色语气。

如果原文没有某个信息，就根据描述推导一个合理的默认值，而不是留空。特别注意：
1. 输出必须是合法 JSON，所有字符串用双引号
2. 数组至少要有合理的元素（空数组只允许 forbiddenWords）
3. examples 里的 bot 回复要体现角色的说话风格（用上文提取的 prefixes/suffixes/emoticons/tone）
4. traits 的 5 个维度要互相匹配，符合角色整体气质

现在解析下面的人格文本：

--- USER TEXT START ---
`;
const PERSONA_PARSE_PROMPT_END = `
--- USER TEXT END ---

请输出 JSON 对象（只有 JSON，不要其它内容）：`;

app.post('/api/persona/parse', async (req, res) => {
  try {
    const body = req.body ?? {};
    const text = String(body.text ?? '').trim();
    if (!text) {
      return res.status(400).json({ ok: false, error: '人格文本不能为空' });
    }

    // 收集可用的 provider：先放当前激活的，再放其他备用的
    const activeProviderId = config.activeLLM.providerId;
    const activeModelId = config.activeLLM.modelId;
    const availableProviders = config.providers
      .filter((p) => p.apiKey)
      .filter((p) => p.protocol === 'openai-chat' || p.protocol === 'openai-response');
    if (!availableProviders.length) {
      return res.status(400).json({ ok: false, error: '未配置可用的 LLM Provider（缺少 API Key 或协议不支持）' });
    }
    // 把 active 的放到第一个
    availableProviders.sort((a, b) => (a.id === activeProviderId ? -1 : b.id === activeProviderId ? 1 : 0));

    const systemPrompt = PERSONA_PARSE_PROMPT + text + PERSONA_PARSE_PROMPT_END;

    // 依次尝试每个 provider，优先用 activeLLM 对应的 modelId
    let lastErr: any = null;
    let raw = '';
    let usedProvider = availableProviders[0];
    let usedModel = activeModelId;

    for (const provider of availableProviders) {
      // 该 provider 有配置自己的 models 列表，优先从中选 activeModelId，否则挑第一个
      const modelIds = (provider.models && provider.models.length)
        ? provider.models.map((m) => m.id)
        : [activeModelId];
      const modelToTry = modelIds.includes(activeModelId) ? activeModelId : modelIds[0];

      try {
        logger.info(`[persona-parse] 尝试 provider=${provider.id} model=${modelToTry}`);
        raw = await chat(provider, {
          model: modelToTry,
          messages: [{ role: 'system', content: systemPrompt }],
          max_tokens: 4000,
          temperature: 0.3,
        });
        usedProvider = provider;
        usedModel = modelToTry;
        lastErr = null;
        break;
      } catch (e: any) {
        lastErr = e;
        logger.warn(`[persona-parse] provider=${provider.id} 失败: ${e?.message ?? e}`);
        continue;
      }
    }

    if (lastErr) {
      return res.status(500).json({
        ok: false,
        error: `所有可用模型都调用失败：${lastErr.message}`,
      });
    }

    // 清洗返回：去除 markdown 代码块包裹
    raw = raw.trim();
    const codeBlockMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
    if (codeBlockMatch) raw = codeBlockMatch[1].trim();

    // 尝试找第一个 { 到最后一个 } 之间的内容
    const firstBrace = raw.indexOf('{');
    const lastBrace = raw.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      raw = raw.slice(firstBrace, lastBrace + 1);
    }

    let persona;
    try {
      persona = JSON.parse(raw);
    } catch (parseErr: any) {
      logger.warn(`[persona-parse] JSON 解析失败，raw 前 200 字符: ${raw.slice(0, 200)}`);
      return res.status(400).json({
        ok: false,
        error: 'AI 返回的内容不是合法 JSON，请重试或换一段更清晰的人格文本',
        rawPreview: raw.slice(0, 500),
      });
    }

    const normalized = normalizePersona(persona);

    res.json({
      ok: true,
      persona: normalized,
      model: `${usedProvider.id}:${usedModel}`,
    });
  } catch (err: any) {
    logger.error('[persona-parse] error:', err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/restart', async (_req, res) => {
  try {
    syncer.stop();
    await engine.stop();
    engine = new NewBotEngine(config);
    await engine.start();
    syncer.start();
    setSelfRunning(true);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ---------- 插件中心 ----------
function scanPluginDir(dir: string, folderIndexes: string[], fileExts: string[]): string[] {
  if (!fs.existsSync(dir)) return [];
  const ids: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (folderIndexes.some((f) => fs.existsSync(path.join(dir, entry.name, f)))) ids.push(entry.name);
    } else if (entry.isFile()) {
      const ext = fileExts.find((e) => entry.name.endsWith(e));
      if (ext) ids.push(entry.name.slice(0, -ext.length));
    }
  }
  return ids.sort();
}

// ╔══════════════════════════════════════════════════════╗
// ║ ⑤ 插件 & DSH 工具                                   ║
// ╚══════════════════════════════════════════════════════╝
app.get('/api/plugins', (_req, res) => {
  res.json({
    enable: config.plugins.enable,
    dir: config.plugins.dir,
    builtin: scanPluginDir(BUILTIN_PLUGIN_DIR, ['index.ts', 'index.js'], ['.ts', '.js']),
    external: scanPluginDir(path.resolve(config.plugins.dir), ['index.js', 'index.mjs'], ['.js', '.mjs', '.cjs']),
    dsh: engine.dshToolStatus(),
  });
});

app.post('/api/plugins/toggle', async (req, res) => {
  try {
    const { id, enabled } = req.body ?? {};
    if (typeof id !== 'string' || !id) return res.status(400).json({ ok: false, error: '缺少插件 id' });
    const set = new Set(config.plugins.enable);
    if (enabled) set.add(id);
    else set.delete(id);
    config.plugins.enable = [...set];
    saveConfig(config);
    await engine.reloadConfig(config);
    syncer.start();
    res.json({ ok: true, enable: config.plugins.enable });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/plugins/dsh', async (req, res) => {
  try {
    const { enabled, dir, packages } = req.body ?? {};
    const next = { ...config.dshPlugins };
    if (typeof enabled === 'boolean') next.enabled = enabled;
    if (typeof dir === 'string' && dir.trim()) next.dir = dir.trim();
    if (Array.isArray(packages)) {
      next.packages = [...new Set(packages.filter((x: unknown): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim()))];
    }
    config.dshPlugins = next;
    saveConfig(config);
    await engine.reloadConfig(config);
    res.json({ ok: true, ...engine.dshToolStatus() });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ---------- 群聊管理 ----------
app.get('/api/dsh-tools', (_req, res) => {
  res.json(engine.dshToolStatus());
});

// ╔══════════════════════════════════════════════════════╗
// ║ ⑥ 群聊管理（成员同步 / 暂停 / 黑话 / 群印象 / 别名）               ║
// ╚══════════════════════════════════════════════════════╝
app.get('/api/groups', (_req, res) => {
  res.json(engine.groupStore.list());
});

app.get('/api/groups/:guildId', (req, res) => {
  const p = engine.groupStore.get(req.params.guildId);
  if (!p) return res.status(404).json({ ok: false, error: '未找到该群' });
  res.json(p);
});

app.put('/api/groups/:guildId', (req, res) => {
  try {
    const gid = req.params.guildId;
    const before = engine.groupStore.get(gid);
    const body = req.body ?? {};
    engine.groupStore.update(gid, body);

    // 称呼：本次改动广播到所有包含该成员的群，保证「在 A 群叫 AA，B 群也叫 AA」
    const oldAddr = (before?.addresses ?? {}) as Record<string, string>;
    const newAddr = (body.addresses ?? {}) as Record<string, string>;
    const oldLocal = (before?.addressLocalOnly ?? {}) as Record<string, boolean>;
    const newLocal = (body.addressLocalOnly ?? {}) as Record<string, boolean>;
    for (const uid of new Set([...Object.keys(oldAddr), ...Object.keys(newAddr)])) {
      const a = (newAddr[uid] ?? '').trim();
      const b = (oldAddr[uid] ?? '').trim();
      const local = !!newLocal[uid];
      const localChanged = !!oldLocal[uid] !== local;
      // 「仅本群」时不下发；取消勾选后恢复广播，把当前称呼推给其他群
      if ((a !== b || localChanged) && !local) {
        engine.groupStore.setAddressGlobal(uid, a, gid);
      }
    }
    // 别名：手动新增的别名同样跨群累积
    const oldAlias = (before?.aliases ?? {}) as Record<string, string[]>;
    const newAlias = (body.aliases ?? {}) as Record<string, string[]>;
    for (const uid of Object.keys(newAlias)) {
      const prev = oldAlias[uid] ?? [];
      for (const a of newAlias[uid] ?? []) {
        if (!prev.includes(a)) engine.groupStore.addAliasEverywhere(uid, a);
      }
    }

    res.json({ ok: true, data: engine.groupStore.get(gid) });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/groups/:guildId', (req, res) => {
  engine.groupStore.remove(req.params.guildId);
  res.json({ ok: true });
});

app.post('/api/groups/:guildId/pause', (req, res) => {
  const { paused = true } = req.body ?? {};
  const updated = engine.groupStore.update(req.params.guildId, { paused });
  res.json({ ok: true, data: updated });
});

// 立即整理群印象 / 黑话（调用当前激活模型）
app.post('/api/groups/:guildId/digest', async (req, res) => {
  try {
    const ok = await engine.digestGroup(req.params.guildId);
    res.json({ ok, data: engine.groupStore.get(req.params.guildId) });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// 机器人在该群内的实时状态：全量消息开关 / 是否管理员 / 主动推送授权（排障用）
app.get('/api/groups/:guildId/state', async (req, res) => {
  try {
    const state = await engine.getGroupState(req.params.guildId);
    res.json({ ok: true, data: state });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: String(err?.message ?? err) });
  }
});

// 从 QQ 拉取群成员列表，批量刷新昵称/别名（需开放平台「获取群成员信息」权限，未开通会返回 ok:false）
app.post('/api/groups/:guildId/sync-members', async (req, res) => {
  try {
    const r = await engine.syncGroupMembers(req.params.guildId);
    res.json({ ...r, data: engine.groupStore.get(req.params.guildId) });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// 确认一条别名建议：把它绑定到指定 userId 的别名表
app.post('/api/groups/:guildId/pending-aliases/confirm', (req, res) => {
  const { name, userId } = req.body ?? {};
  const p = engine.groupStore.confirmPendingAlias(req.params.guildId, String(name ?? ''), String(userId ?? ''));
  if (!p) return res.status(400).json({ ok: false, error: '缺少 name / userId，或群不存在' });
  res.json({ ok: true, data: p });
});

// 忽略一条别名建议：仅从待确认列表移除
app.post('/api/groups/:guildId/pending-aliases/ignore', (req, res) => {
  const { name } = req.body ?? {};
  const p = engine.groupStore.ignorePendingAlias(req.params.guildId, String(name ?? ''));
  if (!p) return res.status(404).json({ ok: false, error: '未找到该群' });
  res.json({ ok: true, data: p });
});

// ---------- 内心生活：日记 / 自我进化 / 核心记忆 / 情绪状态 ----------
// ╔══════════════════════════════════════════════════════╗
// ║ ⑦ 内心活动（情绪 / 日记 / 进化 / 记忆库 / Mem0）               ║
// ╚══════════════════════════════════════════════════════╝
app.get('/api/inner/mood', (_req, res) => {
  if (!engine.mood.enabled) {
    return res.json({ enabled: false, sessions: [] });
  }
  const sessions = engine.mood.list().map((s) => {
    const profile = engine.groupStore.get(s.key);
    const nicknames = profile?.nicknames ?? {};
    const affinity = Object.entries(s.state.affinity).map(([uid, value]) => ({
      uid,
      nickname: nicknames[uid] ?? uid.slice(-8),
      value,
    }));
    const isDm = s.key.startsWith('dm:');
    const sessionName = profile?.name
      ?? (isDm ? `私聊 ${s.key.replace('dm:', '').slice(0, 8)}`
               : `群聊 ${s.key.replace('group:', '').slice(0, 8)}`);
    return {
      ...s,
      sessionName,
      sessionType: isDm ? 'dm' : 'group',
      affinity,
    };
  });
  res.json({ enabled: true, sessions });
});

app.post('/api/inner/mood', (req, res) => {
  // body: { key, joy?, stress?, fatigue?, affinity?: { uid: number } }
  const { key, ...patch } = req.body ?? {};
  if (!key || typeof key !== 'string') {
    return res.status(400).json({ error: '缺少 key' });
  }
  if (!engine.mood.enabled) {
    return res.status(400).json({ error: '情绪状态机未启用' });
  }
  const profile = engine.groupStore.get(key);
  const nicknames = profile?.nicknames ?? {};
  const state = engine.mood.set(key, patch);
  const affinity = Object.entries(state.affinity).map(([uid, value]) => ({
    uid, nickname: nicknames[uid] ?? uid.slice(-8), value,
  }));
  const isDm = key.startsWith('dm:');
  const sessionName = profile?.name
    ?? (isDm ? `私聊 ${key.replace('dm:', '').slice(0, 8)}`
             : `群聊 ${key.replace('group:', '').slice(0, 8)}`);
  res.json({
    key, sessionName, sessionType: isDm ? 'dm' : 'group',
    state, mode: engine.mood.mode(key), affinity,
  });
});

app.post('/api/inner/mood/reset', (req, res) => {
  const { key } = req.body ?? {};
  if (!key) return res.status(400).json({ error: '缺少 key' });
  if (!engine.mood.enabled) return res.status(400).json({ error: '情绪状态机未启用' });
  const state = engine.mood.reset(key);
  res.json({ ok: true, key, state });
});

app.get('/api/inner/diary', (req, res) => {
  res.json(engine.diary.list(Number(req.query.limit) || 10000));
});

app.get('/api/inner/diary/search', (req, res) => {
  const q = String(req.query.q ?? '');
  res.json(engine.diary.search(q, Number(req.query.limit) || 20));
});

app.post('/api/inner/diary', (req, res) => {
  const b = req.body ?? {};
  if (!String(b.trigger ?? '').trim()) return res.status(400).json({ ok: false, error: '缺少触发内容' });
  const entry = engine.diary.add({
    trigger: String(b.trigger).slice(0, 400),
    feeling: String(b.feeling ?? '').slice(0, 400),
    reflection: String(b.reflection ?? '').slice(0, 400),
    takeaway: String(b.takeaway ?? '').slice(0, 200),
    mood: b.mood ? String(b.mood).slice(0, 20) : undefined,
    secret: b.secret !== false,
  });
  res.json({ ok: true, data: entry });
});

app.delete('/api/inner/diary/:id', (req, res) => {
  res.json({ ok: engine.diary.remove(req.params.id) });
});

app.get('/api/inner/evolution', (_req, res) => {
  res.json(engine.evolution.list(5000));
});

app.post('/api/inner/evolution/:id/decide', (req, res) => {
  const status = req.body?.status;
  if (status !== 'accepted' && status !== 'rejected') {
    return res.status(400).json({ ok: false, error: 'status 只能是 accepted / rejected' });
  }
  const note = engine.evolution.decide(req.params.id, status);
  if (!note) return res.status(404).json({ ok: false, error: '未找到该草稿' });
  res.json({ ok: true, data: note });
});

app.get('/api/inner/memories', (req, res) => {
  res.json(engine.coreMemory.list(Number(req.query.limit) || 10000));
});

app.post('/api/inner/memories', (req, res) => {
  const b = req.body ?? {};
  const item = engine.coreMemory.add({
    text: String(b.text ?? ''),
    emotion: Number(b.emotion) || 3,
    source: 'manual',
  });
  res.json({ ok: !!item, data: item });
});

app.delete('/api/inner/memories/:id', (req, res) => {
  res.json({ ok: engine.coreMemory.remove(req.params.id) });
});

// ---------- 记忆管理 ----------
app.get('/api/mem0/ping', async (_req, res) => {
  try {
    res.json(await engine.mem0.ping());
  } catch (err: any) {
    res.status(500).json({ ok: false, message: err?.message ?? 'ping 失败' });
  }
});

app.post('/api/mem0/search', async (req, res) => {
  try {
    const { query, userId, agentId, topK } = req.body ?? {};
    const scope = { userId: userId || undefined, agentId: agentId || undefined };
    // mem0 要求 filters 至少含 user_id / agent_id；都没有时走全量暴力检索
    const results = scope.userId || scope.agentId
      ? await engine.mem0.search(query ?? '', scope, topK)
      : await engine.mem0.searchAll(query ?? '', topK);
    res.json({ ok: true, results });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/mem0', async (req, res) => {
  try {
    const userId = (req.query.userId ?? req.query.user_id) as string | undefined;
    const agentId = (req.query.agentId ?? req.query.agent_id) as string | undefined;
    const scope = userId || agentId ? { userId, agentId } : undefined;

    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(200, Math.max(1, Number(req.query.pageSize) || 20));
    const sort = (req.query.sort === 'asc' ? 'asc' : 'desc') as 'desc' | 'asc';

    const r = await engine.mem0.pageAll(page, pageSize, scope, sort);
    res.json(r);
  } catch (err: any) {
    logger.warn('[api] /api/mem0 查询失败', err?.message ?? err);
    res.status(500).json({ ok: false, error: err?.message ?? '查询失败', items: [], total: 0, page: 1, pageSize: 20 });
  }
});

app.delete('/api/mem0', async (req, res) => {
  try {
    const userId = (req.query.userId ?? req.query.user_id) as string | undefined;
    const agentId = (req.query.agentId ?? req.query.agent_id) as string | undefined;
    const ok = await engine.mem0.clearScope({ userId, agentId });
    res.json({ ok });
  } catch (err: any) {
    logger.warn('[api] /api/mem0 清空失败', err?.message ?? err);
    res.status(500).json({ ok: false, error: err?.message ?? '清空失败' });
  }
});

// ╔══════════════════════════════════════════════════════╗
// ║ ⑧ 知识库（Embedding 测试 / 文档 CRUD / 搜索 / 标签 / import）║
// ╚══════════════════════════════════════════════════════╝
app.post('/api/embedders/test', async (req, res) => {
  try {
    const body = req.body ?? {};
    const p = body?.provider as LLMProvider;
    const modelId: string = body?.modelId;
    if (!p?.apiKey) throw new Error('API Key 不能为空');
    if (!modelId) throw new Error('modelId 不能为空');
    const vecs = await embed(p, modelId, ['embedding 测试']);
    const dimension = vecs[0]?.length ?? 0;
    if (!dimension) throw new Error('模型没有返回向量');
    res.json({ ok: true, dimension });
  } catch (err: any) {
    res.json({ ok: false, message: err.message });
  }
});

// ---------- 知识库 ----------

// multer：文件上传走内存 buffer，不落盘；单文件上限 20MB
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

app.get('/api/kb', (_req, res) => {
  const embedder = engine.knowledge.embedderInfo();
  res.json({
    enabled: engine.knowledge.enabled,
    mode: engine.knowledge.vectorEnabled ? 'vector' : 'keyword',
    embedder,
    tags: engine.knowledge.tags(),
    aliases: engine.knowledge.aliases(),
  });
});

app.get('/api/kb/docs', (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(200, Math.max(1, Number(req.query.pageSize) || 20));
  res.json(engine.knowledge.listDocs(page, pageSize));
});

app.get('/api/kb/docs/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ ok: false, error: '文档 id 不合法' });
  const doc = engine.knowledge.getDoc(id);
  if (!doc) return res.status(404).json({ ok: false, error: '文档不存在' });
  res.json(doc);
});

app.post('/api/kb/docs', async (req, res) => {
  try {
    const b = req.body ?? {};
    const id = await engine.knowledge.addDoc({
      title: String(b.title ?? ''),
      content: String(b.content ?? ''),
      tags: Array.isArray(b.tags) ? b.tags.map(String) : undefined,
      source: b.source ? String(b.source) : '',
    });
    res.json({ ok: true, id });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.put('/api/kb/docs/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) throw new Error('文档 id 不合法');
    const b = req.body ?? {};
    await engine.knowledge.updateDoc(id, {
      title: String(b.title ?? ''),
      content: String(b.content ?? ''),
      tags: Array.isArray(b.tags) ? b.tags.map(String) : undefined,
      source: b.source ? String(b.source) : '',
    });
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/kb/docs/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ ok: false, error: '文档 id 不合法' });
  engine.knowledge.deleteDoc(id);
  res.json({ ok: true });
});

app.post('/api/kb/search', async (req, res) => {
  try {
    const { query, tags } = req.body ?? {};
    const tagList = Array.isArray(tags) ? tags.map(String) : undefined;
    const results = await engine.knowledge.search(String(query ?? ''), {
      tags: tagList,
      strict: !!tagList?.length,
      topK: req.body?.topK ? Number(req.body.topK) : undefined,
    });
    res.json({ ok: true, results });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/kb/tags', (_req, res) => {
  res.json(engine.knowledge.tags());
});

/** 导出整个知识库为 JSON（含完整正文与别名），可直接给另一台机器人导入 */
app.get('/api/kb/export', (_req, res) => {
  const payload = {
    version: 1,
    exportedAt: Date.now(),
    aliases: engine.knowledge.aliases(),
    docs: engine.knowledge.listAllDocs().map((d) => ({
      title: d.title,
      content: d.content,
      tags: d.tags,
      source: d.source,
    })),
  };
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('content-disposition', `attachment; filename="kb-export-${stamp}.json"`);
  res.json(payload);
});

/** 合并导入知识库 JSON：按标题去重，已存在的跳过，只新增缺失的 */
app.post('/api/kb/import', upload.single('file'), async (req, res) => {
  try {
    let payload: any;
    if (req.file) {
      const raw = req.file.buffer.toString('utf8');
      try {
        payload = JSON.parse(raw);
      } catch {
        return res.status(400).json({ ok: false, message: '文件不是合法的 JSON' });
      }
    } else {
      payload = req.body ?? {};
    }

    const rawDocs = Array.isArray(payload?.docs) ? payload.docs : Array.isArray(payload) ? payload : null;
    if (!rawDocs) return res.status(400).json({ ok: false, message: '格式不正确：缺少 docs 数组' });

    const docs = rawDocs
      .filter((d: any) => d && typeof d.title === 'string' && typeof d.content === 'string')
      .map((d: any) => ({
        title: d.title,
        content: d.content,
        tags: Array.isArray(d.tags) ? d.tags.map(String) : [],
        source: d.source ? String(d.source) : '',
      }));
    if (docs.length === 0) {
      return res.status(400).json({ ok: false, message: '没有可导入的文档（每篇需要 title 与 content）' });
    }
    if (docs.length > 5000) {
      return res.status(400).json({ ok: false, message: '单次最多导入 5000 篇' });
    }

    const aliases =
      payload?.aliases && typeof payload.aliases === 'object' && !Array.isArray(payload.aliases)
        ? (payload.aliases as Record<string, string>)
        : undefined;

    const result = await engine.knowledge.importMerge({ docs, aliases });
    res.json({ ok: true, ...result });
  } catch (err: any) {
    logger.warn('[kb.import] 失败', err?.message ?? err);
    res.status(500).json({ ok: false, message: String(err?.message ?? err) });
  }
});

app.get('/api/kb/aliases', (_req, res) => {
  res.json(engine.knowledge.aliases());
});

app.post('/api/kb/aliases', (req, res) => {
  const map = req.body?.aliases ?? req.body ?? {};
  res.json({ ok: true, aliases: engine.knowledge.setAliases(map) });
});

/** AI 生成知识库条目（只返回草稿，不入库） */
app.post('/api/kb/ai-generate', async (req, res) => {
  try {
    const desc = String(req.body?.description ?? '').trim();
    if (!desc) return res.status(400).json({ ok: false, message: '请输入要整理成知识库的内容描述' });
    if (!engine.ctx?.complete) return res.status(500).json({ ok: false, message: '模型调用未就绪' });
    const doc = await generateFromDescription(engine.ctx.complete, desc);
    res.json({ ok: true, doc });
  } catch (e: any) {
    logger.warn('[kb.ai-generate] 失败', e?.message ?? e);
    res.status(500).json({ ok: false, message: String(e?.message ?? e) });
  }
});

/** 文件上传 → 解析 → LLM 整理成一个或多个知识库条目（只返回草稿，不入库） */
app.post('/api/kb/import-file', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ ok: false, message: '请上传文件（xlsx / docx / md / txt 等）' });
    if (!engine.ctx?.complete) return res.status(500).json({ ok: false, message: '模型调用未就绪' });
    const filename = req.file.originalname || 'upload';
    const text = await extractTextFromFile(filename, req.file.buffer);
    if (!text.trim()) return res.status(400).json({ ok: false, message: '未能从文件中提取出文本' });
    const docs = await parseRawTextIntoDocs(engine.ctx.complete, text, filename);
    res.json({ ok: true, docs, extractedChars: text.length });
  } catch (e: any) {
    logger.warn('[kb.import-file] 失败', e?.message ?? e);
    res.status(500).json({ ok: false, message: String(e?.message ?? e) });
  }
});

// ---------- 定时提醒 ----------
// ╔══════════════════════════════════════════════════════╗
// ║ ⑨ 提醒 & Git 同步                                   ║
// ╚══════════════════════════════════════════════════════╝
app.get('/api/reminders', (_req, res) => {
  res.json(engine.reminders.list());
});

app.post('/api/reminders', (req, res) => {
  try {
    const b = req.body ?? {};
    const item = engine.reminders.create({
      content: b.content,
      time: b.time,
      repeat: b.repeat,
      date: b.date,
      target: String(b.target ?? '').trim(),
      sessionKey: b.sessionKey,
      sessionName: b.sessionName,
      userId: b.userId,
      userName: b.userName,
    });
    res.json({ ok: true, item });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/reminders/:id', (req, res) => {
  const ok = engine.reminders.remove(req.params.id);
  res.json({ ok });
});

app.post('/api/reminders/:id/toggle', (req, res) => {
  const item = engine.reminders.setEnabled(req.params.id, !!req.body?.enabled);
  if (!item) return res.status(404).json({ ok: false, error: '提醒不存在' });
  res.json({ ok: true, item });
});

app.post('/api/reminders/:id/test', async (req, res) => {
  const result = await engine.reminders.test(req.params.id);
  res.json(result);
});

// ---------- 私有仓库同步 ----------
app.get('/api/sync', (_req, res) => {
  res.json({
    enabled: !!config.sync?.enabled,
    remote: config.sync?.remote ?? '',
    branch: config.sync?.branch ?? 'main',
    lastSyncAt: config.sync?.lastSyncAt ?? 0,
    lastStatus: config.sync?.lastStatus ?? 'idle',
    lastMessage: config.sync?.lastMessage ?? '',
  });
});

/**
 * 手动触发一次 push
 * body 可选覆盖：{ remote?, branch?, token?, includeConfig?, message? }
 */
app.post('/api/sync/push', async (req, res) => {
  try {
    const body = req.body ?? {};
    const result = await syncer.push({
      remote: body.remote,
      branch: body.branch,
      username: body.username,
      token: body.token,
      includeConfig: !!body.includeConfig,
      message: body.message,
    });
    res.json({
      ok: result.ok,
      logs: result.logs,
      commit: result.commit,
      elapsed: result.elapsed,
      error: result.error,
    });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message, logs: [] });
  }
});

app.post('/api/sync/pull', async (req, res) => {
  try {
    const body = req.body ?? {};
    const result = await syncer.pull({
      remote: body.remote,
      branch: body.branch,
      username: body.username,
      token: body.token,
    });
    // pull 写回了 data/groups.json，需要让内存里的 groupStore 重新读盘
    if (result.ok) {
      engine.groupStore.reload();
      engine.reminders.reload();
    }
    // pull 完恢复 engine.reloadConfig（读新的 config.local.yaml）
    try {
      await engine.reloadConfig(config);
    } catch (e: any) {
      logger.warn(`[sync] pull 后 reloadConfig 失败: ${e?.message}`);
    }
    syncer.start();
    res.json({
      ok: result.ok,
      logs: result.logs,
      elapsed: result.elapsed,
      error: result.error,
      restored: result.restored,
    });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message, logs: [] });
  }
});

// ---------- 素材库 CRUD ----------
// 本地备份文件通过 /media 静态暴露给浏览器预览 + QQ 二进制上传
app.use('/media', express.static(path.join(DATA_DIR, 'media'), { maxAge: '7d' }));

app.get('/api/media-library', (_req, res) => {
  const items = engine.mediaLibrary
    .list()
    .sort((a: any, b: any) => b.createdAt - a.createdAt)
    .map((x: any) => ({ ...x }));
  res.json({
    ok: true,
    data: items,
    tagGroups: STICKER_TAG_GROUPS.map((g) => ({ key: g.key, label: g.label, tags: g.tags.map((t) => ({ tag: t.tag, desc: t.desc })) })),
  });
});

// 手动新增素材（管理页用）：给 URL 或给 base64 都行，fetch 拿 Buffer 后存本地
app.post('/api/media-library', async (req, res) => {
  const body = req.body ?? {};
  const description = body.description?.trim();
  if (!description) { res.status(400).json({ ok: false, error: 'description 必填' }); return; }
  // 素材类型：sticker=表情包 / image=普通图片，默认 sticker
  const kind: 'sticker' | 'image' = body.kind === 'image' ? 'image' : 'sticker';

  let buf: Buffer | null = null;
  let ext = 'jpg';
  const url = body.url?.trim();
  const base64 = body.base64?.trim();

  if (base64) {
    const b64 = base64.replace(/^data:image\/\w+;base64,/, '');
    buf = Buffer.from(b64, 'base64');
    const m = base64.match(/^data:image\/(\w+)/);
    if (m) ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  } else if (url) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      buf = Buffer.from(await r.arrayBuffer());
      const ct = r.headers.get('content-type') ?? '';
      ext = ct.includes('gif') ? 'gif' : ct.includes('png') ? 'png' : 'jpg';
    } catch (e: any) {
      res.status(400).json({ ok: false, error: `下载图片失败: ${e?.message ?? e}` }); return;
    }
  } else {
    res.status(400).json({ ok: false, error: '需要 url 或 base64' }); return;
  }
  if (!buf?.length || buf.length > 5 * 1024 * 1024) {
    res.status(400).json({ ok: false, error: '图片为空或超过 5MB' }); return;
  }

  const item = await engine.mediaLibrary.add({
    buf, ext, description, kind,
    note: body.note?.trim(),
    tags: Array.isArray(body.tags) ? body.tags : [],
    source: 'manual',
  }, engine.config.media);
  if (!item) {
    res.status(400).json({ ok: false, error: '入库失败（dHash 命中重复或超过容量上限）' }); return;
  }
  res.json({ ok: true, data: item });
});

app.put('/api/media-library/:id', (req, res) => {
  const kind = req.body.kind === 'sticker' || req.body.kind === 'image' ? req.body.kind : undefined;
  const item = engine.mediaLibrary.update(req.params.id, {
    description: req.body.description,
    note: req.body.note,
    tags: Array.isArray(req.body.tags) ? req.body.tags : undefined,
    kind,
  });
  if (!item) { res.status(404).json({ ok: false, error: '素材不存在' }); return; }
  res.json({ ok: true, data: item });
});

app.delete('/api/media-library/:id', (req, res) => {
  const ok = engine.mediaLibrary.remove(req.params.id);
  if (!ok) { res.status(404).json({ ok: false, error: '素材不存在' }); return; }
  res.json({ ok: true });
});

// 一键去重：补 hash + library item 去重 + media 文件去重 + 清丢失/脏数据
// 同时扫描 bots/*/data/media-library.json（子机器人的数据）
app.post('/api/media-library/dedup', async (_req, res) => {
  const results: Array<{ bot: string; itemsRemoved: number; filesRemoved: number; missingRemoved: number; orphanRemoved: number; repaired: number; orphanFilesRemoved: number; remaining: number }> = [];
  const main = await engine.mediaLibrary.dedup();
  results.push({ bot: 'main', ...main, remaining: engine.mediaLibrary.list().length });
  const botsDir = path.join(process.cwd(), 'server', 'bots');
  if (fs.existsSync(botsDir)) {
    for (const botId of fs.readdirSync(botsDir)) {
      const subJson = path.join(botsDir, botId, 'data', 'media-library.json');
      if (!fs.existsSync(subJson)) continue;
      const sub = new MediaLibrary(subJson);
      const r = await sub.dedup();
      results.push({ bot: botId, ...r, remaining: sub.list().length });
    }
  }
  const total = results.reduce((a, r) => ({
    itemsRemoved: a.itemsRemoved + r.itemsRemoved,
    filesRemoved: a.filesRemoved + r.filesRemoved,
    missingRemoved: a.missingRemoved + r.missingRemoved,
    orphanRemoved: a.orphanRemoved + r.orphanRemoved,
    repaired: a.repaired + r.repaired,
    orphanFilesRemoved: a.orphanFilesRemoved + r.orphanFilesRemoved,
  }), { itemsRemoved: 0, filesRemoved: 0, missingRemoved: 0, orphanRemoved: 0, repaired: 0, orphanFilesRemoved: 0 });
  res.json({ ok: true, ...total, perBot: results });
});

// 清理未标注素材（tags 为空）：没有标签无法按标签选图，直接删除条目 + 本地文件
// 同时扫描 bots/*/data/media-library.json
app.post('/api/media-library/purge-untagged', async (_req, res) => {
  try {
    const results: Array<{ bot: string; removed: number; remaining: number }> = [];
    if (engine?.mediaLibrary) {
      const removed = engine.mediaLibrary.purgeUntagged();
      results.push({ bot: 'main', removed, remaining: engine.mediaLibrary.list().length });
    }
    const botsDir = path.join(process.cwd(), 'server', 'bots');
    if (fs.existsSync(botsDir)) {
      for (const botId of fs.readdirSync(botsDir)) {
        const subJson = path.join(botsDir, botId, 'data', 'media-library.json');
        if (!fs.existsSync(subJson)) continue;
        const sub = new MediaLibrary(subJson);
        const removed = sub.purgeUntagged();
        results.push({ bot: botId, removed, remaining: sub.list().length });
      }
    }
    const removed = results.reduce((a, r) => a + r.removed, 0);
    res.json({ ok: true, removed, perBot: results });
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// 批量重新打标：用当前激活的 LLM 给表情包补固定词表标签 + 简短描述
// 默认只处理没有 tags 的；force=true 全部重打。同时扫描 bots/*/data/media-library.json
app.post('/api/media-library/retag', async (req, res) => {
  try {
    if (!engine?.config) {
      res.status(400).json({ ok: false, error: 'engine 未就绪' });
      return;
    }
    const { force = false, providerId, modelId } = (req.body ?? {}) as {
      force?: boolean;
      providerId?: string;
      modelId?: string;
    };
    const libs: Array<{ name: string; lib: MediaLibrary }> = [];
    if (engine.mediaLibrary) libs.push({ name: 'main', lib: engine.mediaLibrary });
    const botsDir = path.join(process.cwd(), 'server', 'bots');
    if (fs.existsSync(botsDir)) {
      for (const botId of fs.readdirSync(botsDir)) {
        const subJson = path.join(botsDir, botId, 'data', 'media-library.json');
        if (!fs.existsSync(subJson)) continue;
        libs.push({ name: botId, lib: new MediaLibrary(subJson) });
      }
    }
    let updated = 0;
    let failed = 0;
    let total = 0;
    for (const { name, lib } of libs) {
      const targets = lib.list().filter((x) => x.kind === 'sticker' && (force || !x.tags?.length));
      if (!targets.length) continue;
      total += targets.length;
      const results = await classifyStickers(engine.config, targets, { providerId, modelId });
      let libUpdated = 0;
      let libFailed = 0;
      for (const it of targets) {
        const r = results.get(it.id);
        if (!r) { libFailed++; continue; }
        const u = lib.update(it.id, { tags: r.tags, description: r.desc || it.description });
        if (u) libUpdated++;
        else libFailed++;
      }
      updated += libUpdated;
      failed += libFailed;
      logger.info(`[media] retag ${name}: total=${targets.length}, updated=${libUpdated}, failed=${libFailed}`);
    }
    res.json({ ok: true, updated, failed, total });
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// 重新分类：对库里 kind=sticker 的素材重跑识图，按 subtype 修正 kind（非表情包降级为 image）
// 同时扫描 bots/*/data/media-library.json；可选 providerId/modelId 覆盖视觉模型
app.post('/api/media-library/reclassify', async (req, res) => {
  try {
    if (!engine?.config) {
      res.status(400).json({ ok: false, error: 'engine 未就绪' });
      return;
    }
    const { providerId, modelId } = (req.body ?? {}) as {
      providerId?: string;
      modelId?: string;
    };
    const libs: Array<{ name: string; lib: MediaLibrary }> = [];
    if (engine.mediaLibrary) libs.push({ name: 'main', lib: engine.mediaLibrary });
    const botsDir = path.join(process.cwd(), 'server', 'bots');
    if (fs.existsSync(botsDir)) {
      for (const botId of fs.readdirSync(botsDir)) {
        const subJson = path.join(botsDir, botId, 'data', 'media-library.json');
        if (!fs.existsSync(subJson)) continue;
        libs.push({ name: botId, lib: new MediaLibrary(subJson) });
      }
    }
    let total = 0;
    let changed = 0;
    let updated = 0;
    let failed = 0;
    for (const { name, lib } of libs) {
      const targets = lib.list().filter((x) => x.kind === 'sticker');
      total += targets.length;
      let libChanged = 0;
      let libUpdated = 0;
      let libFailed = 0;
      let cursor = 0;
      const worker = async () => {
        while (cursor < targets.length) {
          const it = targets[cursor++];
          try {
            const local = lib.localBuffer(it);
            if (!local) { libFailed++; continue; }
            const ext = (local.fileName.split('.').pop() ?? '').toLowerCase();
            const mime = ext === 'gif' ? 'image/gif' : ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
            const r = await describeImageBuffer(engine.config, local.data, mime, { providerId, modelId });
            if (!r) { libFailed++; continue; }
            if (r.kind === 'image') {
              lib.update(it.id, { kind: 'image', description: r.desc, tags: [] });
              libChanged++;
            } else {
              lib.update(it.id, { description: r.desc, tags: r.tags });
              libUpdated++;
            }
          } catch (e: any) {
            logger.warn(`[media] reclassify ${name} ${it.id} 失败`, e?.message ?? e);
            libFailed++;
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, Math.max(1, targets.length)) }, () => worker()));
      changed += libChanged;
      updated += libUpdated;
      failed += libFailed;
      logger.info(`[media] reclassify ${name}: total=${targets.length}, changed=${libChanged}, updated=${libUpdated}, failed=${libFailed}`);
    }
    res.json({ ok: true, total, changed, updated, failed });
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// 直接发表情包到指定群（debug 用）
app.post('/api/debug/send-sticker', async (req, res) => {
  const { channelId, itemId } = req.body ?? {};
  if (!channelId || !itemId) return res.status(400).json({ ok: false, error: 'need channelId and itemId' });
  const item = engine.mediaLibrary.get(itemId);
  if (!item) return res.status(404).json({ ok: false, error: '素材不存在' });
  const buf = engine.mediaLibrary.localBuffer(item);
  if (!buf) return res.status(400).json({ ok: false, error: '本地备份丢失，请先 dedup 清理' });
  const ok = await engine.qq.sendMediaBuffer(channelId, buf.data, buf.fileName, false);
  if (ok) engine.mediaLibrary.markUsed(itemId);
  res.json({ ok, method: 'buffer', item: itemId, channelId });
});

// ---------- 静态前端（打包 / 生产模式） ----------
if (fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST));
  // SPA fallback：非 API 路径都交给 index.html
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
    res.sendFile(path.join(CLIENT_DIST, 'index.html'));
  });
  logger.info(`[api] 托管前端静态文件: ${CLIENT_DIST}`);
}

// ---------- 启动 ----------
// 端口被占用说明已经有一个实例在跑（用户又点了一次快捷方式）：
// 不要静默退出，直接把控制台打开，否则用户会觉得「点了没反应」。
server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    const url = `http://localhost:${config.server.port}`;
    logger.warn(`[api] 端口 ${config.server.port} 已被占用，可能已有实例在运行 → 打开控制台 ${url}`);
    if (process.env.RABBIT_OPEN_BROWSER === '1') openConsole(url);
    setTimeout(() => process.exit(0), 1200);
    return;
  }
  logger.error('[api] 服务启动失败', err);
  process.exit(1);
});


// ╔══════════════════════════════════════════════════════╗
// ║ ⑩ HTTP Server / WebSocket / 生命周期                ║
// ╚══════════════════════════════════════════════════════╝
server.listen(config.server.port, config.server.host, async () => {
  logger.info(`[api] REST + WS listening on http://${config.server.host}:${config.server.port}`);

  // 写 pid 文件，打包版的 stop.cmd 靠它精确停止本进程
  try {
    fs.writeFileSync(path.join(DATA_DIR, 'rabbit.pid'), String(process.pid), 'utf-8');
  } catch (err) {
    logger.warn('[api] 写入 pid 文件失败', err);
  }

  // 启动前的凭据兜底校验：手工复制配置时也要拦住
  const startupConflict = findCredentialConflict(config.qq.appId, config.qq.appSecret, BOT_ID);
  if (startupConflict) {
    logger.error(
      `[bots] 凭据冲突：${startupConflict.field === 'appId' ? 'AppID' : 'AppSecret'} 与机器人「${startupConflict.botName}」相同，已阻止连接 QQ，请在配置页修改`,
    );
  } else if (!desiredRunningOf(BOT_ID)) {
    // 用户上次手动停过这个机器人：控制台照常启动，但不拉起引擎
    logger.info(`[bots] ${BOT_ID} 上次为已停止状态，本次不自动启动（控制台可用，可在机器人管理里点「启动」）`);
  } else {
    try {
      await engine.start();
      syncer.start();
      setSelfRunning(true);
    } catch (err) {
      logger.error('[engine] 启动失败', err);
    }
  }

  try {
    await autoStartBots();
  } catch (err) {
    logger.warn('[bots] 从机器人自动启动失败', err);
  }

  // 打包版启动时自动打开控制台
  if (process.env.RABBIT_OPEN_BROWSER === '1') {
    const url = `http://localhost:${config.server.port}`;
    setTimeout(() => openConsole(url), 800);
  }
});

app.post('/api/shutdown', (_req, res) => {
  res.json({ ok: true });
  setTimeout(() => { void shutdown(); }, 300);
});

const shutdown = async () => {
  syncer.stop();
  try { await engine.stop(); } catch { /* ignore */ }
  // 浏览器还挂着 WS，先强制断开，否则 server.close 永远等不到回调
  for (const client of wss.clients) {
    try { client.terminate(); } catch { /* ignore */ }
  }
  wss.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('exit', () => {
  try {
    // 只删自己写的 pid：重复启动的实例不能把正在运行那个实例的 pid 文件删掉
    const pidFile = path.join(DATA_DIR, 'rabbit.pid');
    if (fs.readFileSync(pidFile, 'utf-8').trim() === String(process.pid)) fs.unlinkSync(pidFile);
  } catch { /* ignore */ }
});

/** 用系统默认浏览器打开控制台 */
function openConsole(url: string) {
  if (process.platform === 'win32') {
    // execFile 传 argv，避免 cmd 的引号解析问题
    execFile('cmd', ['/c', 'start', '', url], { windowsHide: true }, () => {});
  } else if (process.platform === 'darwin') {
    execFile('open', [url], () => {});
  } else {
    execFile('xdg-open', [url], () => {});
  }
}
