/**
 * 群事件去重 —— 跨进程（跨 engine）的短窗口去重
 *
 * 同一个 QQ 群里跑着多个机器人（主进程 + 子进程），它们各自独立监听同一群消息，
 * 复读（+1）、help 菜单、what-to-eat 等动作会被重复触发两次。
 *
 * 本模块用**原子锁文件**做跨进程互斥：
 *   每个 dedup key 对应一个 .lock 文件。
 *   fs.openSync(path, 'wx') 是 OS 级别原子操作（O_CREAT | O_EXCL），
 *   两个进程同时创建同一个文件，只有一个能成功——这个就是锁的持有者。
 *
 * ⚠️ 为什么不用单个 JSON 文件？
 *   单文件 read-check-write 是 TOCTOU 竞态，两个进程几毫秒内同时读空、同时写、
 *   都以为自己抢到了——这就是之前 dedup 一直不生效的真正原因！
 *
 * 路径固定在项目根 data 目录，两个进程共享：
 *   Docker: /app/data/group-dedup/xxx.lock
 *   本地:   ./data/group-dedup/xxx.lock
 */
import fs from 'node:fs';
import path from 'node:path';
import { logger } from './logger.js';

// 固定共享目录 —— 两个进程都用这个！
const DEDUP_DIR = process.env.RABBIT_SHARED_DEDUP_DIR
  ?? path.resolve(process.cwd(), 'data');

const WINDOW = 5_000; // 默认 5 秒，同一个动作一个群内只触发一次

// 启动时打一条，方便确认路径正确
logger.info(`[dedup] 原子锁目录: ${DEDUP_DIR} (cwd=${process.cwd()})`);

/** 清理旧锁文件（超过 4 倍窗口的），防止文件无限膨胀 */
function cleanup(): void {
  try {
    const cutoff = Date.now() - WINDOW * 4;
    for (const f of fs.readdirSync(DEDUP_DIR)) {
      if (!f.endsWith('.lock')) continue;
      const full = path.join(DEDUP_DIR, f);
      try {
        const ts = parseInt(fs.readFileSync(full, 'utf-8'), 10);
        if (ts < cutoff) fs.unlinkSync(full);
      } catch {
        // 文件正在被另一个进程持有，或已删除——忽略
      }
    }
  } catch {
    // 目录不存在或无权限，忽略
  }
}

/**
 * 尝试抢占某个 key 在 windowMs 窗口内的触发权。
 * 抢到了返回 true（调用方继续执行动作）；窗口内有人已经触发过返回 false（调用方跳过）。
 *
 * @param groupKey 群的唯一 key（engine.sessionKeyOf 产出，如 group:xxx）
 * @param action  动作名：repeat / help / what-to-eat / hell-joke 等
 * @param windowMs 去重窗口毫秒数，默认 5000
 */
export function tryAcquire(groupKey: string, action: string, windowMs = WINDOW, depth = 0): boolean {
  if (!groupKey) return true;
  // 防御：重试链过长说明锁文件一直在被抢占，直接放行比无限递归安全
  if (depth > 3) return true;

  // 确保目录存在
  try { fs.mkdirSync(DEDUP_DIR, { recursive: true }); } catch { /* ignore */ }

  // 锁文件名：key=群+动作；用 .lock 后缀
  // 不能把原始 key 当文件名（含冒号等非法字符），简单 hash 一下
  const key = `${groupKey}:${action}`;
  const hash = key.split('').reduce((acc, c) => ((acc << 5) - acc + c.charCodeAt(0)) | 0, 0);
  const lockFile = path.join(DEDUP_DIR, `dedup_${Math.abs(hash)}.lock`);

  // 原子创建！'wx' = O_CREAT | O_EXCL，OS 级别保证只有一个成功
  let fd: number;
  try {
    fd = fs.openSync(lockFile, 'wx');
  } catch (e: any) {
    if (e?.code === 'EEXIST') {
      // 锁文件已存在 —— 检查是否过期
      try {
        const ts = parseInt(fs.readFileSync(lockFile, 'utf-8'), 10);
        if (Date.now() - ts > windowMs) {
          // 过期了！删除重试（可能失败，另一进程刚好创建）
          try { fs.unlinkSync(lockFile); } catch { /* 被别人抢先了 */ }
          return tryAcquire(groupKey, action, windowMs, depth + 1); // 重试一次
        }
        // 窗口内，锁被别人持有
        return false;
      } catch {
        // 读失败了（文件刚好被删），重试一次
        return tryAcquire(groupKey, action, windowMs, depth + 1);
      }
    }
    // 其他错误（权限、磁盘满等）——不要阻塞
    logger.warn(`[dedup] 创建锁文件失败: ${e?.message ?? e}`);
    return true;
  }

  // 创建成功！写入 timestamp 作为锁的有效期
  fs.writeSync(fd, String(Date.now()));
  fs.closeSync(fd);

  // 定期清理（1% 概率触发，避免每次 tryAcquire 都扫目录）
  if (Math.random() < 0.01) cleanup();

  return true;
}

/**
 * 把文本压成一个短 key，用于「同一条消息 / 同一句回复」的跨进程识别。
 *
 * 为什么需要：两个进程收到的同一条群消息，QQ 给的 msg.id 是不同的
 * （每个机器人有独立的 openid 视角），所以不能用 id 做去重键；
 * 但消息正文是一致的，用正文归一化后的哈希就能对上。
 *
 * 归一化：去空白/标点/表情 + 小写 + 截断，避免「你好！」和「你好」被当成两条。
 */
export function contentKey(text: string): string {
  const normalized = (text || '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}\p{Extended_Pictographic}]/gu, '')
    .slice(0, 120);
  // djb2 风格的 32 位哈希，冲突概率对短文本足够低
  let h = 5381;
  for (let i = 0; i < normalized.length; i++) {
    h = ((h << 5) + h + normalized.charCodeAt(i)) | 0;
  }
  return Math.abs(h).toString(36);
}
