#!/usr/bin/env tsx
/** 验证迁移结果：搜几条关键词看能否召回 surfcore 记忆 */
import path from 'node:path';
import fs from 'node:fs';
import { Memory } from 'mem0ai/oss';
import { loadConfig, getActiveProvider, getActiveEmbedderProvider } from '../src/config.js';

async function main() {
  const config = loadConfig();
  const llm = getActiveProvider(config)!;
  const emb = getActiveEmbedderProvider(config)!;
  const dataDir = path.resolve(process.cwd(), '..', 'data', 'mem0');
  process.env.MEM0_DIR = dataDir; // 避免写 ~/.mem0

  const memory = new Memory({
    llm: { provider: 'openai', config: { apiKey: llm.apiKey, baseURL: llm.baseUrl, model: config.activeLLM.modelId } },
    embedder: {
      provider: 'openai',
      config: { apiKey: emb.provider.apiKey, baseURL: emb.provider.baseUrl, model: emb.modelId, dimensions: emb.dimension },
    },
    vectorStore: {
      provider: 'memory',
      config: { collectionName: 'new-bot-memories', dbPath: path.join(dataDir, 'vectors.db'), dimension: emb.dimension },
    },
    historyStore: { provider: 'sqlite', config: { historyDbPath: path.join(dataDir, 'history.db') } },
  });

  for (const q of ['海豹', '老爸', '打卡提醒', '鱼八股']) {
    const r: any = await memory.search(q, { topK: 3, filters: { agent_id: 'group:1067609825' } } as any);
    const list = r?.results ?? [];
    console.log(`\n🔍 "${q}" → ${list.length} 条`);
    for (const m of list) console.log(`   [${(m.score ?? 0).toFixed(3)}] ${m.memory}`);
  }
  console.log('\n📦 vectors.db:', fs.statSync(path.join(dataDir, 'vectors.db')).size, 'bytes');
}

main().catch((e) => { console.error('💥', e); process.exit(1); });
