/**
 * @deepseek-ai/dsh-tools 的最小兼容实现。
 *
 * DSH 官方包在运行时会加载 dsh-code-runtime-worker 等内置服务，脱离 DSH 进程无法使用。
 * QQ 机器人只需要「工具定义」这一层，所以这里提供同名包，保证 DSH 工具插件能正常 import。
 */
export function defineTool(tool) {
  if (!tool || typeof tool.name !== 'string' || typeof tool.execute !== 'function') {
    throw new TypeError('defineTool 需要 { name, execute }');
  }
  return tool;
}

export class ToolError extends Error {
  constructor(message, details) {
    super(message);
    this.name = 'ToolError';
    this.details = details;
  }
}

export default { defineTool, ToolError };
