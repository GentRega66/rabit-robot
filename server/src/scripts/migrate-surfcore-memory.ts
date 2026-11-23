#!/usr/bin/env tsx
/**
 * 把 surfcore 的 memory-card.json records 批量导入 Rabbit Robot 的 Mem0 SQLite
 *
 * 用法:
 *   npx tsx server/src/scripts/migrate-surfcore-memory.ts \
 *     --memory-json ~/.dsh/surfcore/characters/char-mvrnb096/memory/memory-card.json \
 *     --bot-name 小咪 \
 *     --dry-run                  # 只预览不写入
 *
 * 需要 Rabbit Robot 的 mem0 已经初始化过（ vectors.db 文件存在即可）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { Memory } from 'mem0ai/oss';

interface SurfcoreRecord {
  id: string;
  text: string;
  botReply?: string;
  speaker?: string;
  groupId?: string;
  tags?: string[];
  importance?: number;
  kind?: string;
  pinned?: boolean;
  createdAt?: string;
  source?: string;
  platform?: string;
}

interface MemoryCardJson {
  records: SurfcoreRecord[];
  stats?: { ingested?: number; forgotten?: number };
}

/** 找 config 文件（支持多个候选位置） */
function findConfig(): string {
  const candidates = [
    path.resolve(process.cwd(), 'config.local.yaml'),
    path.resolve(process.cwd(), 'config.yaml'),
    path.resolve(process.cwd(), '..', 'config.local.yaml'),
    path.resolve(process.cwd(), '..', 'config.yaml'),
    path.resolve(process.cwd(), 'config.example.yaml'),
    path.resolve(process.cwd(), '..', 'config.example.yaml'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return candidates[0];
}

/** 从 config.local.yaml 读 LLM 配置（偷懒用字符串匹配，省得引 yaml） */
function readLLMFromConfig(configPath: string) {
  if (!fs.existsSync(configPath)) {
    console.error(`❌ config 文件不存在: ${configPath}`);
    process.exit(1);
  }
  const yaml = fs.readFileSync(configPath, 'utf8');
  const apiKey = yaml.match(/apiKey:\s*['"]?([^'"\n]+)['"]?/)?.[1]?.trim();
  const baseUrl = yaml.match(/baseUrl:\s*['"]?([^'"\n]+)['"]?/)?.[1]?.trim();
  const model = yaml.match(/model:\s*['"]?([^'"\n]+)['"]?/)?.[1]?.trim();
  if (!apiKey || !baseUrl || !model) {
    console.error('❌ 读不到 config 里的 llm 配置（需要 apiKey / baseUrl / model）');
    console.error('   config 内容（脱敏）:', yaml.slice(0, 300));
    process.exit(1);
  }
  return { apiKey, baseUrl, model };
}

/** 推断 Rabbit Robot 项目根目录 */
function findProjectRoot(start: string = process.cwd()): string {
  let dir = path.resolve(start);
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, 'package.json')) && fs.existsSync(path.join(dir, 'server'))) {
      return dir;
    }
    dir = path.dirname(dir);
  }
  return path.resolve(start, '..', '..');
}

