/**
 * 运行时路径解析：
 * - 开发时运行 server/src，打包后运行 server/dist；两者到项目根目录的距离相同
 * - 数据目录可通过 RABBIT_DATA_DIR 覆盖（打包版指向 %APPDATA%\RabbitRobot\data）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** 项目根目录（开发时为仓库根，打包后为安装目录） */
export const APP_ROOT = path.resolve(here, '..', '..');

/** 前端构建产物 */
export const CLIENT_DIST = path.join(APP_ROOT, 'client', 'dist');

/** 内置插件目录：src/plugins 或 dist/plugins */
export const BUILTIN_PLUGIN_DIR = path.join(here, 'plugins');

/** 运行数据目录（记忆 / 情绪 / 群配置） */
export const DATA_DIR = path.resolve(process.env.RABBIT_DATA_DIR ?? 'data');

try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
} catch {
  /* 只读环境忽略，写入时会再报错 */
}
