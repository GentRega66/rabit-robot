import { useEffect, useRef, useState } from 'react';
import { api, type LogEntry, type BotConfig } from '../api';

interface Props { ws: WebSocket | null }

export default function Dashboard({ ws }: Props) {
  const [config, setConfig] = useState<BotConfig | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const msgCount = useRef(0);
  const [stats, setStats] = useState({ today: 0, plugins: 0 });

  useEffect(() => {
    api<BotConfig>('/api/config').then(setConfig).catch(() => {});
    api<LogEntry[]>('/api/logs').then((arr) => setLogs(arr.slice(-20))).catch(() => {});
  }, []);

  useEffect(() => {
    if (!ws) return;
    const onMsg = (ev: MessageEvent) => {
      try {
        const d = JSON.parse(ev.data);
        if (d.type === 'log') {
          setLogs((prev) => [...prev, d.data].slice(-30));
          if (d.data.message.includes('@消息')) {
            msgCount.current += 1;
            setStats((s) => ({ ...s, today: msgCount.current }));
          }
        }
      } catch {}
    };
    ws.addEventListener('message', onMsg);
    return () => ws.removeEventListener('message', onMsg);
  }, [ws]);

  const restart = async () => {
    if (!confirm('确定要重启机器人吗？')) return;
    try {
      await api('/api/restart', { method: 'POST' });
      alert('✨ 重启完成');
    } catch (e: any) {
      alert('重启失败: ' + e.message);
    }
  };

  const modeLabel = config?.mode === 'dsh' ? 'DSH 转发模式' : '本地 LLM 模式';
  const modeColor = config?.mode === 'dsh' ? 'from-sky2-400 to-sky2-600' : 'from-sakura-400 to-sakura-500';

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-ink-900">🌸 仪表盘</h2>
        <p className="text-sm text-ink-800/60">一眼看完运行状态</p>
      </div>

      {/* 数据卡片 */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard
          icon="🚀"
          label="运行模式"
          value={modeLabel}
          accent={modeColor}
        />
        <StatCard
          icon="🤖"
          label="模型"
          value={config?.mode === 'local' ? `${config.activeLLM.providerId || '—'}/${config.activeLLM.modelId || '—'}` : 'DSH 侧'}
          accent="from-cream-200 to-sky2-300"
        />
        <StatCard
          icon="🧩"
          label="已启用插件"
          value={String(config?.plugins.enable.length ?? 0)}
          accent="from-sakura-300 to-cream-200"
        />
        <StatCard
          icon="💌"
          label="今日 @消息"
          value={String(stats.today)}
          accent="from-sky2-300 to-sakura-400"
        />
      </div>

      {/* 快速操作 */}
      <div className="glass rounded-2xl p-5 flex flex-wrap items-center gap-3">
        <button className="btn-primary" onClick={restart}>🔄 重启机器人</button>
        <a className="btn-ghost" href="/#/config">⚙️ 前往配置</a>
        <a className="btn-ghost" href="/#/plugins">🧩 插件管理</a>
        <a className="btn-ghost" href="/#/logs">📜 查看日志</a>
        <div className="ml-auto text-xs text-ink-800/60">
          监听 <b>{config?.server.host}:{config?.server.port}</b> ·
          QQ Sandbox: <b>{String(config?.qq.sandbox)}</b>
        </div>
      </div>

      {/* 最近日志 */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <h3 className="font-semibold text-ink-900">📜 最近日志</h3>
          <span className="text-xs text-ink-800/50">实时推送</span>
        </div>
        <div className="glass rounded-2xl p-4 max-h-80 overflow-y-auto font-mono text-xs space-y-1">
          {logs.length === 0 && <div className="text-ink-800/40">等待日志输出…</div>}
          {logs.map((l) => (
            <div key={l.id} className="flex gap-2">
              <span className={`shrink-0 chip ${levelColor(l.level)}`}>{l.level}</span>
              <span className="text-ink-800/60 shrink-0">
                {new Date(l.time).toLocaleTimeString()}
              </span>
              <span className="text-ink-900 break-all">{l.message}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function StatCard({ icon, label, value, accent }: { icon: string; label: string; value: string; accent: string }) {
  return (
    <div className="glass rounded-2xl p-5 relative overflow-hidden">
      <div className={`absolute -top-8 -right-8 w-28 h-28 rounded-full bg-gradient-to-br ${accent} opacity-40 blur-2xl`} />
      <div className="text-2xl mb-1">{icon}</div>
      <div className="text-xs text-ink-800/60">{label}</div>
      <div className="mt-1 text-lg font-bold text-ink-900 truncate">{value}</div>
    </div>
  );
}

function levelColor(level: LogEntry['level']) {
  switch (level) {
    case 'error': return 'bg-red-100 text-red-600';
    case 'warn':  return 'bg-amber-100 text-amber-600';
    case 'debug': return 'bg-gray-100 text-gray-500';
    default:      return 'bg-sky2-300/40 text-sky2-600';
  }
}
