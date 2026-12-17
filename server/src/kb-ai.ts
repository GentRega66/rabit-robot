/**
 * 知识库 AI 工具 — 自然语言写草稿 / 文件导入
 */

import { logger } from './logger.js';
import type { KbDocInput } from './knowledge.js';

/** 让 LLM 从自然语言描述生成结构化知识库文档的 system prompt */
const KB_GENERATE_SYSTEM = `你是一个为 QQ 群聊机器人整理知识库的助手。你的任务是把用户的自然语言描述，整理成机器人能看懂、能检索的知识库条目。

严格输出 JSON（不要 markdown 代码块、不要解释文字），格式：
{
  "title": "一句话标题，不超过 30 字",
  "content": "完整正文，结构化、分段清晰，不要口语化，要让模型检索时能从中抽取出知识点",
  "tags": ["标签1", "标签2"],
  "source": "原始描述"
}

要求：
- content 至少 200 字，分段落；把隐含的背景/上下文补全，让这段内容在没有群聊上下文时也能被理解。
- tags 是字符串数组（3-8 个），覆盖内容领域、角色名、关键概念、别名/黑话。
- 禁止 JSON 之外的任何文字；禁止 \`\`\`json\`\`\` 包裹。
- 一次只返回一个条目。`;

/** 让 LLM 从原始文件正文整理知识库条目 */
const KB_PARSE_SYSTEM = `你是一个为 QQ 群聊机器人整理知识库的助手。你会收到从用户上传的文件中提取的原始文本，把它整理成一个或多个结构化知识库条目。

严格输出 JSON（不要 markdown 代码块、不要解释文字），格式是一个数组：
[
  {
    "title": "一句话标题，不超过 30 字",
    "content": "完整正文，保留原意但整理成清晰分段的百科式正文，至少 150 字",
    "tags": ["标签1", "标签2", "..."],
    "source": "原文件名或来源说明"
  }
]

要求：
- 如果原始文本可以按主题/章节/条目清晰分段，就拆成多个条目；整段是单一主题时只返回一个。
- 每个 content 要自洽，不要依赖其他条目。
- tags 3-8 个，覆盖领域、角色名、关键概念、别名/黑话。
- 禁止 JSON 之外的任何文字；禁止 \`\`\`json\`\`\` 包裹。`;

/** 清洗 LLM 输出并解析成 JSON */
function parseJson(raw: string): any {
  let s = raw.trim();
  // 干掉 ```json ... ``` 包裹
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  // 抓第一个 { 或 [ 到最后一个 } / ] 之间
  const openBrace = s.indexOf('{');
  const openBracket = s.indexOf('[');
  if (openBrace === -1 && openBracket === -1) throw new Error('LLM 输出不包含 JSON');
  const start = openBracket === -1 ? openBrace : openBrace === -1 ? openBracket : Math.min(openBrace, openBracket);
  const endBrace = s.lastIndexOf('}');
  const endBracket = s.lastIndexOf(']');
  const end = endBracket > endBrace ? endBracket : endBrace;
  if (start === -1 || end === -1 || end <= start) throw new Error('LLM 输出不包含完整 JSON');
  return JSON.parse(s.slice(start, end + 1));
}

function toDoc(obj: any, fallbackSource = ''): KbDocInput | null {
  if (!obj || typeof obj !== 'object') return null;
  const title = String(obj.title ?? '').trim();
  const content = String(obj.content ?? '').trim();
  if (!title || !content) return null;
  const rawTags = obj.tags;
  const tags = Array.isArray(rawTags)
    ? rawTags.map((t: any) => String(t).trim()).filter(Boolean)
    : [];
  const source = String(obj.source ?? fallbackSource).trim();
  return { title, content, tags, source };
}

/** 从 AI 描述生成一个 KbDocInput */
export async function generateFromDescription(
  complete: (prompt: string, opts?: { system?: string; temperature?: number; maxTokens?: number }) => Promise<string>,
  description: string,
): Promise<KbDocInput> {
  const raw = await complete(description, {
    system: KB_GENERATE_SYSTEM,
    temperature: 0.7,
    maxTokens: 1500,
  });
  const parsed = parseJson(raw);
  const doc = toDoc(parsed, description.slice(0, 50));
  if (!doc) throw new Error('模型输出缺少 title 或 content');
  return doc;
}

/** 从原始文本（来自文件）整理成一个或多个 KbDocInput */
export async function parseRawTextIntoDocs(
  complete: (prompt: string, opts?: { system?: string; temperature?: number; maxTokens?: number }) => Promise<string>,
  text: string,
  source: string,
): Promise<KbDocInput[]> {
  // 太长就分段，每段独立调用，避免超 max_tokens
  const MAX_PER_CHUNK = 8000;
  const chunks: string[] = [];
  for (let i = 0; i < text.length; i += MAX_PER_CHUNK) chunks.push(text.slice(i, i + MAX_PER_CHUNK));

  const all: KbDocInput[] = [];
  for (const [idx, chunk] of chunks.entries()) {
    const raw = await complete(
      chunks.length > 1
        ? `以下是来自「${source}」的第 ${idx + 1}/${chunks.length} 段原始文本，请整理成知识库条目：\n\n${chunk}`
        : `以下是来自「${source}」的原始文本，请整理成知识库条目：\n\n${chunk}`,
      { system: KB_PARSE_SYSTEM, temperature: 0.5, maxTokens: 3000 },
    );
    let arr: any[];
    const parsed = parseJson(raw);
    arr = Array.isArray(parsed) ? parsed : [parsed];
    for (const obj of arr) {
      const doc = toDoc(obj, source);
      if (doc) all.push(doc);
    }
  }
  return all;
}

// ---------------- 文件解析 ----------------
// 按需加载（重库，只有用到才 require）

export async function extractTextFromFile(
  filename: string,
  buffer: Buffer,
): Promise<string> {
  const lower = filename.toLowerCase();

  if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
    const XLSX = (await import('xlsx')).default;
    const wb = XLSX.read(buffer, { type: 'buffer' });
    const sheets = wb.SheetNames.map((name) => {
      const rows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[name], { header: 1, defval: '' });
      return `### Sheet: ${name}\n` + rows.map((r) => r.map((c) => String(c)).join('\t')).join('\n');
    });
    return sheets.join('\n\n');
  }

  if (lower.endsWith('.docx')) {
    const mammoth = (await import('mammoth'));
    const r = await mammoth.extractRawText({ buffer });
    return r.value;
  }

  if (lower.endsWith('.doc')) {
    // 老 .doc 二进制：mammoth 不支持，只能把 buffer 里可读文本扒出来
    return buffer.toString('utf8').replace(/[^\u4e00-\u9fff\w\s,.!?;:"'`，。！？；：""''\n\r\t]/g, ' ').replace(/\s{2,}/g, ' ');
  }

  if (lower.endsWith('.md') || lower.endsWith('.markdown')) {
    const grayMatter = await import('gray-matter');
    const { content, data } = grayMatter.default(buffer.toString('utf8'));
    const meta = Object.keys(data).length ? `> 元数据：${JSON.stringify(data)}\n\n` : '';
    return meta + content.trim();
  }

  if (lower.endsWith('.txt') || lower.endsWith('.log') || lower.endsWith('.csv')) {
    return buffer.toString('utf8');
  }

  // 其他：当纯文本读（UTF-8 失败就 UTF-16LE 兜底）
  try {
    return buffer.toString('utf8');
  } catch {
    logger.warn('[kb-ai] 未知文件类型，尝试 UTF-16LE', filename);
    return buffer.toString('utf16le');
  }
}