export async function migrateMemory(
  memoryJsonPath: string,
  opts: { dryRun?: boolean; botName?: string; limit?: number; skipBotsOwnReply?: boolean } = {},
) {
  const projectRoot = findProjectRoot();
  const dataDir = path.join(projectRoot, 'data', 'mem0');
  fs.mkdirSync(dataDir, { recursive: true });

  // 读 LLM 配置（自动找）
  const llm = readLLMFromConfig(findConfig());
  console.log(`📍 项目根: ${projectRoot}`);
  console.log(`📍 LLM: ${llm.model} @ ${llm.baseUrl} (key: ${llm.apiKey.slice(0, 6)}●●●●)`);
  console.log(`📍 dataDir: ${dataDir}`);

  // 读 memory-card.json
  if (!fs.existsSync(memoryJsonPath)) {
    console.error(`❌ memory-card.json 不存在: ${memoryJsonPath}`);
    process.exit(1);
  }
  const card: MemoryCardJson = JSON.parse(fs.readFileSync(memoryJsonPath, 'utf8'));
  const records = card.records ?? [];
  console.log(`📚 surfcore 记忆总数: ${records.length} 条`);
  if (card.stats) console.log(`   (ingested ${card.stats.ingested}, forgotten ${card.stats.forgotten})`);

  // dry-run 预览前 5 条
  if (opts.dryRun) {
    console.log('\n🔍 DRY RUN —— 预览前 5 条映射结果：\n');
    for (const r of records.slice(0, 5)) {
      const { messages, agentId, userId } = mapRecord(r, opts.botName);
      console.log(`  [${r.id}] text: ${r.text.slice(0, 60)}${r.text.length > 60 ? '…' : ''}`);
      console.log(`      speaker=${r.speaker || '?'}  groupId=${r.groupId || '?'}  importance=${r.importance}`);
      console.log(`      → messages: ${messages.length} 条  agentId=${agentId}  userId=${userId || '(无)'}`);
      console.log();
    }
    console.log('（去掉 --dry-run 正式写入）');
    return;
  }

  // 初始化 mem0 Memory
  console.log('\n🔧 初始化 Mem0 Memory…');
  const memory = new (Memory as any)({
    llm: { provider: 'openai', config: { apiKey: llm.apiKey, baseURL: llm.baseUrl, model: llm.model } },
    // deepseek-embedding-v1 = 1024 维，mem0 必须显式指定（auto-detect 会失败）
    embedder: { provider: 'openai', config: { apiKey: llm.apiKey, baseURL: llm.baseUrl, model: 'deepseek-embedding-v1', dimensions: 1024 } },
    vectorStore: { provider: 'memory', config: { collectionName: 'new-bot-memories', dbPath: path.join(dataDir, 'vectors.db'), dimension: 1024 } },
    historyStore: { provider: 'sqlite', config: { historyDbPath: path.join(dataDir, 'history.db') } },
  });

  // 逐条存
  const limit = opts.limit ?? records.length;
  let ok = 0, fail = 0, skipped = 0;
  const t0 = Date.now();

  for (let i = 0; i < Math.min(records.length, limit); i++) {
    const r = records[i];
    const { messages, agentId, userId } = mapRecord(r, opts.botName);

    if (messages.length === 0) { skipped++; continue; }

    try {
      await memory.add(messages, {
        agentId,
        userId,
      } as any);
      ok++;
    } catch (e: any) {
      fail++;
      if (fail <= 5) console.error(`  ⚠️ [${r.id}] 存储失败:`, e?.message ?? e);
    }

    // 进度（每 20 条打一次）
    if ((i + 1) % 20 === 0 || i + 1 === Math.min(records.length, limit)) {
      const pct = Math.round(((i + 1) / Math.min(records.length, limit)) * 100);
      const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
      console.log(`  ⏳ ${i + 1}/${Math.min(records.length, limit)} (${pct}%)  ✅${ok} ❌${fail} ⏭${skipped}  ⏱${elapsed}s`);
    }
  }

  const total = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\n🎉 完成！ ✅${ok} 写入  ❌${fail} 失败  ⏭${skipped} 跳过  总耗时 ${total}s`);
  console.log(`📍 数据落盘: ${dataDir}/vectors.db  +  ${dataDir}/history.db`);
  console.log('💡 重启 Rabbit Robot 后这些记忆就能被召回了');
}

/** 把 surfcore record 映射成 mem0 add() 需要的参数 */
function mapRecord(r: SurfcoreRecord, botName?: string) {
  const messages: { role: 'user' | 'assistant'; content: string }[] = [];

  // user 消息 = record.text（说话人说的话）
  if (r.text && r.text.trim()) {
    messages.push({ role: 'user', content: r.text.trim() });
  }

  // botReply：如果是 bot 自己说的，跳过；否则作为 assistant
  // surfcore 的 botReply 是角色回复的内容（"小咪"说的话）
  // 如果 text 本身就是 bot 在说话（比如 speaker 是角色自己的名字），就跳过
  const isBotSpeaking = botName && r.speaker && r.speaker.includes(botName);
  if (r.botReply && r.botReply.trim() && !isBotSpeaking) {
    messages.push({ role: 'assistant', content: r.botReply.trim() });
  }

  // agentId = groupId（群记忆归群管）
  const agentId = r.groupId || undefined;

  // userId：surfcore 里 speaker 是外号（"主人"/"群友1"），没有真实 QQ 号
  // 我们没法精确对应 Rabbit Robot 的 userId。但现在群聊召回是按 agentId（群）搜的，
  // 所以 userId 对群聊召回不影响。私聊的话暂时留空。
  let userId: string | undefined;
  if (r.platform === 'qq') {
    // speaker 是外号，我们用 "speaker:<外号>" 存，方便将来手动映射
    userId = r.speaker ? `speaker:${r.speaker}` : undefined;
  }

  return { messages, agentId, userId };
}

// CLI 入口
const scriptName = import.meta.url.split('/').pop()!;
if (process.argv[1] && process.argv[1].includes(scriptName)) {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      'memory-json': { type: 'string', required: true },
      'bot-name': { type: 'string' },
      'dry-run': { type: 'boolean' },
      limit: { type: 'string' },
    },
  });
  migrateMemory(values['memory-json']!, {
    dryRun: values['dry-run'],
    botName: values['bot-name'],
    limit: values.limit ? +values.limit : undefined,
  });
}
