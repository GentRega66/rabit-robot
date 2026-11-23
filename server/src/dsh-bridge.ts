/**
 * DeepSeek Harness（DSH）工具插件桥接
 *
 * DSH 插件是 Cordis 插件：`export function apply(ctx)`，通过 ctx.tools.register 注册工具。
 * 这里用最小可用的上下文加载它们，只取 tools（commands/skills/UI 不参与 QQ 聊天）。
 * 只支持「纯工具」型插件；依赖 agent/session/sandbox 等服务的插件会加载失败并记录原因。
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { logger } from './logger.js';

export interface DshToolInfo {
  name: string;
  description?: string;
  parameters?: any;
}

interface DshToolImpl extends DshToolInfo {
  execute(args: any, exec?: any): Promise<any> | any;
}

export interface DshToolStatus {
  loaded: string[];
  errors: Record<string, string>;
  tools: string[];
}

export class DshToolBridge {
  private tools = new Map<string, DshToolImpl>();
  private loaded: string[] = [];
  private errors: Record<string, string> = {};
  private disposers: Array<() => void> = [];

  get toolInfos(): DshToolInfo[] {
    return [...this.tools.values()].map(({ name, description, parameters }) => ({
      name, description, parameters,
    }));
  }

  get status(): DshToolStatus {
    return { loaded: [...this.loaded], errors: { ...this.errors }, tools: [...this.tools.keys()] };
  }

  async load(packages: string[], dir = './dsh-plugins') {
    this.dispose();
    this.tools.clear();
    this.loaded = [];
    this.errors = {};

    for (const spec of packages) {
      try {
        const mod = await this.importPlugin(spec, dir);
        const plugin = mod?.default?.apply ? mod.default : mod;
        if (typeof plugin?.apply !== 'function') throw new Error('没有导出 apply(ctx)');

        const before = this.tools.size;
        await plugin.apply(this.makeCtx(), {});
        this.loaded.push(spec);
        logger.info(`[dsh] ✓ ${spec} 注册了 ${this.tools.size - before} 个工具`);
      } catch (e: any) {
        const message = e?.message ?? String(e);
        this.errors[spec] = message;
        logger.warn(`[dsh] 加载 ${spec} 失败: ${message}`);
      }
    }
  }

  async call(name: string, args: any): Promise<unknown> {
    const tool = this.tools.get(name);
    if (!tool) throw new Error(`没有名为 ${name} 的 DSH 工具`);
    return await tool.execute(args ?? {}, this.makeExec());
  }

  dispose() {
    for (const d of this.disposers.splice(0)) {
      try { d(); } catch { /* ignore */ }
    }
  }

  // ---------- 内部 ----------

  private async importPlugin(spec: string, dir: string): Promise<any> {
    // 本地目录 / 相对路径
    if (spec.startsWith('.') || path.isAbsolute(spec)) {
      const abs = path.resolve(dir, spec);
      const candidates = [abs, path.join(abs, 'index.js'), path.join(abs, 'index.mjs'), path.join(abs, 'lib', 'index.js')];
      const file = candidates.find((p) => fs.existsSync(p));
      if (!file) throw new Error(`找不到插件文件: ${abs}`);
      return import(pathToFileURL(file).href);
    }
    // npm 包名：先按项目依赖解析
    return import(spec);
  }

  private makeCtx(): any {
    const bridge = this;
    const register = (tool: DshToolImpl | DshToolImpl[]) => {
      for (const t of Array.isArray(tool) ? tool : [tool]) {
        if (t?.name && typeof t.execute === 'function') bridge.tools.set(t.name, t);
      }
    };
    const loggerFn: any = (msg: any) => logger.info(`[dsh] ${msg}`);
    loggerFn.info = (msg: any) => logger.info(`[dsh] ${msg}`);
    loggerFn.warn = (msg: any) => logger.warn(`[dsh] ${msg}`);
    loggerFn.error = (msg: any) => logger.error(`[dsh] ${msg}`);
    loggerFn.debug = (msg: any) => logger.debug(`[dsh] ${msg}`);

    const noop = () => {};
    return {
      tools: { register, list: () => [...bridge.tools.values()] },
      commands: { register: noop, registerAll: noop },
      skills: { register: noop },
      effect: (fn: () => any) => {
        try {
          const d = fn();
          if (typeof d === 'function') bridge.disposers.push(d);
        } catch { /* ignore */ }
        return noop;
      },
      on: () => noop,
      once: () => noop,
      off: noop,
      emit: noop,
      get: () => undefined,
      set: noop,
      provide: noop,
      inject: [],
      logger: loggerFn,
      console,
    };
  }

  /** 传给 tool.execute 的最小执行上下文 */
  private makeExec() {
    return {
      signal: undefined,
      logger: (msg: any) => logger.info(`[dsh:tool] ${msg}`),
      cwd: process.cwd(),
    };
  }
}
