/**
 * 多机器人管理
 *
 * - 当前进程（7788）同时充当管理器，额外机器人以独立子进程运行，各自监听一个端口
 * - 每个机器人有自己的 config.local.yaml + data 目录，互不影响
 * - 凭据（AppID / AppSecret）在所有机器人之间强制唯一
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import yaml from 'yaml';
import { APP_ROOT, DATA_DIR } from './paths.js';
import { logger } from './logger.js';

export interface BotEntry {
  id: string;
  name: string;
  port: number;
  /** 相对 APP_ROOT 的配置路径 */
  configPath: string;
  /** 相对 APP_ROOT 的数据目录 */
  dataDir: string;
  /** 主机器人 = 当前进程本身 */
  isPrimary: boolean;
  createdAt: number;
  /** 子进程 pid（主机器人不使用） */
  pid?: number;
  /** 用户期望的运行状态：false = 手动停过，重启控制台后不要自动拉起 */
  desiredRunning?: boolean;
}

interface Registry {
  version: 1;
  bots: BotEntry[];
}

/** 当前进程对应的机器人 id；由启动脚本写入，主机器人默认 main */
export const BOT_ID = process.env.RABBIT_BOT_ID || 'main';
/** 只有主进程负责创建 / 启停其它机器人 */
export const IS_MANAGER = !process.env.RABBIT_BOT_ID;

export const BOTS_DIR = path.join(APP_ROOT, 'server', 'bots');
const REGISTRY_FILE = path.join(BOTS_DIR, 'registry.json');

/** 创建机器人时可同步的内容（配置 + 对应数据） */
export type SyncKey =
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

export const SYNC_KEYS: SyncKey[] = [
  'providers',
  'vision',
  'persona',
  'interaction',
  'memory',
  'knowledge',
  'tts',
  'media',
  'inner',
  'plugins',
  'groups',
  'reminders',
];

const CONFIG_GROUPS: Record<SyncKey, string[]> = {
  providers: ['providers', 'activeLLM', 'activeEmbedder'],
  vision: ['vision'],
  persona: ['persona'],
  interaction: ['reply', 'mood', 'proactive'],
  memory: ['mem0'],
  knowledge: ['knowledge'],
  tts: ['tts'],
  media: ['media'],
  inner: ['inner'],
  plugins: ['plugins', 'dshPlugins', 'dsh'],
  groups: [],
  reminders: [],
};

const DATA_COPIES: Partial<Record<SyncKey, string[]>> = {
  memory: ['mem0'],
  knowledge: ['kb.db', 'kb.db-wal', 'kb.db-shm'],
  tts: ['tts'],
  media: ['media-library.json', 'media'],
  inner: ['diary.json', 'evolution.json', 'core-memory.json'],
  groups: ['groups.json'],
  reminders: ['reminders.json'],
};

const children = new Map<string, ChildProcess>();

/** 当前进程内机器人的引擎运行状态（控制台进程本身也有启停） */
let selfRunning = false;
/** 当前进程内机器人的启停实现，由 index.ts 注入 */
let selfLifecycle: { start: () => Promise<void>; stop: () => Promise<void> } | null = null;

export function setSelfRunning(v: boolean) {
  selfRunning = v;
}

export function isSelfRunning(): boolean {
  return selfRunning;
}

export function setSelfLifecycle(h: { start: () => Promise<void>; stop: () => Promise<void> }) {
  selfLifecycle = h;
}

/** 上次退出前用户希望这个机器人是运行还是停止 */
export function desiredRunningOf(id: string): boolean {
  const b = readRegistry().bots.find((x) => x.id === id);
  return b ? b.desiredRunning !== false : true;
}

function setDesiredRunning(id: string, v: boolean) {
  const reg = readRegistry();
  const b = reg.bots.find((x) => x.id === id);
  if (!b) return;
  b.desiredRunning = v;
  writeRegistry(reg);
}

function abs(p: string): string {
  return path.isAbsolute(p) ? p : path.resolve(APP_ROOT, p);
}

function primaryEntry(): BotEntry {
  return {
    id: 'main',
    name: '默认机器人',
    port: Number(process.env.RABBIT_PORT) || 7788,
    configPath: path.relative(APP_ROOT, path.resolve(process.cwd(), 'config.local.yaml')),
    dataDir: path.relative(APP_ROOT, DATA_DIR),
    isPrimary: true,
    createdAt: 0,
  };
}

