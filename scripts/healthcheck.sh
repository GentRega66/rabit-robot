#!/bin/sh
# ───────────────────────────────────────────────────────
# 容器健康检查：除了 HTTP API 能访问，还要看进程数是否合理
#
# 预期 node 进程数：
#   - 容器刚起：1（主 bot 还没 fork 氖喵）
#   - 正常运行：3（tini + 主 bot PID 7 + 氖喵 PID 19）
#   - 异常多开：>4（容器内残留、或者跟宿主残留类似的问题）
#
# 这个脚本被 Docker healthcheck 调用，返回 0=healthy, 1=unhealthy
# ───────────────────────────────────────────────────────

# ① HTTP API 能通吗？（最核心的健康指标）
if ! wget -q -O /dev/null http://127.0.0.1:7788/api/stats 2>/dev/null; then
  exit 1
fi

# ② 进程数是否合理？（多开防御）
NODE_COUNT=$(ps aux 2>/dev/null | grep -E "node.*dist/index" | grep -v grep | wc -l | tr -d ' ')
if [ "$NODE_COUNT" -gt 4 ]; then
  # 日志里打 warning，但不判 unhealthy（容器自愈不了多开，判 unhealthy 只会无限 restart loop）
  # 宿主侧 scripts/up.sh 已经在 docker compose up 之前 kill 残留了
  echo "⚠️ [healthcheck] 容器内 node 进程数异常: $NODE_COUNT（预期 ≤4）" >&2
fi

exit 0
