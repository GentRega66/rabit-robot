/**
 * 表情包固定标签词表。
 *
 * 设计：不用自由文本描述做相似度匹配，而是维护一套固定标签（两分类：日常使用 / 情绪表达）。
 * - 识图（vision）入库时让模型从词表里选标签
 * - 批量打标（sticker-tagger）同样从词表里选标签
 * - 对话时按「用户消息 + 回复」匹配标签，再从对应标签池里挑图
 */

export type StickerCategory = 'daily' | 'emotion';

export interface StickerTagDef {
  tag: string;
  desc: string;
  keywords: string[];
}

export interface StickerTagGroup {
  key: StickerCategory;
  label: string;
  tags: StickerTagDef[];
}

export const STICKER_TAG_GROUPS: StickerTagGroup[] = [
  {
    key: 'daily',
    label: '日常使用',
    tags: [
      { tag: '日常', desc: '没什么具体意义，随手发的单纯表情（兜底）', keywords: [] },
      { tag: '打招呼', desc: '早安、你好、嗨', keywords: ['早安', '早上好', '上午好', '中午好', '下午好', '晚上好', '你好', '嗨', '哈喽', 'hello', 'hi'] },
      { tag: '收到', desc: '好的、收到、明白', keywords: ['好的', '收到', '明白了', '知道了', 'ok', '行吧', '可以'] },
      { tag: '疑问', desc: '问号、疑惑、不懂', keywords: ['？', '?', '为什么', '为啥', '怎么', '啥意思', '什么鬼'] },
      { tag: '围观', desc: '吃瓜、看戏、凑热闹', keywords: ['吃瓜', '围观', '看戏', '凑热闹', '搬凳子'] },
      { tag: '敷衍', desc: '嗯嗯、哦、随便', keywords: ['嗯嗯', '哦哦', '随便', '无所谓', '行行行', '好吧'] },
      { tag: '感谢', desc: '谢谢、多谢', keywords: ['谢谢', '感谢', '多谢', '谢啦', 'thx', 'thanks'] },
      { tag: '加油', desc: '鼓励、打气', keywords: ['加油', '冲鸭', '冲啊', '干巴爹', '你可以的', 'fighting'] },
      { tag: '安慰', desc: '摸摸头、别难过、抱抱', keywords: ['摸摸', '别难过', '没事的', '安慰', '不哭', '拍拍'] },
      { tag: '晚安', desc: '晚安、睡了、拜拜', keywords: ['晚安', '睡了', '睡觉了', '拜拜', '再见', '88'] },
    ],
  },
  {
    key: 'emotion',
    label: '情绪表达',
    tags: [
      { tag: '开心', desc: '哈哈、高兴、好耶', keywords: ['哈哈', '嘿嘿', '嘻嘻', '笑死', '开心', '高兴', '好耶', '太棒', '好棒', 'awsl', '好可爱', '可爱'] },
      { tag: '难过', desc: '伤心、想哭、呜呜', keywords: ['难过', '伤心', '呜呜', '想哭', '哭了', '心疼'] },
      { tag: '悲伤', desc: '生无可恋、心碎', keywords: ['悲伤', '心碎', '生无可恋', '绝望', '悲痛'] },
      { tag: '生气', desc: '气死、恼火、愤怒', keywords: ['生气', '气死', '恼火', '愤怒', '烦死', '火大', '滚'] },
      { tag: '惊讶', desc: '卧槽、震惊、居然', keywords: ['卧槽', '我靠', '震惊', '居然', '竟然', '不会吧', '真的假的', '惊了'] },
      { tag: '害羞', desc: '脸红、不好意思', keywords: ['害羞', '脸红', '不好意思', '羞'] },
      { tag: '无语', desc: '离谱、服了、沉默', keywords: ['无语', '离谱', '服了', '绝了', '沉默'] },
      { tag: '得意', desc: '哼哼、拿捏、小意思', keywords: ['得意', '哼哼', '拿捏', '小意思', '就这', '轻松'] },
      { tag: '委屈', desc: '被欺负、可怜巴巴', keywords: ['委屈', '欺负', '可怜'] },
      { tag: '犯贱', desc: '欠揍、搞怪、挑衅、嘲讽', keywords: ['欠揍', '欠打', '贱', '略略略', '来打我', '嘲讽', '挑衅', '搞事'] },
      { tag: '疲惫', desc: '累、困、躺平', keywords: ['累', '困', '躺平', '摆烂', '累死', '好累', '困死'] },
      { tag: '思考', desc: '让我想想、沉思', keywords: ['思考', '想想', '沉思', 'emmm'] },
      { tag: '害怕', desc: '恐怖、吓人、瑟瑟发抖', keywords: ['害怕', '恐怖', '吓人', '瑟瑟发抖', '好怕'] },
      { tag: '嫌弃', desc: '嫌弃、鄙视、恶心', keywords: ['嫌弃', '鄙视', '呕', '恶心', '呸'] },
      { tag: '期待', desc: '期待、等不及', keywords: ['期待', '等不及', '搓手', '好想'] },
      { tag: '撒娇', desc: '贴贴、抱抱、蹭蹭', keywords: ['撒娇', '贴贴', '抱抱', '蹭蹭', '黏人', '亲亲'] },
    ],
  },
];