function readRegistry(): Registry {
  try {
    const raw = JSON.parse(fs.readFileSync(REGISTRY_FILE, 'utf-8'));
    if (raw?.version === 1 && Array.isArray(raw.bots)) {
      // 旧版本把当前进程叫「主机器人」，现在不分主次，统一显示为「默认机器人」
      for (const b of raw.bots) {
        if (b?.isPrimary && b.name === '主机器人') b.name = '默认机器人';
      }
      return raw;
    }
  } catch {
    /* 首次运行 */
  }
  const reg: Registry = { version: 1, bots: [primaryEntry()] };
  writeRegistry(reg);
  return reg;
}

function writeRegistry(reg: Registry) {
  fs.mkdirSync(BOTS_DIR, { recursive: true });
  fs.writeFileSync(REGISTRY_FILE, JSON.stringify(reg, null, 2), 'utf-8');
}

/** 读取某个机器人的原始配置（不经过 zod，避免写回副作用） */
export function readRawConfig(entry: BotEntry): Record<string, any> {
  try {
    return yaml.parse(fs.readFileSync(abs(entry.configPath), 'utf-8')) ?? {};
  } catch {
    return {};
  }
}

export function botQq(entry: BotEntry): { appId: string; appSecret: string } {
  const raw = readRawConfig(entry);
  return {
    appId: String(raw?.qq?.appId ?? '').trim(),
    appSecret: String(raw?.qq?.appSecret ?? '').trim(),
  };
}

/**
 * 强制校验：AppID / AppSecret 不能与其它机器人相同
 * 返回冲突信息；无冲突返回 null
 */
export function findCredentialConflict(
  appId: string,
  appSecret: string,
  excludeId: string,
): { field: 'appId' | 'appSecret'; botId: string; botName: string } | null {
  const id = String(appId ?? '').trim();
  const secret = String(appSecret ?? '').trim();
  for (const b of readRegistry().bots) {
    if (b.id === excludeId) continue;
    const q = botQq(b);
    if (id && q.appId && id === q.appId) return { field: 'appId', botId: b.id, botName: b.name };
    if (secret && q.appSecret && secret === q.appSecret) {
      return { field: 'appSecret', botId: b.id, botName: b.name };
    }
  }
  return null;
}

async function alive(entry: BotEntry, timeoutMs = 800): Promise<boolean> {
  try {
    const r = await fetch(`http://127.0.0.1:${entry.port}/api/bot-info`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) return false;
    const j: any = await r.json();
    return j?.botId === entry.id;
  } catch {
    return false;
  }
}

export async function listBots() {
  const reg = readRegistry();
  const out = [];
  for (const b of reg.bots) {
    const q = botQq(b);
    out.push({
      id: b.id,
      name: b.name,
      port: b.port,
      isPrimary: b.isPrimary,
      configPath: b.configPath,
      dataDir: b.dataDir,
      appId: q.appId,
      appIdMasked: q.appId ? `${q.appId.slice(0, 4)}${'●'.repeat(Math.max(0, q.appId.length - 6))}${q.appId.slice(-2)}` : '',
      createdAt: b.createdAt,
      running: b.id === BOT_ID ? selfRunning : await alive(b),
      desiredRunning: b.desiredRunning !== false,
      self: b.id === BOT_ID,
    });
  }
  return out;
}

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '');
  // 中文名转成 bot-<n>，保持 id 可用于路径
  const ascii = base.replace(/[^a-z0-9-]/g, '');
  return ascii || 'bot';
}

function uniqueId(reg: Registry, name: string): string {
  const base = slugify(name);
  let id = base;
  let n = 2;
  while (reg.bots.some((b) => b.id === id)) id = `${base}-${n++}`;
  return id;
}

function allocatePort(reg: Registry): number {
  const used = new Set(reg.bots.map((b) => b.port));
  for (let p = 7801; p <= 7899; p++) {
    if (!used.has(p)) return p;
  }
  throw new Error('端口已用尽（7801-7899）');
}

function copyFileIfExists(src: string, dst: string) {
  if (!src || !fs.existsSync(src)) return;
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

function copyPathIfExists(src: string, dst: string) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.cpSync(src, dst, { recursive: true, force: true });
}

export interface CreateBotInput {
  name: string;
  appId: string;
  appSecret: string;
  /** 从哪个机器人复制；留空 = 空白配置 */
  sourceBotId?: string;
  sync?: SyncKey[];
}

