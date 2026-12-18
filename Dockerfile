# ============================ 构建阶段 ============================
FROM docker.m.daocloud.io/library/node:22-alpine AS builder

WORKDIR /app

# 先拷 package.json 利用缓存层
COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json

# 安装依赖（包含 devDependencies，构建需要）
# DOCKER_BUILDKIT 环境变量：让 postinstall 在容器里跳过 dsh-shim（vendor 不进上下文）
RUN npm ci --ignore-scripts

# 手动跑一次 dsh-shim 逻辑（vendor 是本地 file: 依赖）
COPY vendor ./vendor
COPY scripts/ensure-dsh-shim.mjs ./scripts/ensure-dsh-shim.mjs
RUN node scripts/ensure-dsh-shim.mjs

# 拷源码
COPY server ./server
COPY client ./client

# 同时编译 server + client（monorepo workspace 脚本）
RUN npm run build

# ============================ 运行阶段 ============================
FROM docker.m.daocloud.io/library/node:22-alpine AS runner

# TTS 需要网络、mem0 需要 sqlite 原生 lib
RUN apk add --no-cache ca-certificates tini python3 make g++ git openssh-client \
    && rm -rf /var/cache/apk/*

ENV NODE_ENV=production \
    PORT=7788

WORKDIR /app

# 只拷生产需要的内容：
COPY --from=builder /app/server/dist    ./server/dist
COPY --from=builder /app/server/scripts ./server/scripts
COPY --from=builder /app/client/dist    ./client/dist

# 安装运行时依赖 —— 根 workspace 里有 mem0ai / better-sqlite3 / @qdrant
# 注意：不能 --ignore-scripts！better-sqlite3 的 postinstall 会下载/编译原生 binding
COPY --from=builder /app/package.json /app/package-lock.json ./
COPY --from=builder /app/server/package.json ./server/package.json
COPY --from=builder /app/client/package.json ./client/package.json
COPY --from=builder /app/vendor ./vendor
COPY scripts/ensure-dsh-shim.mjs ./scripts/ensure-dsh-shim.mjs

RUN npm install --omit=dev \
 && npm rebuild better-sqlite3 \
 && node scripts/ensure-dsh-shim.mjs \
 && npm cache clean --force

# data 目录：记忆/情绪/群配置/媒体库/TTSS 等持久化到宿主机
RUN mkdir -p /app/data

# 健康检查脚本：除了 HTTP API，还检查容器内 node 进程数（防多开）
COPY scripts/healthcheck.sh /app/healthcheck.sh
RUN chmod +x /app/healthcheck.sh

EXPOSE 7788

# tini 让容器内 spawn 的子进程能正常退出、不僵死
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "server/dist/index.js"]
