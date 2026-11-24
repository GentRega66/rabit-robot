# 🐰 Rabbit Robot

一个跑在 **QQ 官方机器人协议** 上的可扩展聊天机器人，自带二次元风 Web 控制台、长期记忆、情绪状态、主动搭话和插件系统。

- 🐧 QQ 群 / 频道机器人（官方 WebSocket 网关）
- 🧠 长期记忆（Mem0 + 本地 SQLite，可整体搬迁）
- 💬 接话判定（关键词必回 + 概率抽样 + 模型拍板，不会句句插话）
- 💗 情绪状态机（按人好感、五档情绪、随时间衰减）
- 🫧 主动搭话（群安静太久时自己开口）
- 👥 群聊管理（群印象、群黑话、昵称/称呼映射、暂停）
- 🧩 插件系统（内置 / 外部插件 / DeepSeek Harness 工具插件）
- 🎨 自绘 SVG 二次元图标 + 粉蓝主题控制台，保存即热重载

---

## 1. 环境要求

| 项目 | 要求 |
| --- | --- |
| Node.js | **20 LTS 及以上**（推荐 20 / 22，Node 24 也可用） |
| npm | 10+ |
| 操作系统 | Windows / macOS / Linux |

> 首次安装会用到 `better-sqlite3`（Mem0 的本地存储）。如果你用的是 Node 24 且本机没有 Python / MSVC，安装脚本可能编译失败，见文末「常见问题」。

---

## 2. 快速开始

### 2.1 准备 QQ 机器人