export interface CreateBotResult {
  entry: BotEntry;
  url: string;
}

export async function createBot(input: CreateBotInput): Promise<CreateBotResult> {
  const name = String(input.name ?? '').trim();
  const appId = String(input.appId ?? '').trim();
  const appSecret = String(input.appSecret ?? '').trim();
  if (!name) throw new Error('机器人名称不能为空');
  if (!appId) throw new Error('AppID 不能为空');
  if (!appSecret) throw new Error('AppSecret 不能为空');

  const conflict = findCredentialConflict(appId, appSecret, '');
  if (conflict) {
    throw new Error(
      conflict.field === 'appId'
        ? `AppID 与机器人「${conflict.botName}」重复，不能使用同一个机器人`
        : `AppSecret 与机器人「${conflict.botName}」重复，不能使用同一个机器人`,
    );
  }

  const reg = readRegistry();
  const id = uniqueId(reg, name);
  const port = allocatePort(reg);
  const dir = path.join(BOTS_DIR, id);
  const configAbs = path.join(dir, 'config.local.yaml');
  const dataAbs = path.join(dir, 'data');

  const source = input.sourceBotId ? reg.bots.find((b) => b.id === input.sourceBotId) : undefined;
  const srcRaw = source ? readRawConfig(source) : {};
  const sync = new Set<SyncKey>((input.sync ?? []).filter((k) => SYNC_KEYS.includes(k)));

  const out: Record<string, any> = {};
  if (source) {
    for (const key of sync) {
      for (const field of CONFIG_GROUPS[key]) {
        if (srcRaw[field] !== undefined) out[field] = structuredClone(srcRaw[field]);
      }
    }
  }

  // 端口、凭据永远以新机器人为准，不参与同步
  out.server = { ...(srcRaw.server ?? {}), port, host: '0.0.0.0' };
  out.qq = {
    ...(srcRaw.qq ?? {}),
    appId,
    appSecret,
    sandbox: !!srcRaw?.qq?.sandbox,
  };

  // 同步过来的人格必须改用新机器人自己的名字，
  // 否则它会自称是原机器人（例如新子进程机器人自称主进程的名字）
  if (out.persona && typeof out.persona === 'object') out.persona.name = name;

  fs.mkdirSync(dataAbs, { recursive: true });
  fs.writeFileSync(configAbs, yaml.stringify(out), 'utf-8');

  // 数据文件按勾选复制（凭据类配置不会出现在这里）
  if (source) {
    const srcData = abs(source.dataDir);
    for (const key of sync) {
      for (const rel of DATA_COPIES[key] ?? []) {
        copyPathIfExists(path.join(srcData, rel), path.join(dataAbs, rel));
      }
    }
    // 参考音频同步后确认 sampleFile 指向实际存在的文件
    if (sync.has('tts')) {
      const sample = String(out?.tts?.provider?.sampleFile ?? '');
      if (sample && !fs.existsSync(path.join(dataAbs, 'tts', path.basename(sample)))) {
        out.tts.provider.sampleFile = '';
        fs.writeFileSync(configAbs, yaml.stringify(out), 'utf-8');
      }
    }
  }

  const entry: BotEntry = {
    id,
    name,
    port,
    configPath: path.relative(APP_ROOT, configAbs),
    dataDir: path.relative(APP_ROOT, dataAbs),
    isPrimary: false,
    createdAt: Date.now(),
  };
  reg.bots.push(entry);
  writeRegistry(reg);

  logger.info(`[bots] 已创建 ${id}（${name}）port=${port} 同步=${[...sync].join(',') || '无'}`);
  await startBot(entry.id);
  return { entry, url: `http://127.0.0.1:${port}/` };
}

