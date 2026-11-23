import express from 'express';
import cors from 'cors';
import { WebSocketServer } from 'ws';
import http from 'node:http';
import { loadConfig, saveConfig, schema } from './config.js';
import type { BotConfig, LLMProvider } from './types.js';
import { NewBotEngine } from './engine.js';
import { logger } from './logger.js';
import { compilePersona } from './persona-compiler.js';
import { normalizePersona } from './persona.js';
import { discoverModels, chat, embed } from './llm-provider.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
logger.attach(wss);

let config = loadConfig();
let engine = new NewBotEngine(config);

// ---------- Config（脱敏只用于日志，GET 返回完整值） ----------
function maskKey(key: string): string {
  if (!key) return '';
  if (key.length <= 8) return '●'.repeat(key.length);
  return key.slice(0, 3) + '●'.repeat(Math.max(0, key.length - 6)) + key.slice(-3);
}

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

app.get('/api/logs', (_req, res) => {
  res.json(logger.getHistory());
});

app.post('/api/compile-persona', (req, res) => {
  try {
    const persona = normalizePersona(req.body);
    const prompt = compilePersona(persona);
    res.json({ prompt, length: prompt.length });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/restart', async (_req, res) => {
  try {
    await engine.stop();
    engine = new NewBotEngine(config);
    await engine.start();
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ---------- 群聊管理 ----------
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
    const updated = engine.groupStore.update(req.params.guildId, req.body ?? {});
    res.json({ ok: true, data: updated });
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

// ---------- 记忆管理 ----------
app.get('/api/mem0/ping', async (_req, res) => {
  res.json(await engine.mem0.ping());
});

app.post('/api/mem0/search', async (req, res) => {
  try {
    const { query, userId, agentId, topK } = req.body ?? {};
    const results = await engine.mem0.search(query ?? '', { userId, agentId }, topK);
    res.json({ ok: true, results });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/mem0', async (req, res) => {
  const { userId, agentId } = req.query;
  res.json(await engine.mem0.list({ userId: userId as string, agentId: agentId as string }));
});

app.delete('/api/mem0', async (req, res) => {
  const { userId, agentId } = req.query;
  const ok = await engine.mem0.clearScope({ userId: userId as string, agentId: agentId as string });
  res.json({ ok });
});

// ---------- 启动 ----------
server.listen(config.server.port, config.server.host, async () => {
  logger.info(`[api] REST + WS listening on http://${config.server.host}:${config.server.port}`);
  try {
    await engine.start();
  } catch (err) {
    logger.error('[engine] 启动失败', err);
  }
});

const shutdown = async () => {
  await engine.stop();
  server.close(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
