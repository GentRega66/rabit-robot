#!/usr/bin/env tsx
/**
 * 把 surfcore 的 Markdown 角色卡转成 Rabbit Robot 的 Persona JSON
 *
 * 用法:
 *   npx tsx server/src/scripts/migrate-surfcore-personas.ts \
 *     --roles-dir ~/Code/surfcore/roles \
 *     --out server/src/persona-presets/
 *
 * 或者直接 import 用 migratePersonas() 函数
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { Persona } from '../types.js';

/** surfcore 角色卡 md → Rabbit Robot Persona */
export function personaFromSurfcoreMD(md: string, fileName: string): Persona {
  const lines = md.split('\n');
  const firstLine = lines.find((l) => l.startsWith('# ')) ?? '';

  // 从 "# 角色卡：小咪" 或 "# 傲娇助手" 里提名字
  let name = fileName.replace(/\.md$/, '').trim();
  const nameMatch = firstLine.match(/[:：]\s*(.+)/) || firstLine.match(/#\s+(.+)/);
  if (nameMatch) name = nameMatch[1].trim();

  // 简单提取：找 "你是" 开头的行猜年龄/性别
  let age = '16';
  let gender: Persona['gender'] = '女';
  const youAreLine = lines.find((l) => l.includes('你是'));
  if (youAreLine) {
    const ageMatch = youAreLine.match(/(\d{1,3})\s*(岁|年纪)/);
    if (ageMatch) age = ageMatch[1];
  }
  if (lines.some((l) => l.includes('小女孩') || l.includes('妹妹') || l.includes('姐姐') || l.includes('少女'))) gender = '女';
  if (lines.some((l) => l.includes('小男孩') || l.includes('弟弟') || l.includes('哥哥') || l.includes('少年'))) gender = '男';

  // 说话风格关键词 → tone
  const toneKeywords = [
    { kw: ['傲娇', '嘴硬', '哼', '才、才不是'], tone: '傲娇、嘴硬心软，被夸会不好意思' },
    { kw: ['元气', '软糯', '黏人', '小女孩'], tone: '元气软糯黏人，典型小女孩口吻，会拖音会嘟囔' },
    { kw: ['温柔', '体贴', '照顾'], tone: '温柔体贴，像照顾弟弟妹妹一样照顾群友' },
    { kw: ['学霸', '知识'], tone: '理性、爱说教，把所有人当需要教育的对象' },
    { kw: ['吐槽', '正常人'], tone: '爱吐槽，表面嫌所有人烦但实际会默默关心' },
  ];
  let tone = '按角色卡说话';
  for (const { kw, tone: t } of toneKeywords) {
    if (kw.some((k) => md.includes(k))) { tone = t; break; }
  }

  return {
    name,
    age,
    gender,
    species: 'AI 机器人',
    oneLineIntro: name,
    traits: { openness: 0.7, agreeableness: 0.7, extroversion: 0.6, conscientiousness: 0.6, neuroticism: 0.5 },
    speech: {
      tone,
      prefixes: [],
      suffixes: [],
      emoticons: [],
      forbiddenWords: [],
      languageMix: 'cn-mixed',
    },
    rules: {
      maxReplyLength: 200,
      alwaysUseEmoji: false,
      addressByUsername: true,
      canTellDirtyJokes: false,
      sensitiveTopicStrategy: '中立',
      fallbacks: ['嗯嗯…让我想想哦～', '这个问题好难呀 (´･ω･`)?'],
    },
    relationship: {
      groupRole: '按角色卡设定',
      attitudeToUsers: '按角色卡设定',
      greetings: ['嗯？找我吗？', '叫我干嘛～', '好哒好哒！'],
      farewells: ['拜拜啦～', '下次再聊哦 ♡'],
    },
    // 关键：把整个 md 原文塞 backstory —— LLM 能读懂所有指令
    backstory: md,
    examples: [],
  };
}

/** 批量迁移 */
export function migratePersonas(rolesDir: string, outDir: string): Persona[] {
  if (!fs.existsSync(rolesDir)) {
    console.error(`❌ roles 目录不存在: ${rolesDir}`);
    return [];
  }
  fs.mkdirSync(outDir, { recursive: true });

  const files = fs.readdirSync(rolesDir).filter((f) => f.endsWith('.md') && !f.startsWith('README'));
  const personas: Persona[] = [];

  for (const file of files) {
    const md = fs.readFileSync(path.join(rolesDir, file), 'utf8');
    const persona = personaFromSurfcoreMD(md, file);
    personas.push(persona);

    const outPath = path.join(outDir, `${persona.name}.json`);
    fs.writeFileSync(outPath, JSON.stringify(persona, null, 2), 'utf8');
    console.log(`✅ ${file} → ${persona.name}.json  (backstory ${md.length} 字)`);
  }

  return personas;
}

// CLI 入口
if (process.argv[1] && process.argv[1].includes(import.meta.url.split('/').pop()!)) {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      'roles-dir': { type: 'string', default: path.resolve(process.cwd(), '../../Code/surfcore/roles') },
      out: { type: 'string', default: path.resolve(process.cwd(), 'persona-presets') },
    },
  });
  migratePersonas(values['roles-dir']!, values.out!);
}
