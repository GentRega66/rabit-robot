/**
 * 群事件去重 —— 跨进程（跨 engine）的短窗口去重
 *
 * 同一个 QQ 群里跑着多个机器人（主进程 + 子进程），它们各自独立监听同一群消息，
 * 复读（+1）、help 菜单、what-to-eat 等动作会被重复触发两次。
 *
 * 本模块用一个共享 JSON 文件做跨进程锁。
 *
 * ⚠️ 关键设计：文件路径必须是两个进程**共同可访问**的！
 *   子进程的 RABBIT_DATA_DIR 是独立的 bots/bot/data，
 *   不能用 DATA_DIR，要用项目根下固定的 dedup 目录。
 *   Docker 环境下：/app/data/group-dedup.json（宿主机 volume 挂载的共享目录）
 *   本地开发时：./data/group-dedup.json
 *
 *   key = `${groupKey}:${action}`
 *   value = timestamp（毫秒）
 *
 *   tryAcquire(key, windowMs) 返回 true 表示本进程抢到了；false 表示别人刚刚发过了，跳过。
 */
import fs from 'node:fs';
import path from 'node:path';

// 固定共享路径 —— 两个进程都用这个！
// Docker 环境：WORKDIR /app → cwd=/app → /app/data/group-dedup.json
// 本地开发：cwd=仓库根 → ./data/group-dedup.json
// 子进程 spawn 时会显式传 RABBIT_SHARED_DEDUP_DIR 环境变量
const SHARED_DEDUP_DIR = process.env.RABBIT_SHARED_DEDUP_DIR
  ?? path.resolve(process.cwd(), 'data');

const FILE = path.join(SHARED_DEDUP_DIR, 'group-dedup.json');
const WINDOW = 5_000;

// 启动时打一条，方便确认路径正确
import { logger } from './logger.js';
logger.info(`[dedup] 共享锁文件: ${FILE} (cwd=${process.cwd()})`);

function read(): Record<string, number> {
  try {
    if (!fs.existsSync(FILE)) return {};
    return JSON.parse(fs.readFileSync(FILE, 'utf-8'));
  } catch {
    return {};
  }
}

function write(data: Record<string, number>) {
  try {
    fs.mkdirSync(SHARED_DEDUP_DIR, { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch {
    // 写不进去就放弃，大不了不去重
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
export function tryAcquire(groupKey: string, action: string, windowMs = WINDOW): boolean {
  if (!groupKey) return true;
  const key = `${groupKey}:${action}`;
  const now = Date.now();
  const data = read();

  if (data[key] && now - data[key] < windowMs) {
    // 窗口内已经被别人触发过
    return false;
  }

  // 写进去（覆盖旧值），同时把太老的 key 清掉避免文件无限膨胀
  data[key] = now;
  const cutoff = now - windowMs * 4;
  for (const k of Object.keys(data)) {
    if (data[k] < cutoff) delete data[k];
  }
  write(data);
  return true;
}
