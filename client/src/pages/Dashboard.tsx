import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type LogEntry, type BotConfig } from '../api';
import { Icon, type IconName } from '../components/NavIcon';

interface Props { ws: WebSocket | null }

export default function Dashboard({ ws }: Props) {
  const [config, setConfig] = useState<BotConfig | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [stats, setStats] = useState({ atMessages: 0, replies: 0 });

  useEffect(() => {
    api<BotConfig>('/api/config').then(setConfig).catch(() => {});
    api<LogEntry[]>('/api/logs').then((arr) => setLogs(arr.slice(-20))).catch(() => {});
  }, []);

  // 今日统计走后端（落盘，重启不丢），前端每 20 秒同步一次
  useEffect(() => {
    const load = () =>
      api<{ atMessages: number; replies: number }>('/api/stats').then(setStats).catch(() => {});
    load();
    const timer = setInterval(load, 20000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!ws) return;
    const onMsg = (ev: MessageEvent) => {
      try {
        const d = JSON.parse(ev.data);
        if (d.type === 'log') {
          setLogs((prev) => [...prev, d.data].slice(-30));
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
        <h2 className="text-xl font-bold text-ink-900 inline-flex items-center gap-2">
          <Icon name="gauge" />
          仪表盘
        </h2>
        <p className="text-sm text-ink-800/60">一眼看完运行状态</p>
      </div>

      {/* 主页立绘 */}
      <div className="glass rounded-3xl overflow-hidden">
        <div className="grid md:grid-cols-[1fr_300px]">
          <div className="p-6 md:p-8 flex flex-col justify-center order-2 md:order-1">
            <h3 className="text-2xl font-bold text-ink-900">欢迎回来～</h3>
            <p className="text-sm text-ink-800/60 mt-1.5">
              Rabbit Robot 已就位，网关、记忆和插件都在正常运转，今天的消息也交给我吧！
            </p>
            <div className="flex flex-wrap gap-2 mt-4">
              <span className="chip bg-white/70 border border-sakura-300/50 text-ink-800">{modeLabel}</span>
              <span className="chip bg-white/70 border border-sky2-300/50 text-sky2-600">
                {config ? `${config.activeLLM.providerId}/${config.activeLLM.modelId}` : '模型加载中…'}
              </span>
              <span className="chip bg-white/70 border border-cream-300/60 text-ink-800">
                <Icon name="plugins" /> {config?.plugins.enable.length ?? 0} 个插件
              </span>
            </div>
          </div>
          <div className="relative order-1 md:order-2 flex items-center justify-center bg-gradient-to-b from-sky2-100/40 via-cream-100/50 to-cream-200/40 p-4">
            <img
              src="/home-hero.jpg"
              alt="Rabbit Robot 吉祥物"
              className="w-full max-h-[300px] md:max-h-[400px] object-contain rounded-2xl shadow-soft"
            />
          </div>
        </div>
      </div>

      {/* 数据卡片 */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard
          icon="mode"
          label="运行模式"
          value={modeLabel}
          accent={modeColor}
        />
        <StatCard
          icon="robot"
          label="模型"
          value={config?.mode === 'local' ? `${config.activeLLM.providerId || '—'}/${config.activeLLM.modelId || '—'}` : 'DSH 侧'}
          accent="from-cream-200 to-sky2-300"
        />
        <StatCard
          icon="plugins"
          label="已启用插件"
          value={String(config?.plugins.enable.length ?? 0)}
          accent="from-sakura-300 to-cream-200"
        />
        <StatCard
          icon="bubble"
          label="今日 @消息"
          value={String(stats.atMessages)}
          accent="from-sky2-300 to-sakura-400"
        />
      </div>

      {/* 快速操作 */}
      <div className="glass rounded-2xl p-5 flex flex-wrap items-center gap-3">
        <button className="btn-primary" onClick={restart}><Icon name="refresh" /> 重启机器人</button>
        <Link className="btn-ghost" to="/config"><Icon name="config" /> 前往配置</Link>
        <Link className="btn-ghost" to="/plugins"><Icon name="plugins" /> 插件管理</Link>
        <Link className="btn-ghost" to="/logs"><Icon name="logs" /> 查看日志</Link>
        <div className="ml-auto text-xs text-ink-800/60">
          监听 <b>{config?.server.host}:{config?.server.port}</b> ·
          QQ Sandbox: <b>{String(config?.qq.sandbox)}</b>
        </div>
      </div>

      {/* 互动能力状态 */}
      <div className="glass rounded-2xl px-5 py-3 flex flex-wrap items-center gap-2 text-xs">
        <span className="text-ink-800/60">互动能力</span>
        <span className={`chip ${config?.mood.enabled ? 'bg-sakura-300/50 text-sakura-500' : 'bg-gray-100 text-gray-500'}`}>
          <Icon name="heart" /> 情绪状态机 · {config?.mood.enabled ? '已启用' : '已关闭'}
        </span>
        <span className={`chip ${config?.proactive.enabled ? 'bg-sky2-300/50 text-sky2-600' : 'bg-gray-100 text-gray-500'}`}>
          <Icon name="bubble" /> 主动搭话 · {config?.proactive.enabled ? `每 ${config.proactive.checkIntervalMinutes} 分钟扫描` : '已关闭'}
        </span>
        <Link className="ml-auto text-sky2-600 hover:underline" to="/config">调整 →</Link>
      </div>

      {/* 最近日志 */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <h3 className="font-semibold text-ink-900 inline-flex items-center gap-1.5">
            <Icon name="logs" />
            最近日志
          </h3>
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

function StatCard({ icon, label, value, accent }: { icon: IconName; label: string; value: string; accent: string }) {
  return (
    <div className="glass rounded-2xl p-5 relative overflow-hidden">
      <div className={`absolute -top-8 -right-8 w-28 h-28 rounded-full bg-gradient-to-br ${accent} opacity-40 blur-2xl`} />
      <div className="mb-1 text-sakura-500"><Icon name={icon} /></div>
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
