#!/usr/bin/env bash
# ───────────────────────────────────────────────────────
# New Bot 宿主侧启动脚本 —— 防残留进程 pre-check
#
# 背景：手动跑过 `node dist/index.js` 后容易忘了停，
# 残留进程跟容器内的 bot 绑同一个 QQ AppID，
# 导致同一条群消息被双重处理（重复回复 / 图 + LLM 污染）。
# 这个脚本在 docker compose up 之前先清理。
# ───────────────────────────────────────────────────────
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PROJECT_DIR"

# 读取进程的 cwd。用 lsof -Fn 输出再裁剪首字符，避免路径含空格
# （如 "New Bot"）时 awk '{print $NF}' 只取到 "Bot/server" 而漏判。
proc_cwd() {
  lsof -p "$1" -a -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1
}

# pgrep 用 ERE 正则，分支写成 |（不是 BRE 的 \|，否则永远匹配不到）
BOT_CMD_PATTERN='node.*dist/index|node.*server/main|node.*server.bundle'

echo "🐰 [pre-check] 扫描宿主残留 bot 进程..."

# ── 1. New Bot 主进程残留（最常见的坑） ──
# 匹配：node dist/index.js 且 cwd 是本项目
LEFTOVERS=""
while IFS= read -r pid; do
  [ -z "$pid" ] && continue
  cwd=$(proc_cwd "$pid")
  if [[ "$cwd" == *"Code/New Bot"* || "$cwd" == *"/New Bot"* ]]; then
    cmd=$(ps -p "$pid" -o command= 2>/dev/null | head -c 100)
    LEFTOVERS="${LEFTOVERS}  PID=$pid  cwd=$cwd  cmd=$cmd\n"
  fi
done < <(pgrep -f "$BOT_CMD_PATTERN" || true)

# ── 2. 宿主机直接监听 QQ Bot WebSocket 的进程 ──
# QQ Bot 默认不监听固定端口，但如果用了 ws 反向代理会在 3000-3010
WS_LISTENERS=$(lsof -iTCP -sTCP:LISTEN -n -P 2>/dev/null | grep -E ":(3000|3001|3002|7788)" | grep node || true)

if [ -n "$LEFTOVERS" ]; then
  echo "⚠️  发现宿主残留 bot 进程！这会导致消息重复处理："
  echo -e "$LEFTOVERS"
  echo "🔪 正在 kill..."
  while IFS= read -r pid; do
    [ -z "$pid" ] && continue
    cwd=$(proc_cwd "$pid")
    if [[ "$cwd" == *"Code/New Bot"* || "$cwd" == *"/New Bot"* ]]; then
      kill -9 "$pid" 2>/dev/null && echo "   killed PID $pid" || echo "   (PID $pid already gone)"
    fi
  done < <(pgrep -f "$BOT_CMD_PATTERN" || true)
  sleep 1
else
  echo "✅ 宿主无残留 bot 进程"
fi

if [ -n "$WS_LISTENERS" ]; then
  echo "⚠️  发现宿主有 node 监听可能与 bot 冲突的端口："
  echo "$WS_LISTENERS"
  echo "   （如果不是 New Bot 自己可以忽略）"
fi

# ── 3. 确保旧容器彻底停了再 recreate ──
if docker ps -a --format '{{.Names}}' | grep -qx "newbot"; then
  echo "🔄 停止旧容器..."
  docker compose down 2>/dev/null || true
  sleep 1
fi

# ── 4. 启动 ──
MODE="${1:-up}"  # up = rebuild + up, start = 只启动
if [ "$MODE" == "rebuild" ]; then
  echo "🏗️  docker compose build --no-cache..."
  docker compose build --no-cache
  echo "🚀  docker compose up -d..."
  docker compose up -d
elif [ "$MODE" == "up" ]; then
  echo "🚀  docker compose build && up -d..."
  docker compose build && docker compose up -d
else
  echo "🚀  docker compose up -d..."
  docker compose up -d
fi

sleep 3
echo ""
echo "📊 容器状态："
docker ps --filter name=newbot --format "  {{.Names}}  {{.Status}}"
echo ""
echo "📊 容器内 node 进程（预期 3 个：tini + 主bot + 子bot）："
docker exec newbot sh -c "ps aux | grep node | grep -v grep" 2>/dev/null || echo "  (容器还没 ready)"

echo ""
echo "✅ 启动完成，follow 日志用: docker logs newbot -f"