1. 打开 [QQ 开放平台](https://q.qq.com/)，创建机器人，拿到 **AppID** 和 **AppSecret**。
2. 在「开发设置」里开启需要的权限：
   - 群聊 @ 消息（必须）
   - 接收所有群消息（可选，开启后机器人才能“读懂”别人没 @ 它的聊天）
   - 主动消息（可选，想用「主动搭话」必须开通）
3. 把机器人拉进你的群。

### 2.2 安装与启动

```bash
# 安装依赖
npm install

# 复制一份本地配置（也可以直接跳过，启动后在控制台填）
cp server/config.example.yaml server/config.local.yaml   # Windows: copy server\config.example.yaml server\config.local.yaml

# 同时启动后端 + 前端
npm run dev
```

启动后：

- 控制台：http://localhost:5173
- 后端 API：http://localhost:7788

也可以分开启动：

```bash
npm run dev:server   # 只启动后端
npm run dev:client   # 只启动前端
```

### 2.3 在控制台完成配置

打开 http://localhost:5173 → 左侧「配置」：

| 标签页 | 填什么 |
| --- | --- |
| **运行模式** | 一般选「本地 LLM」；已有 DSH 服务可切「DSH 转发」 |
| **QQ** | AppID、AppSecret；测试环境可开沙盒 |
| **LLM** | 添加 Provider（Base URL、协议、API Key），获取/填写模型，选激活模型 |
| **人设** | 角色名、性格、说话风格、称呼与关系、示例对话 |
| **记忆** | 开启 Mem0，选择 embedding 模型 |
| **互动** | 接话判定（潜水/活跃、概率、必回关键词）、情绪状态机、主动搭话 |
| **内心** | 日记、自我进化草稿、核心记忆 |
| **DSH** | 仅 DSH 转发模式需要 |
| **插件** | 启用内置/外部插件、挂载 DSH 工具插件 |

点「保存」即热重载，不需要重启；QQ 网关会重新连接，日志里出现 `机器人在线 ✨` 就成功了。

---

## 3. 配置文件

配置保存在 `server/config.local.yaml`（已加入 `.gitignore`，不会进仓库）。控制台保存后会写回这个文件。

主要字段：

```yaml
server:
  port: 7788
  host: 0.0.0.0

qq:
  appId: "你的 AppID"
  appSecret: "你的 AppSecret"
  sandbox: false          # 测试环境可开

mode: local               # local | dsh

providers:                # 可配置多个 Provider
  - id: deepseek
    name: DeepSeek
    baseUrl: https://api.deepseek.com
    protocol: openai-chat
    apiKey: sk-xxx
    models:
      - id: deepseek-chat
        name: deepseek-chat

activeLLM:
  providerId: deepseek
  modelId: deepseek-chat

activeEmbedder:           # Mem0 需要；不填会尝试用 activeLLM 同 Provider
  providerId: zhipu
  modelId: embedding-3
  dimension: 2048

persona:                  # 人设，详见控制台「人设」页
  name: 爱弥斯
  ...

mem0:
  enabled: true
  topK: 5
  autoStore: true
  scope: all              # all | user-only | group-only

mood:
  enabled: true

reply:                    # 接话判定（没被 @ 时是否插话）
  mode: diving            # diving=潜水（默认）| active=每条都让模型判断
  probability: 0.08       # 潜水模式下，普通消息进入模型判定的概率
  keywords: []            # 提到这些词必回；人设名字自动生效，无需重复填

proactive:
  enabled: true
  checkIntervalMinutes: 10
  minIdleMinutes: 90
  cooldownMinutes: 180
  awakeStart: 9
  awakeEnd: 23
  probability: 0.25
  maxPerDay: 3

plugins:
  dir: ./plugins
  enable: [echo, help, weather]

dshPlugins:               # DeepSeek Harness 工具插件
  enabled: false
  dir: ./dsh-plugins
  packages: []
```

---

## 4. 功能说明

### 4.1 人设与称呼

- 人设字段包括：姓名、年龄、性别、一句话介绍、性格五维、说话风格（口癖/语气词/禁词）、规则、关系与称呼、背景故事、示例对话。
- **称呼优先级**：人格卡/群配置里写明的称呼（如「老爸」）＞ 群昵称 ＞ 直接叫「你」。
- 群里的昵称只用于**认人**，不影响机器人怎么称呼对方。

### 4.2 群聊管理（群聊页）

- 机器人第一次收到某个群的消息时，会自动建立群配置（名为 `QQ群 xxxxxx`，可点击 ✏️ 改名）。
- **成员昵称**会自动登记（`userId → 昵称`），你也可以手动编辑；旁边还能单独设置**称呼**。
- **群印象 / 群黑话**：每累计 30 条群消息自动用当前模型整理并归档，也可点「立即整理」。
- **暂停**：暂停后该群不再回复（仍会记录消息）。
- 群聊上下文：机器人会保留每个群最近 20 条全部消息，用来理解“别人在聊什么”。

### 4.3 接话判定（什么时候才开口）

机器人在群里**不是每条都接**，判定顺序如下：

1. **被 @ → 必回**
2. 硬跳过：太短、纯表情、纯命令、纯链接
3. **命中必回关键词**（人设名字自动算在内，另可在「互动」页追加如「小爱、艾米」）→ 必回
4. 潜水模式：按概率抽样（默认 **8%**），抽中才进入下一步；活跃模式则每条都进
5. **模型拍板**：只输出 `REPLY` / `SKIP` 一个词（`max_tokens=4`，几乎零成本）

模型 prompt 的默认倾向是「不接」，只有被叫到、被提问、或话题确实相关才回。想让机器人更安静就调低概率，想更活泼就切「活跃」。

### 4.4 长期记忆（Mem0）

- 开启后，机器人会按用户/群隔离地存取记忆，回复时自动召回相关记忆。
- 「记忆」页可查看、语义搜索、按用户/群筛选、分页浏览、删除。
- 数据全部落在 `server/data/mem0/`：`vectors.db` + `vectors_entities.db` + `history.db`，**整个目录拷走即可迁移**。
- 从 DSH / surfcore 迁移旧记忆：`server/scripts/run-migrate.ts` 读取 `memory-card-full.jsonl` 写入 Mem0；导入后把 `agent_id` 改挂到当前群 openid，群聊里才能召回。

### 4.5 情绪与主动搭话

- 每条消息会异步做一次轻量情绪判定，维护「心情 / 压力 / 疲惫」和**按人分开的好感**。
- 五档情绪：日常、低落、生气、撒娇、困倦；长时间没人说话会衰减回基线。
- 主动搭话只在满足条件时触发：白天时段、群安静足够久、距离上次发言超过冷却时间、当天次数未超限。
- 参数都在「配置 → 互动」里。

### 4.6 插件

插件中心（`/plugins`）支持：

- 查看内置插件（`server/src/plugins`）和外部插件（`plugins/`）
- 一键启用 / 停用（热重载）
- 输入 id 添加外部插件

外部插件写法：在 `plugins/<id>/index.js` 导出：

```js
export const plugin = {
  id: 'hello',
  name: 'Hello',
  description: '打个招呼',
  setup(ctx) { ctx.log('info', 'Hello 插件加载完毕'); },
  async onMessage(msg, ctx) {
    if (msg.content === '你好') {
      await ctx.sendReply({
        channelId: msg.channelId,
        content: '你好呀～',
        replyMessageId: msg.id,
      });
      return true;   // 拦截，不再交给 LLM
    }
    return null;     // 不处理，继续后续插件
  },
};
export default plugin;
```

### 4.7 DeepSeek Harness 工具插件

可以把 DSH 市场的 **tool 型插件**挂载给机器人，让模型在聊天中自动调用工具：

1. 到 [DSH 开放插件市场](https://dshopen.org/zh/) 找插件，在本项目里安装：
   ```bash
   npm install <插件包名>
   ```
2. 打开「插件中心」→「DeepSeek Harness 工具插件」→ 添加包名 → 启用。

限制：

- 只支持纯工具插件；依赖 DSH agent / 会话 / 沙箱 / 界面服务的插件会加载失败（页面会显示原因）。
- 工具调用目前只对 `openai-chat` 协议的 Provider 生效。

---

## 5. 控制台页面

| 页面 | 用途 |
| --- | --- |
| **仪表盘** | 运行模式、模型、插件数、今日 @消息、最近日志 |
| **群聊** | 群印象、黑话、昵称/称呼、暂停、自动整理归档 |
| **记忆** | 查看 / 语义搜索 / 分页 / 删除 Mem0 记忆 |
| **内心** | 日记（带锁）、自我进化草稿、核心记忆 |
| **配置** | 运行模式、QQ、模型、识图、人格、记忆、互动、内心、DSH、插件、高级 |
| **插件中心** | 插件启停、添加外部插件、DSH 工具插件、开发指南 |
| **日志** | WebSocket 实时日志、级别过滤、自动滚动 |

> 「今日 @消息」由后端统计并落盘（`server/data/stats.json`），重启不丢、按本地时区跨天归零；只统计群/频道里真正 @ 到她的消息，私聊不计入。

---

## 6. 常见问题

**Q：机器人不回消息？**

- 先确认日志里出现 `机器人在线 ✨`。
- 没被 @ 时是否接话由「接话判定」决定：潜水模式默认只有 8% 概率进入模型判定，命中关键词（人设名字）才必回。
- 想在群里看到所有消息（并理解他人聊天），需在开放平台开启「接收所有消息」。
- 检查该群是否被暂停。

**Q：机器人话太多，几乎每条都接？**

- 「配置 → 互动 → 接话判定」把概率调低（如 3–5%），或确认模式是「潜水」。
- 必回关键词只保留真正的称呼，别把常用词写进去。
- 想彻底安静可以先关掉「主动搭话」，再把概率设为 0（此时只有 @ 和关键词会触发）。

**Q：两台电脑同时跑同一个机器人，回复重复 / 发消息失败？**

- 同一个 AppID 只应运行一个实例，否则会互抢被动回复配额、重复回复。
- 停掉其中一个，或给本地换一个 AppID / 使用沙盒环境。

**Q：主动搭话发不出去，日志报 40034105？**

- 那是「主动消息」权限未开通，属于 QQ 平台权限，不是代码问题。

**Q：Windows 下 `npm install` 报 `EEXIST ... node_modules\@new-bot\...`？**

- 删除 `node_modules/@new-bot` 后重新执行 `npm install`。

**Q：Node 24 安装 `better-sqlite3` 编译失败？**

- 本机缺少 Python / MSVC 时无法本地编译。可改用 Node 20/22，或手动放入官方预编译二进制后重新安装依赖。

**Q：改了配置没生效？**

- 控制台保存会自动热重载；如果只改了 YAML，需重启 `npm run dev`。

---

## 7. Windows 打包（便携版 / 安装包）

```bash
npm run build:portable
```

脚本会自动构建前后端、复制 Node 运行时与生产依赖，产物在 `release/`：

| 产物 | 说明 |
| --- | --- |
| `release/RabbitRobot/` | 便携目录，双击 `start.cmd` 即可运行 |
| `release/RabbitRobot-portable.zip` | 可直接分发的绿色版压缩包 |
| `release/RabbitRobot.iss` | Inno Setup 安装脚本 |
| `release/RabbitRobot-Setup.exe` | 安装包（需要本机装有 Inno Setup 6 才会生成） |

生成安装包：

```bash
winget install --id JRSoftware.InnoSetup -e
npm run build:portable
```

打包版的行为：

- `start-hidden.vbs` / 开始菜单快捷方式会**后台启动**，并自动打开 http://localhost:7788
- 控制台与 API 合并到同一个端口 `7788`，不再需要单独的前端服务
- 配置、日志、记忆、群数据都写入 `%APPDATA%\RabbitRobot`
- 首次启动配置为空，在控制台填好 QQ 与模型后保存即可热重载连接，无需重启
- 停止：开始菜单「Stop Rabbit Robot」或运行目录下的 `stop.cmd`
- 卸载不会删除 `%APPDATA%\RabbitRobot` 里的数据

## 8. 生产部署

```bash
npm run build        # 构建前后端
npm run start        # 启动后端（默认 7788）
```

生产模式下后端会直接托管 `client/dist`，只开一个端口（默认 7788）即可访问控制台，无需再跑 Vite。

- 前端产物在 `client/dist`，也可以交给 Nginx / Caddy 静态托管，并把 `/api` 与 `/ws` 反向代理到后端。
- 内置插件以 TypeScript 文件动态加载，生产环境建议使用 **Node 24**（原生类型剥离），或用 `tsx` 运行后端。
- 后端建议用 PM2 / systemd / launchd / Docker 守护；`plugins/`、`server/data/` 需要持久化。

### 8.1 macOS 常驻（launchd）

```bash
npm run build

cat > ~/Library/LaunchAgents/com.rabbitrobot.server.plist <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.rabbitrobot.server</string>
  <key>ProgramArguments</key><array>
    <string>/usr/local/bin/node</string><string>dist/index.js</string>
  </array>
  <key>WorkingDirectory</key><string>/ABSOLUTE/PATH/New Bot/server</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>StandardOutPath</key><string>/ABSOLUTE/PATH/New Bot/server/logs/launchd.out.log</string>
  <key>StandardErrorPath</key><string>/ABSOLUTE/PATH/New Bot/server/logs/launchd.err.log</string>
</dict></plist>
EOF

launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.rabbitrobot.server.plist
```

- 开机/登录自动启动；进程崩溃（非 0 退出）5 秒后自动拉起。
- `KeepAlive` 用 `SuccessfulExit=false`：页面上点「停止服务」（正常退出 0）**会真正停住**，不会被拉起。
- 改完代码后：`npm run build && launchctl kickstart -k gui/$(id -u)/com.rabbitrobot.server`
- 彻底停止：`launchctl bootout gui/$(id -u)/com.rabbitrobot.server`

### 8.2 公网安全

- 建议只对外暴露前端/控制台入口，后端端口不要直接公网开放。
- 控制台会接触 API Key 与 AppSecret，务必配置访问控制（如反向代理 Basic Auth / 仅内网访问）。

---

## 9. 目录结构

```
rabbit-robot/
├── server/
│   ├── src/
│   │   ├── index.ts            # REST + WebSocket 入口
│   │   ├── engine.ts           # 消息分发核心
│   │   ├── should-reply.ts     # 接话判定（闸门 + LLM REPLY/SKIP）
│   │   ├── qq-client.ts        # QQ 网关 / 发送消息
│   │   ├── qq-adapter.ts       # 事件解析（@、昵称、引用）
│   │   ├── adapters.ts         # 本地 LLM / DSH 适配器
│   │   ├── llm-provider.ts     # 多协议模型调用 + 工具调用
│   │   ├── persona-compiler.ts # 人设 → System Prompt
│   │   ├── mood.ts             # 情绪状态机
│   │   ├── proactive.ts        # 主动搭话
│   │   ├── inner-life.ts       # 日记 / 自我进化 / 核心记忆
│   │   ├── mem0-client.ts      # 长期记忆
│   │   ├── group-store.ts      # 群配置
│   │   ├── group-digest.ts     # 群印象 / 黑话整理
│   │   ├── stats.ts            # 每日统计（@ 次数 / 回复数）
│   │   ├── dsh-bridge.ts       # DSH 工具插件桥接
│   │   ├── plugin-manager.ts   # 插件加载
│   │   └── plugins/            # 内置插件
│   ├── scripts/                # 迁移 / 验证脚本
│   ├── data/                   # 记忆、情绪、群配置、统计（运行时生成）
│   └── config.local.yaml       # 本地配置（不入库）
├── client/
│   └── src/
│       ├── components/NavIcon.tsx  # 自绘 SVG 图标（24×24，35 个）
│       └── pages/                  # 仪表盘/群聊/记忆/内心/配置/插件/日志
├── plugins/                    # 外部插件
├── vendor/dsh-tools-shim/      # DSH 工具定义兼容层
└── README.md
```

---

## 10. 许可

本项目使用 **木兰宽松许可证，第 2 版（Mulan PSL v2）**，详见 [LICENSE](./LICENSE)。

使用前请遵守 QQ 开放平台的相关规范与协议。