export async function startBot(id: string): Promise<boolean> {
  const reg = readRegistry();
  const entry = reg.bots.find((b) => b.id === id);
  if (!entry) throw new Error('机器人不存在');

  // 当前控制台进程自己也是普通机器人：只启停引擎，不重启进程
  if (entry.id === BOT_ID) {
    if (selfRunning) return true;
    if (!selfLifecycle) throw new Error('当前机器人还在启动中，请稍后再试');
    await selfLifecycle.start();
    setSelfRunning(true);
    setDesiredRunning(id, true);
    logger.info(`[bots] 启动 ${id}（当前进程内）`);
    return true;
  }
  if (await alive(entry)) {
    setDesiredRunning(id, true);
    return true;
  }

  const script = path.join(APP_ROOT, 'server', 'dist', 'index.js');
  if (!fs.existsSync(script)) throw new Error('未找到 server/dist/index.js，请先构建');

  const child = spawn(process.execPath, [script], {
    cwd: path.join(APP_ROOT, 'server'),
    env: {
      ...process.env,
      NEW_BOT_CONFIG: abs(entry.configPath),
      RABBIT_DATA_DIR: abs(entry.dataDir),
      RABBIT_PORT: String(entry.port),
      RABBIT_BOT_ID: entry.id,
      RABBIT_OPEN_BROWSER: '0',
      // ⚠️ 关键：共享 dedup 目录 —— 让子进程和父进程用同一个 group-dedup.json！
      // Docker 里父进程 cwd 是 /app，dedup 文件在 /app/data/group-dedup.json
      // 显式传下去确保子进程也用这个
      RABBIT_SHARED_DEDUP_DIR: process.env.RABBIT_SHARED_DEDUP_DIR
        ?? path.resolve(process.cwd(), 'data'),
    },
    // 直接继承父进程 stdout(1)/stderr(2) → docker logs 实时可见
    stdio: ['ignore', 1, 2],
  });
  children.set(id, child);

  child.on('exit', (code) => {
    children.delete(id);
    if (code && code !== 0) logger.warn(`[bots] ${id} 进程退出 code=${code}`);
  });

  entry.pid = child.pid ?? 0;
  const latest = readRegistry();
  const idx = latest.bots.findIndex((b) => b.id === id);
  if (idx >= 0) latest.bots[idx].pid = entry.pid;
  writeRegistry(latest);

  logger.info(`[bots] 启动 ${id} port=${entry.port} pid=${entry.pid}`);
  setDesiredRunning(id, true);

  // 等端口就绪，避免前端立刻打开空白页
  for (let i = 0; i < 30; i++) {
    if (await alive(entry, 500)) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  logger.warn(`[bots] ${id} 启动超时`);
  return false;
}

export async function stopBot(id: string): Promise<boolean> {
  const reg = readRegistry();
  const entry = reg.bots.find((b) => b.id === id);
  if (!entry) throw new Error('机器人不存在');

  // 当前控制台进程自己也是普通机器人：只停引擎，控制台继续可用
  if (entry.id === BOT_ID) {
    if (!selfRunning) return true;
    if (!selfLifecycle) throw new Error('当前机器人还在启动中，请稍后再试');
    await selfLifecycle.stop();
    setSelfRunning(false);
    setDesiredRunning(id, false);
    logger.info(`[bots] 停止 ${id}（当前进程内，控制台继续运行）`);
    return true;
  }

  const child = children.get(id);
  child?.kill('SIGTERM');
  children.delete(id);

  if (entry.pid) {
    try {
      process.kill(entry.pid, 'SIGTERM');
    } catch {
      /* 已经退出 */
    }
  }
  entry.pid = 0;
  entry.desiredRunning = false;
  writeRegistry(reg);
  logger.info(`[bots] 停止 ${id}`);
  return true;
}

export async function removeBot(id: string): Promise<void> {
  const reg = readRegistry();
  const entry = reg.bots.find((b) => b.id === id);
  if (!entry) throw new Error('机器人不存在');
  // 控制台就运行在这个机器人的配置上，删掉会直接把它弄坏
  if (entry.id === BOT_ID) throw new Error('控制台所在的机器人不能删除');

  await stopBot(id);
  const latest = readRegistry();
  latest.bots = latest.bots.filter((b) => b.id !== id);
  writeRegistry(latest);

  const dir = path.dirname(abs(entry.configPath));
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (e: any) {
    logger.warn(`[bots] 删除目录失败: ${e?.message ?? e}`);
  }
  logger.info(`[bots] 已删除 ${id}`);
}

/** 管理器启动时，把上次处于运行状态的机器人拉起来（用户手动停过的不拉） */
export async function autoStartBots() {
  if (!IS_MANAGER) return;
  const reg = readRegistry();
  for (const b of reg.bots) {
    if (b.isPrimary) continue;
    if (b.desiredRunning === false) {
      logger.info(`[bots] ${b.id} 上次为已停止状态，跳过自动启动`);
      continue;
    }
    try {
      await startBot(b.id);
    } catch (e: any) {
      logger.warn(`[bots] 自动启动 ${b.id} 失败: ${e?.message ?? e}`);
    }
  }
}
