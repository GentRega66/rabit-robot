import { useEffect, useState } from 'react';
import { api } from '../api';
import { Icon } from '../components/NavIcon';

interface PluginsInfo {
  enable: string[];
  dir: string;
  builtin: string[];
  external: string[];
  dsh: { enabled: boolean; loaded: string[]; errors: Record<string, string>; tools: string[] };
}

const BUILTIN_META: Record<string, { name: string; description: string }> = {
  echo: { name: 'Echo', description: '调试用：echo <文字> 原样返回' },
  help: { name: '帮助菜单', description: 'help / 菜单 列出当前插件' },
  weather: { name: '天气查询（示例）', description: 'weather <城市> — 占位示例，需自行接入 API' },
};

export default function Plugins() {
  const [info, setInfo] = useState<PluginsInfo | null>(null);
  const [dshPackages, setDshPackages] = useState<string[]>([]);
  const [newId, setNewId] = useState('');
  const [dshPkg, setDshPkg] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const flash = (text: string) => {
    setNotice(text);
    setTimeout(() => setNotice(null), 3000);
  };

  const load = async () => {
    try {
      const [p, cfg] = await Promise.all([
        api<PluginsInfo>('/api/plugins'),
        api<{ dshPlugins?: { packages?: string[] } }>('/api/config'),
      ]);
      setInfo(p);
      setDshPackages(cfg.dshPlugins?.packages ?? []);
    } catch {
      flash('读取插件列表失败，后端可能未启动');
    }
  };

  useEffect(() => { void load(); }, []);

  const toggle = async (id: string, enabled: boolean) => {
    setBusy(true);
    try {
      await api('/api/plugins/toggle', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, enabled }),
      });
      await load();
      flash(enabled ? `已启用 ${id}` : `已停用 ${id}`);
    } catch {
      flash('操作失败，请检查后端日志');
    } finally {
      setBusy(false);
    }
  };

  const addPlugin = async () => {
    const id = newId.trim();
    if (!id) return;
    await toggle(id, true);
    setNewId('');
  };

  const saveDsh = async (patch: { enabled?: boolean; packages?: string[] }) => {
    setBusy(true);
    try {
      await api('/api/plugins/dsh', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(patch),
      });
      await load();
    } catch {
      flash('保存 DSH 插件失败');
    } finally {
      setBusy(false);
    }
  };

  const addDsh = async () => {
    const pkg = dshPkg.trim();
    if (!pkg || dshPackages.includes(pkg)) return;
    await saveDsh({ packages: [...dshPackages, pkg] });
    setDshPkg('');
  };

  const removeDsh = async (pkg: string) => {
    await saveDsh({ packages: dshPackages.filter((x) => x !== pkg) });
  };

  const allIds = Array.from(new Set([
    ...(info?.builtin ?? []),
    ...(info?.external ?? []),
    ...(info?.enable ?? []),
  ]));

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-ink-900 inline-flex items-center gap-2">
          <Icon name="plugins" />
          插件中心
        </h2>
        <p className="text-sm text-ink-800/60">
          内置插件位于 <code className="bg-white/70 px-2 py-0.5 rounded">server/src/plugins</code>，
          外部插件放 <code className="bg-white/70 px-2 py-0.5 rounded">{info?.dir ?? 'plugins'}</code>，
          保存后立即热重载。
        </p>
      </div>

      {notice && (
        <div className="glass rounded-2xl px-4 py-2.5 text-sm text-sky2-600 flex items-center gap-1.5"><Icon name="sparkles" /> {notice}</div>
      )}

      {/* 添加外部插件 */}
      <div className="glass rounded-2xl p-5">
        <h3 className="font-bold text-ink-900 mb-2 inline-flex items-center gap-1.5"><Icon name="plus" /> 添加外部插件</h3>
        <p className="text-xs text-ink-800/55 mb-3">
          填写 <code>plugins/</code> 下的插件 id（目录名或文件名，不含 .js）。添加即启用；目录不存在会加载失败，原因见日志。
        </p>
        <div className="flex gap-2">
          <input
            className="input"
            value={newId}
            onChange={(e) => setNewId(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void addPlugin(); }}
            placeholder="my-plugin"
          />
          <button className="btn-primary shrink-0" disabled={busy || !newId.trim()} onClick={addPlugin}>
            添加并启用
          </button>
        </div>
        {info && info.external.filter((id) => !info.enable.includes(id)).length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {info.external
              .filter((id) => !info.enable.includes(id))
              .map((id) => (
                <button
                  key={id}
                  className="chip bg-white/70 border border-sakura-300/60 text-ink-800 hover:bg-white"
                  onClick={() => void toggle(id, true)}
                >+ {id}</button>
              ))}
          </div>
        )}
      </div>

      {/* 插件列表 */}
      <div className="grid md:grid-cols-2 gap-4">
        {allIds.map((id) => {
          const enabled = info?.enable.includes(id) ?? false;
          const meta = BUILTIN_META[id];
          const builtin = (info?.builtin ?? []).includes(id);
          const missing = !builtin && !(info?.external ?? []).includes(id);
          return (
            <div key={id} className="glass rounded-2xl p-5">
              <div className="flex items-start justify-between gap-2 mb-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-bold text-ink-900">{meta?.name ?? id}</h3>
                    {builtin && <span className="chip bg-cream-200 text-ink-800/70 text-[10px]">内置</span>}
                    {missing && <span className="chip bg-sakura-200/60 text-sakura-500 text-[10px]">文件缺失</span>}
                  </div>
                  <div className="text-xs text-ink-800/50 font-mono mt-0.5">id: {id}</div>
                </div>
                <button
                  disabled={busy}
                  onClick={() => void toggle(id, !enabled)}
                  className={`chip shrink-0 ${enabled ? 'bg-sakura-400 text-white' : 'bg-white/70 border border-sakura-300/60 text-ink-800'}`}
                >
                  {enabled ? '✓ 已启用' : '未启用'}
                </button>
              </div>
              <p className="text-sm text-ink-800/70">
                {meta?.description ?? (builtin ? '内置插件' : '外部插件（描述由插件自身提供）')}
              </p>
            </div>
          );
        })}
        {info && allIds.length === 0 && (
          <div className="glass rounded-2xl p-5 text-sm text-ink-800/50">还没有任何插件</div>
        )}
      </div>

      {/* DSH 工具插件 */}
      <div className="glass rounded-2xl p-5">
        <div className="flex items-center justify-between gap-3 mb-2">
          <h3 className="font-bold text-ink-900 inline-flex items-center gap-1.5"><Icon name="cpu" /> DeepSeek Harness 工具插件</h3>
          <button
            disabled={busy || !info}
            onClick={() => void saveDsh({ enabled: !info?.dsh.enabled })}
            className={`chip ${info?.dsh.enabled ? 'bg-sakura-400 text-white' : 'bg-white/70 border border-sakura-300/60 text-ink-800'}`}
          >
            {info?.dsh.enabled ? '✓ 已启用' : '未启用'}
          </button>
        </div>
        <p className="text-xs text-ink-800/55 mb-3">
          挂载 DSH 市场里的 <b>tool 型插件</b>，模型会在聊天中按需调用。依赖 DSH agent / 沙箱 / 界面的插件不适用。
          <a
            className="ml-1 text-sky2-600 hover:underline"
            href="https://dshopen.org/zh/"
            target="_blank"
            rel="noreferrer"
          >去 DSH 插件市场逛逛 →</a>
        </p>

        <div className="flex gap-2">
          <input
            className="input"
            value={dshPkg}
            onChange={(e) => setDshPkg(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void addDsh(); }}
            placeholder="@scope/dsh-plugin-xxx"
          />
          <button className="btn-ghost shrink-0" disabled={busy || !dshPkg.trim()} onClick={addDsh}>
            + 添加
          </button>
        </div>

        {dshPackages.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {dshPackages.map((pkg) => (
              <span key={pkg} className="chip bg-white/80 border border-sky2-400/40 text-sky2-600">
                <Icon name="plug" /> {pkg}
                <button
                  className="ml-2 text-sakura-500 hover:text-sakura-500/70 text-base leading-none"
                  onClick={() => void removeDsh(pkg)}
                >×</button>
              </span>
            ))}
          </div>
        )}

        {info && (info.dsh.tools.length > 0 || Object.keys(info.dsh.errors).length > 0) && (
          <div className="mt-3 space-y-2">
            {info.dsh.tools.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {info.dsh.tools.map((name) => (
                  <span key={name} className="chip bg-white/80 border border-sky2-300/50 font-mono text-[11px]"><Icon name="sliders" /> {name}</span>
                ))}
              </div>
            )}
            {Object.entries(info.dsh.errors).map(([pkg, err]) => (
              <div key={pkg} className="text-[11px] text-sakura-500 inline-flex items-center gap-1"><Icon name="warning" /> {pkg}: {err}</div>
            ))}
          </div>
        )}
      </div>

      {/* 开发指南 */}
      <div className="glass rounded-2xl p-5">
        <h3 className="font-bold text-ink-900 mb-3 inline-flex items-center gap-1.5"><Icon name="doc" /> 开发一个新插件</h3>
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
      </div>
    </div>
  );
}
