/**
 * npm 在 Windows 沙箱/工作区环境下会把 file: 依赖建成指向虚拟路径的 junction，
 * 运行期解析不到。这里把 vendor/dsh-tools-shim 复制成真实的 node_modules 目录。
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const src = path.join(root, 'vendor', 'dsh-tools-shim');
const dest = path.join(root, 'node_modules', '@deepseek-ai', 'dsh-tools');

const ready = () =>
  fs.existsSync(path.join(dest, 'index.js')) && fs.existsSync(path.join(dest, 'package.json'));

if (!ready()) {
  try {
    const stat = fs.lstatSync(dest);
    if (stat.isSymbolicLink()) fs.unlinkSync(dest);
    else fs.rmSync(dest, { recursive: true, force: true });
  } catch { /* 不存在就跳过 */ }
  fs.mkdirSync(dest, { recursive: true });
  for (const file of ['index.js', 'package.json']) {
    fs.copyFileSync(path.join(src, file), path.join(dest, file));
  }
  console.log('[postinstall] 已安装 @deepseek-ai/dsh-tools 本地兼容层');
}