/** 全部 tag 扁平数组（按词表顺序） */
export const ALL_STICKER_TAGS: string[] = STICKER_TAG_GROUPS.flatMap((g) => g.tags.map((t) => t.tag));

export const STICKER_CATEGORY_LABEL: Record<StickerCategory, string> = {
  daily: '日常使用',
  emotion: '情绪表达',
};

const TAG_INDEX = new Map<string, { def: StickerTagDef; category: StickerCategory; order: number }>();
{
  let order = 0;
  for (const g of STICKER_TAG_GROUPS) {
    for (const def of g.tags) {
      TAG_INDEX.set(def.tag, { def, category: g.key, order: order++ });
    }
  }
}

export function categoryOfTag(tag: string): StickerCategory | null {
  return TAG_INDEX.get(tag)?.category ?? null;
}

const ASCII_RE = /^[\x20-\x7e]+$/;

/** 从对话文本中匹配标签：统计每个 tag 的 keywords 命中次数（ASCII 关键词大小写不敏感），
 *  只保留命中≥1 的，按命中次数降序（同分按词表顺序），返回 tag 数组 */
export function matchStickerTags(text: string): string[] {
  if (!text) return [];
  const lower = text.toLowerCase();
  const hits: Array<{ tag: string; count: number; order: number }> = [];
  for (const g of STICKER_TAG_GROUPS) {
    for (const def of g.tags) {
      if (!def.keywords.length) continue;
      let count = 0;
      for (const kw of def.keywords) {
        if (!kw) continue;
        // 每个关键词最多计 1 次；ASCII 关键词大小写不敏感
        if (ASCII_RE.test(kw)) {
          if (lower.includes(kw.toLowerCase())) count++;
        } else if (text.includes(kw)) {
          count++;
        }
      }
      if (count >= 1) {
        hits.push({ tag: def.tag, count, order: TAG_INDEX.get(def.tag)!.order });
      }
    }
  }
  hits.sort((a, b) => b.count - a.count || a.order - b.order);
  return hits.map((h) => h.tag);
}

/** 过滤/规范化 LLM 返回的标签：只保留词表内的，去重，最多 3 个 */
export function normalizeStickerTags(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const raw of input) {
    if (typeof raw !== 'string') continue;
    const tag = raw.trim();
    if (!tag || !TAG_INDEX.has(tag)) continue;
    if (out.includes(tag)) continue;
    out.push(tag);
    if (out.length >= 3) break;
  }
  return out;
}

/** 给 LLM 提示词用的词表文本 */
export function stickerTagPromptList(): string {
  return STICKER_TAG_GROUPS.map(
    (g) => `【${g.label}】${g.tags.map((t) => `${t.tag}：${t.desc}`).join('；')}`,
  ).join('\n');
}
