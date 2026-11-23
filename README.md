# 🌸 New Bot

基于 **QQ Agent 官方机器人协议** 的可扩展 QQ 机器人，支持：

- 🐧 底层走 QQ 官方机器人网关（`@qq-guild-sdk` WebSocket + REST）
- 🏠 **本地模式**：直接调用 LLM API，消耗本机 Token
- 🌐 **DSH 转发模式**：只把消息 POST 到 DSH 侧 Webhook，由 DSH 负责回复（Token 走 DSH）
- 🧩 插件扩展：内置插件 + 外部目录动态加载
- 🎐 奶油粉蓝二次元风控制台（React + Tailwind），实时日志、热重载配置

## 📁 目录结构

```
new-bot/
├── server/                  # Node.js 后端：QQ 协议 + 适配器 + 插件 + API
│   ├── src/
│   │   ├── index.ts         # 入口（REST + WS）
│   │   ├── engine.ts        # 核心引擎
│   │   ├── qq-adapter.ts    # QQ 官方协议封装
│   │   ├── adapters.ts      # Local LLM / DSH 转发
│   │   ├── plugin-manager.ts# 插件加载 / 分发
│   │   ├── plugins/         # 内置插件（echo / help / weather）
│   │   └── …
│   └── config.example.yaml
├── client/                  # React 前端控制台
│   └── src/pages/           # Dashboard / Config / Plugins / Logs
└── plugins/                 # ← 放你自己的外部插件
```

## 🚀 快速开始

```bash
# 1. 安装依赖
npm install

# 2. 复制示例配置
cp server/config.example.yaml server/config.local.yaml
# 然后编辑：填入 QQ AppID / AppSecret、选择模式、填模型 Key

# 3. 同时启动前后端（开发模式）
npm run dev

# 或分别启动
npm run dev:server      # 后端 http://localhost:7788
npm run dev:client      # 前端 http://localhost:5173
```

打开 http://localhost:5173 → 配置 → 保存，机器人就会连接 QQ 网关啦 ✨

## 🧩 写一个插件

在 `plugins/<你的id>/index.js`：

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
        content: '你好呀～ (｡•̀ᴗ-)✧',
        replyMessageId: msg.id,
      });
      return true;            // true = 拦截，不再交给 LLM
    }
    return null;               // null = 继续下一个插件/默认适配器
  },
};
export default plugin;
```

然后到控制台 **配置 → 插件 → + 添加**，输入 `hello` 保存即可，会热重载 🎐

## 🎐 两种运行模式

| 模式 | 谁回复 | 消耗谁的 Token | 适合场景 |
| --- | --- | --- | --- |
| **local** | 本机 LLM API | 本机 API Key | 单机部署、快速验证 |
| **dsh** | DSH 侧 Webhook | DSH 自己配置的 Key | 统一后端、多机器人集群 |

DSH 返回结构：`{ "content": "回复内容" }`，New Bot 会自动转发到群。

## 🎨 控制台

- **仪表盘**：运行模式、模型、插件数、今日消息、最近日志
- **配置**：QQ 凭据 / 模式 / LLM / DSH / 插件，**保存即热重载**
- **插件**：内置插件一览 + 开发指南
- **日志**：WebSocket 实时日志，支持级别过滤、自动滚动

## 📝 提示

- QQ 官方机器人分「频道机器人」和「群机器人」两套权限。本项目走的是 **频道机器人**（官方协议 `@qq-guild-sdk`），`on('at_message_create')` 监听 @机器人 的消息。
- 如果你开通的是 **QQ 群聊** 权限，需要在 `qq-adapter.ts` 里补充对应事件（群聊 API 与频道 API 不同）。
- 生产部署：把 `server` 用 `npm run build` 编译，`plugins/` 目录一起打包，用 PM2 / Docker 拉起即可。
