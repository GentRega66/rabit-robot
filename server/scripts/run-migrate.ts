#!/usr/bin/env tsx
/**
 * surfcore → Rabbit Robot Mem0 迁移脚本
 * 
 * 把 ~/.dsh/surfcore/characters/<char>/memory/memory-card-full.jsonl
 * 批量导入 Rabbit Robot 的 Mem0 SQLite 向量库。
 * 
 * 配置：
 *   读取 config.local.yaml 的 activeLLM（抽取事实）和 activeEmbedder（生成向量）
 * 
 * 用法:
 *   cd server && npx tsx scripts/run-migrate.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { Memory } from 'mem0ai/oss';
import { loadConfig, getActiveProvider, getActiveEmbedderProvider } from '../src/config.js';

const SURFCORE_MEMORY_PATH =
  '/Users/wangwenxuan/.dsh/surfcore/characters/char-mvrnb096/memory/memory-card-full.jsonl';

async function main() {
  // 从 config.local.yaml 读 LLM / embedder（不硬编码密钥）
  const config = loadConfig();
  const llmProvider = getActiveProvider(config);
  const embInfo = getActiveEmbedderProvider(config);
  if (!llmProvider || !embInfo) {
    console.error('❌ config.local.yaml 里没有可用的 activeLLM / activeEmbedder');
    process.exit(1);
  }
  const LLM_KEY = llmProvider.apiKey;
  const LLM_URL = llmProvider.baseUrl;
  const LLM_MODEL = config.activeLLM.modelId;
  const EMBED_KEY = embInfo.provider.apiKey;
  const EMBED_URL = embInfo.provider.baseUrl;
  const EMBED_MODEL = embInfo.modelId;
  const EMBED_DIM = embInfo.dimension;

  const dataDir = path.resolve(process.cwd(), '..', 'data', 'mem0');
  fs.rmSync(path.join(dataDir, 'vectors.db'), { force: true });
  fs.rmSync(path.join(dataDir, 'history.db'), { force: true });
  fs.mkdirSync(dataDir, { recursive: true });

  console.log('🔧 mem0 迁移配置:');
  console.log('   LLM:', LLM_MODEL, '@', LLM_URL);
  console.log('   Embedder:', EMBED_MODEL, `(${EMBED_DIM} dim) @`, EMBED_URL);
  console.log('   dataDir:', dataDir, '（已清空旧库）');

  const memory = new Memory({
    llm: { provider: 'openai', config: { apiKey: LLM_KEY, baseURL: LLM_URL, model: LLM_MODEL } },
    embedder: {
      provider: 'openai',
      config: { apiKey: EMBED_KEY, baseURL: EMBED_URL, model: EMBED_MODEL, dimensions: EMBED_DIM },
    },
    vectorStore: {
      provider: 'memory',
      config: {
        collectionName: 'new-bot-memories',
        dbPath: path.join(dataDir, 'vectors.db'),
        dimension: EMBED_DIM,
      },
    },
    historyStore: { provider: 'sqlite', config: { historyDbPath: path.join(dataDir, 'history.db') } },
  });

  // 读 JSONL
  if (!fs.existsSync(SURFCORE_MEMORY_PATH)) {
    console.error('❌ 找不到:', SURFCORE_MEMORY_PATH);
    process.exit(1);
  }
  const records = fs
    .readFileSync(SURFCORE_MEMORY_PATH, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));

  records.sort((a: any, b: any) =>
    (b.pinned ? 50 : 0) + (b.importance || 0) - ((a.pinned ? 50 : 0) + (a.importance || 0))
  );

  console.log(`\n📚 surfcore 记忆总数: ${records.length}`);
  console.log(`   pinned=${records.filter((r: any) => r.pinned).length}`);
  console.log(`   qq=${records.filter((r: any) => r.platform === 'qq').length}`);
  console.log(`   bili=${records.filter((r: any) => r.platform === 'bili').length}`);

  let ok = 0, fail = 0, skipped = 0;
  const t0 = Date.now();

  for (let i = 0; i < records.length; i++) {
    const r = records[i];

    const messages: { role: 'user' | 'assistant'; content: string }[] = [];
    if (r.text?.trim()) messages.push({ role: 'user', content: r.text.trim() });
    const isBot = r.speaker?.includes('爱弥斯') || r.speaker?.includes('小爱');
    if (r.botReply?.trim() && !isBot) {
      messages.push({ role: 'assistant', content: r.botReply.trim() });
    }
    if (messages.length === 0) {
      skipped++;
      continue;
    }

    const meta: Record<string, string> = {};
    if (r.groupId) meta.agentId = 'group:' + r.groupId;
    if (r.speaker) meta.userId = 'speaker:' + r.speaker;
    if (!meta.agentId && !meta.userId) {
      meta.agentId = 'source:' + (r.source || r.platform || 'unknown');
    }

    try {
      await memory.add(messages, meta as any);
      ok++;
    } catch (e: any) {
      fail++;
      if (fail <= 5) console.error(`  ⚠️ [${r.id}] 失败:`, e?.message ?? e);
    }

    if ((i + 1) % 50 === 0 || i + 1 === records.length) {
      const elapsed = ((Date.now() - t0) / 1000).toFixed(0);
      const pct = Math.round(((i + 1) / records.length) * 100);
      console.log(`  ⏳ ${i + 1}/${records.length} (${pct}%)  ✅${ok} ❌${fail} ⏭${skipped}  ⏱${elapsed}s`);
    }
  }

  const total = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\n🎉 完成！ ✅${ok} 写入  ❌${fail} 失败  ⏭${skipped} 跳过  总耗时 ${total}s`);
  console.log(`📍 vectors.db: ${path.join(dataDir, 'vectors.db')}`);
  console.log(`📍 history.db: ${path.join(dataDir, 'history.db')}`);

  if (ok > 0) {
    console.log('\n💡 验证一下 —— 搜索 "海豹":');
    try {
      const test = await memory.search('海豹', { agentId: 'group:test' } as any);
      const results = test?.results ?? [];
      console.log(`   命中 ${results.length} 条`);
      for (const m of results.slice(0, 3)) {
        console.log(`   - [${(m.score || 0).toFixed(2)}] ${m.memory}`);
      }
    } catch (e) {
      // search 用 filters，不影响迁移
    }
  }
}

main().catch((e) => {
  console.error('💥 致命错误:', e);
  process.exit(1);
});
