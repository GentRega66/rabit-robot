import { useEffect, useRef, useState } from 'react';
import { api, type LogEntry } from '../api';
import { Icon } from '../components/NavIcon';

interface Props { ws: WebSocket | null }

export default function Logs({ ws }: Props) {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [filter, setFilter] = useState<'all' | 'info' | 'warn' | 'error' | 'debug'>('all');
  const [autoScroll, setAutoScroll] = useState(true);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<LogEntry[]>('/api/logs').then((arr) => setLogs(arr)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!ws) return;
    const onMsg = (ev: MessageEvent) => {
      try {
        const d = JSON.parse(ev.data);
        if (d.type === 'log') {
          setLogs((prev) => [...prev, d.data]);
        }
      } catch {}
    };
    ws.addEventListener('message', onMsg);
    return () => ws.removeEventListener('message', onMsg);
  }, [ws]);

  useEffect(() => {
    if (autoScroll) boxRef.current?.scrollTo({ top: boxRef.current.scrollHeight });
  }, [logs, autoScroll]);

  const filtered = filter === 'all' ? logs : logs.filter((l) => l.level === filter);

  const clear = () => setLogs([]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-xl font-bold text-ink-900 inline-flex items-center gap-2">
            <Icon name="logs" />
            实时日志
          </h2>
          <p className="text-sm text-ink-800/60">WebSocket 实时推送 · 最多保留 500 条</p>
        </div>

        <div className="flex items-center gap-2">
          <select className="select !w-auto" value={filter} onChange={(e) => setFilter(e.target.value as any)}>
            <option value="all">全部</option>
            <option value="info">info</option>
            <option value="warn">warn</option>
            <option value="error">error</option>
            <option value="debug">debug</option>
          </select>
          <label className="inline-flex items-center gap-1 text-sm text-ink-800">
            <input type="checkbox" checked={autoScroll} onChange={(e) => setAutoScroll(e.target.checked)} className="accent-sakura-500" />
            自动滚动
          </label>
          <button className="btn-ghost !py-1.5 !px-3 text-sm" onClick={clear}><Icon name="trash" /> 清空</button>
        </div>
      </div>

      <div
        ref={boxRef}
        className="glass rounded-2xl p-4 h-[560px] overflow-y-auto font-mono text-xs leading-relaxed space-y-1"
      >
        {filtered.length === 0 && <div className="text-ink-800/40">暂无日志</div>}
        {filtered.map((l) => (
          <div key={l.id} className="flex gap-2">
            <span className={`shrink-0 chip ${levelColor(l.level)}`}>{l.level}</span>
            <span className="text-ink-800/60 shrink-0 whitespace-nowrap">
              {new Date(l.time).toLocaleTimeString()}
            </span>
            <span className="text-ink-900 break-all">{l.message}</span>
            {l.meta != null && <span className="text-ink-800/50 truncate">{JSON.stringify(l.meta) as string}</span>}
          </div>
        ))}
      </div>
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
