import { useState } from 'react';

interface PluginMeta {
  id: string;
  name: string;
  description: string;
  builtin: boolean;
  enabled: boolean;
}

const BUILTIN: PluginMeta[] = [
  { id: 'echo', name: 'Echo', description: '调试用：echo <文字> 原样返回', builtin: true, enabled: true },
  { id: 'help', name: '帮助菜单', description: 'help / 菜单 列出当前插件', builtin: true, enabled: true },
  { id: 'weather', name: '天气查询（示例）', description: 'weather <城市> — 占位示例，需自行接入 API', builtin: true, enabled: false },
];

export default function Plugins() {
  const [plugins] = useState<PluginMeta[]>(BUILTIN);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-ink-900">🧩 插件中心</h2>
        <p className="text-sm text-ink-800/60">
          内置插件位于 <code className="bg-white/70 px-2 py-0.5 rounded">server/src/plugins</code>，
          外部插件放 <code className="bg-white/70 px-2 py-0.5 rounded">plugins/</code> 目录下
        </p>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        {plugins.map((p) => (
          <div key={p.id} className="glass rounded-2xl p-5">
            <div className="flex items-start justify-between mb-2">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-ink-900">{p.name}</h3>
                  {p.builtin && <span className="chip bg-cream-200 text-ink-800/70 text-[10px]">内置</span>}
                </div>
                <div className="text-xs text-ink-800/50 font-mono mt-0.5">id: {p.id}</div>
              </div>
              <button
                className={`chip ${p.enabled ? 'bg-sakura-400 text-white' : 'bg-white/70 border border-sakura-300/60 text-ink-800'}`}
                title="到「配置」页启用/禁用"
              >
                {p.enabled ? '✓ 已启用' : '未启用'}
              </button>
            </div>
            <p className="text-sm text-ink-800/70">{p.description}</p>
          </div>
        ))}
      </div>

      {/* 开发指南 */}
      <div className="glass rounded-2xl p-5">
        <h3 className="font-bold text-ink-900 mb-3">📝 开发一个新插件</h3>
        <p className="text-sm text-ink-800/70 mb-3">只需在 <code className="bg-white/70 px-2 py-0.5 rounded">plugins/my-plugin/index.js</code> 写：</p>
        <pre className="text-xs bg-white/80 rounded-2xl p-4 overflow-x-auto text-ink-900">
{`// plugins/my-plugin/index.js
export const plugin = {
  id: 'my-plugin',
  name: '我的插件',
  description: '做一点有趣的事',
  setup(ctx) {
    ctx.log('info', '插件已加载 ✨');
  },
  async onMessage(msg, ctx) {
    // msg.atBot, msg.content, msg.channelId …
    if (msg.content.startsWith('hi')) {
      await ctx.sendReply({
        channelId: msg.channelId,
        content: '嗨嗨～ (｡•̀ᴗ-)✧',
        replyMessageId: msg.id,
      });
      return true; // 拦截，不再交给 LLM
    }
    return null; // 不处理，继续下一个插件/适配器
  },
};
export default plugin;`}
        </pre>
        <p className="text-xs text-ink-800/60 mt-3">
          然后到 <b>配置 → 插件</b> 里添加 id <code>my-plugin</code>，保存即可热重载 ✨
        </p>
      </div>
    </div>
  );
}
