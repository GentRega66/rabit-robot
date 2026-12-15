/**
 * PluginManager — 内建 + 外部插件加载 & dispatch
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { BotContext, NewBotPlugin } from './types.js';
import { logger } from './logger.js';

/**
 * 插件加载器：
 * - 内置插件从 src/plugins/ 加载（直接 import）
 * - 用户插件从 config.plugins.dir 动态 import
 *
 * 插件模块需 export default 一个 NewBotPlugin 对象，或命名 export const plugin: NewBotPlugin
 */
export class PluginManager {
  private plugins: NewBotPlugin[] = [];

  async load(enabled: string[], ctx: BotContext, builtinDir: string, externalDir: string) {
    this.plugins = [];

    for (const id of enabled) {
      try {
        const plugin = await this.resolve(id, builtinDir, externalDir);
        if (!plugin) {
          logger.warn(`[plugin] 未找到插件 "${id}"，已跳过`);
          continue;
        }
        this.plugins.push(plugin);
        await plugin.setup(ctx);
        logger.info(`[plugin] ✓ ${plugin.name} (${id}) 已加载`);
      } catch (err) {
        logger.error(`[plugin] 加载 "${id}" 失败`, err);
      }
    }
  }

  get list() {
    return this.plugins.slice();
  }

  /** 所有已启用插件提供的系统提示词片段 */
  get systemPromptBlock(): string {
    return this.plugins
      .map((p) => p.systemPrompt?.trim())
      .filter((s): s is string => !!s)
      .join('\n\n');
  }

  /** 依次询问插件要不要处理；首个返回非 null/undefined 的即生效 */
  async dispatch(msg: import('./types.js').ChatMessage, ctx: BotContext) {
    for (const p of this.plugins) {
      if (!p.onMessage) continue;
      const result = await p.onMessage(msg, ctx);
      if (result) return { plugin: p, result };
    }
    return null;
  }

  async destroyAll() {
    for (const p of this.plugins) {
      try { await p.destroy?.(); } catch {}
    }
  }

  private async resolve(id: string, builtinDir: string, externalDir: string): Promise<NewBotPlugin | null> {
    // 1. 内置插件：src/plugins（开发 .ts）或 dist/plugins（打包 .js）
    for (const ext of ['.ts', '.js']) {
      for (const p of [path.join(builtinDir, id, `index${ext}`), path.join(builtinDir, `${id}${ext}`)]) {
        if (fs.existsSync(p)) {
          const mod = await import(pathToFileURL(p).href);
          return (mod.plugin ?? mod.default) as NewBotPlugin;
        }
      }
    }

    // 2. 外部插件目录（.js / .mjs / .cjs）
    const extIndex = path.join(externalDir, id, 'index.js');
    const extSingle = path.join(externalDir, `${id}.js`);
    for (const p of [extIndex, extSingle]) {
      if (fs.existsSync(p)) {
        const mod = await import(pathToFileURL(p).href);
        return (mod.plugin ?? mod.default) as NewBotPlugin;
      }
    }

    return null;
  }
}
