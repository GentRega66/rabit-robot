# 🐰 Rabbit Robot

一个跑在 **QQ 官方机器人协议** 上的可扩展聊天机器人，自带二次元风 Web 控制台、长期记忆、情绪状态、主动搭话、语音回复和插件系统。

当前版本：**0.5.1**（见 [VERSION](./VERSION)）

- 🐧 QQ 群 / 频道机器人（官方 WebSocket 网关）
- 🚀 多机器人启动页（选择 / 新增机器人，各自独立配置与记忆，子机器人默认从 7801 起分配端口；机器人不分主次，默认机器人也可随时启停，停止状态持久化）
- 🤖 AI 人格解析（粘贴整段人设文本，模型提炼成结构化人格，确认后一键覆盖）
- 🌱 **人格自成长模式（emergent）**：极简 system prompt（~300 token），不写死性格/规则，让模型从 Mem0 真实群聊记忆里自然长出人格；与结构化模式共存，可一键切换，支持群级覆盖、Git 同步按模式自动恢复
- 🧠 长期记忆（Mem0 + 本地 SQLite，可整体搬迁；只记用户消息，不把机器人自己的话抽成事实，避免自我强化循环）
- 💬 接话判定（关键词必回 + 概率抽样 + 模型拍板，不会句句插话）
- 💗 情绪状态机（按人好感、五档情绪、随时间衰减；只有被 @ / 叫到名字的针对性情绪才推动数值，普通聊天不影响，同会话事件冷却）
- 🫧 主动搭话（群安静太久时自己开口）
- 👥 群聊管理（群印象、群黑话、昵称/称呼映射、暂停）
- 🖼 识图 + 表情包素材库（视觉模型转述或图片直传，自动收集群里的图；六分类 subtype 识别表情包/梗图/插画/照片/截图，只收表情包）
- 🏷 **表情包标签体系**：固定词表（日常使用 10 + 情绪表达 16 个标签），入库自动打标、发送时按概率+标签选图（匹配对话标签 → 从对应标签池挑图），管理页支持分类/标签筛选、智能标注、重新识别、一键去重（含修复/孤儿清理）、清理未标注
- 🔊 语音回复（MiMo 声音复刻 / Fish Audio 持久音色，Edge TTS 免费兜底）
- 📚 知识库（文档切片、标签/别名、向量与关键词混合召回）
- ⏰ 定时任务（聊天里建提醒，到点主动发到群里或私聊）
- 📊 Token 用量（按 Provider、模型、用途分开统计，互不混算）
- 🔄 私有仓库同步（数据 push / pull 到自己的 Gitee / Git 仓库；Docker 镜像内已装 git + openssh，挂载宿主机 SSH Key 即可使用）
- 🧩 插件系统（内置 / 外部插件 / DeepSeek Harness 工具插件；`@机器人 help/菜单` 弹出动态功能列表）
- 😈 地狱笑话插件（模型现编黑色幽默，也能听懂群友的地狱梗）
- 🍚 今天吃什么插件（严格触发词：必须是纯问句短句如「吃啥」「中午吃什么」，不会误触长篇讨论）
- ✦ AI 知识库（自然语言描述让模型整理成草稿，或导入 Excel / Word / Markdown / txt 文件自动解析成多条草稿，用户拍板后才入库）
- 📜 记忆库真分页（后端直接 SQLite LIMIT/OFFSET，支持新→旧 / 旧→新排序、antd 风格页码窗口 + 快速跳页）
- 🔁 群聊复读附和（不同人连着说同一句话时，直接跟上复读，不挨个生成回复）
- 🐳 Docker 部署（多阶段构建，镜像内置 git + openssh + better-sqlite3 预编译，配置 / 数据全部挂载持久化；支持 SSH 密钥挂载做 Git 同步）
- 🎨 Ant Design 组件库控制台：低调鸢尾紫主题 + 二次元吉祥物点缀、分组侧边导航、统一反馈与文字层级，保存即热重载
- 🚨 人格自成长保护：自我边界段防角色名昵称漂移（如群友叫"春困"不会让机器人说自己困）、禁止编造生理状态（困/累/饿/想睡觉）
- 🛡 消息队列刷屏修复：按会话串行处理、多条消息自动合并为单条上下文，消息密集时不再刷屏、也减少 LLM 调用次数
- 🤝 **跨 Engine 群事件去重**：多机器人（如爱弥斯 + 氖喵）同时监听同一群时，plugin 响应 / 复读附和 / 正常 LLM 回复三条管线全部原子锁文件协调；被 `@` 时保留各自回复
- 🎨 **AI 生图插件（image-gen）**：LLM 做意图判断 + prompt 优化（自动翻英文、补风格/画质词）、二进制直传 QQ 群、强制 safe 关键词防 NSFW；无 provider / API 失败静默降级，不泄漏内部配置
- 🖼 **表情包二进制直传 + 素材库备份加固**：QQ 网关不接受 multipart 富媒体，统一改成 base64 JSON `file_data`；素材库 `backupLocal()` 去掉永远 false 的 `publicBaseUrl` 条件，老素材首次使用自动补备份
- 🛡 **Docker 三重防残留**：宿主 `scripts/up.sh`（`docker compose up` 前自动 kill 残留 node 进程）+ 容器 `healthcheck.sh`（监控 node 进程数）+ compose healthcheck 换自定义脚本
- 🎯 **回复不再拆段连发**：不管 structured 还是 emergent，一条回复就是一条消息，不会被短标点拆成两条看起来像重复
- 😴 情绪状态机疲惫系数下调：衰减半衰期 4h→2h，困倦门槛 70→85，默认基线 15→5，夜活跃群里不再频繁"困"
- 🔒 **跨进程去重加固**：锁文件从 read-check-write 改为 `fs.openSync('wx')` 原子创建（O_EXCL），彻底消除 TOCTOU 竞态；回复锁窗口 30s + 发送层内容锁 60s + `msg_seq` 全局自增，覆盖同句重复、语音 40054005 重发、提醒刷屏等四条重复根因
- 🌊 **接话闸门概率真正生效**：修复外向性 factor 读不到导致概率恒为配置值的问题，闸门命中/跳过全程打印 `p_raw / ext / factor / p_final` 轨迹，潜水机器人不再"每句必回"
- ⏱ **判定超时保护**：接话判定（只输出 REPLY/SKIP 一个词）加 15s 超时，推理模型偶发长时间"思考"时自动跳过，消息队列不再堆积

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
| **QQ 凭据** | AppID、AppSecret；测试环境可开沙盒 |
| **模型设置** | 添加 Provider（Base URL、协议、API Key），获取/填写模型，选激活模型 |
| **Embedding** | 记忆/知识库使用的向量模型；不配则知识库降级关键词检索 |
| **识图** | 视觉模型：`caption` 先转述再发，或 `native` 原图直传主模型 |
| **语音回复** | TTS 引擎（MiMo / Fish Audio）、触发概率、音色/音调/语速、参考音频上传与试听 |
| **媒体能力** | 表情包收集/复用、每日上限、公网地址与对象存储 |
| **人格** | 角色名、性格、说话风格、称呼与关系、示例对话 |
| **记忆** | 开启 Mem0，选择 embedding 模型 |
| **互动** | 接话判定（潜水/活跃、概率、必回关键词）、情绪状态机、主动搭话 |
| **内心** | 日记、自我进化草稿、核心记忆 |
| **DSH 转发** | 仅 DSH 转发模式需要 |
| **插件** | 启用内置/外部插件、挂载 DSH 工具插件 |
| **同步仓库** | 配置远程仓库、分支、Token、自动 push 间隔 |
| **高级** | 监听端口等 |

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
  sandbox: false

mode: local               # local | dsh

providers:                # 可配置多个 Provider
  - id: deepseek
    name: DeepSeek
    baseUrl: https://api.deepseek.com
    protocol: openai-chat    # openai-chat | openai-response | anthropic-messages | gemini-generate
    apiKey: sk-xxx
    models:
      - id: deepseek-chat
        name: deepseek-chat

activeLLM:
  providerId: deepseek
  modelId: deepseek-chat

activeEmbedder:           # 记忆 / 知识库向量；不填则知识库降级关键词
  providerId: zhipu
  modelId: embedding-3
  dimension: 2048

persona:                  # 人设，完整字段见控制台「人格」页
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
  probability: 0.08
  keywords: []            # 提到这些词必回；人设名字自动生效

proactive:
  enabled: true
  checkIntervalMinutes: 10
  minIdleMinutes: 90
  cooldownMinutes: 180
  awakeStart: 9
  awakeEnd: 23
  probability: 0.25
  maxPerDay: 3

vision:                   # 识图（视觉 token 较贵，默认关闭）
  enabled: false
  mode: caption           # caption=先转述 | native=原图直传主模型
  providerId: ""
  modelId: ""
  maxImages: 1
  prompt: "详细描述这张图片（中文）……"

tts:                      # 语音回复
  enabled: true
  engine: mimo            # mimo | fish
  probability: 0.3        # 被叫时转语音的概率
  maxPerDay: 20
  maxChars: 100           # 超过多少字只发文字
  edge:                   # 免费兜底
    voice: zh-CN-XiaoxiaoNeural
    rate: "+0%"
    pitch: "+0Hz"
    volume: "+0%"
  provider:               # 从「模型设置」的 Provider 里选；留空走 Edge
    providerId: ""
    modelId: ""
    voice: mimo_default
    style: ""
    sampleFile: ""
  fish:                   # engine=fish 时使用
    apiKey: ""
    voiceId: ""
    model: s2.1-pro-free

media:                    # 表情包 / 图片
  enabled: true
  stickers: true
  maxPerDay: 6
  librarySize: 200
  urlTtlHours: 24
  publicBaseUrl: ""       # 配置后图片下载到本地，通过 /media 暴露
  maxPerReply: 1
  storage:
    type: local           # local | s3 | oss

knowledge:
  enabled: true
  topK: 4
  maxChars: 600

inner:
  enabled: true
  diary: true
  evolution: true
  coreMemory: true
  subconscious: true
  modelId: ""             # 留空 = 跟主模型
  maxCoreMemories: 200

dsh:
  endpoint: ""
  secret: ""

plugins:
  dir: ./plugins
  enable: [echo, help, weather]

dshPlugins:               # DeepSeek Harness 工具插件
  enabled: false
  dir: ./dsh-plugins
  packages: []

sync:                     # 私有仓库同步（数据备份）
  enabled: false
  remote: git@gitee.com:you/your-private-repo.git
  branch: main
  token: ""               # HTTPS 远端使用
  autoPush: false
  pushIntervalMinutes: 60
```

---

## 4. 功能说明

### 4.1 人格与称呼

支持两种人格模式，**一键切换**：

| 模式 | 特点 | 适用场景 |
| --- | --- | --- |
| **结构化（structured）** | 五维分数表 + 性格特质 + 禁词/口头禅 + 行为规则 + few-shot。system prompt ~1500-2000 token | 想给机器人精确定义性格、语气、禁忌；对行为一致性要求高 |
| **自成长（emergent）** | 极简 system prompt（~300 token）：只有名字、群里人眼中的形象、关系、原生特征认领、语气感、自我边界。让人格从 Mem0 真实群聊记忆里自然长出 | 觉得规则太多像角色扮演、想让机器人有自己的"脾气"和"瑕疵"、用 Gemini 等天生就有小毛病的模型 |

两种模式都走同一个 `compilePersonaSystemPrompt()` 分发入口，安全红线（自伤/危机熔断）两个模式共用。emergent 模式额外的自我边界段会自动注入：防止把别人的昵称当成自己的状态、防止编造生理感受（困/累/饿/想睡觉）。

**人格编译器安全**：emergent 模式下 Mem0 只存用户消息，不再把机器人自己的话抽成事实（否则"我有点困"会被固化成永久特质）。

- 人设字段包括：姓名、年龄、性别、一句话介绍、性格五维、说话风格（口癖/语气词/禁词）、规则、关系与称呼、背景故事、示例对话。
- **AI 人格解析**：在「人格」页把一整份人设文本（设定集、角色卡、群友写的长文都行）粘进去，点「AI 解析」，模型会提炼成上述结构化字段；预览确认后一键覆盖当前人格，不想用可以「放弃」。
- **群级人格覆盖**：每个群可以独立配置结构化人格或 emergent 人格，群聊里按当前群 profile 热加载。
- 切换 emergent 模式时建议同时清理旧的 Mem0 记忆和 core-memory——旧记忆是 structured 模式下的产物，留着反而干扰 emergent 模式长出来的人格。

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
5. **模型拍板**：只输出 `REPLY` / `SKIP` 一个词（`max_tokens=4`，几乎零成本），带 **15s 超时**保护——推理模型偶发长时间"思考"时按 `SKIP` 处理，不阻塞队列

抽样概率会再乘一个**外向性系数**（`0.5 + extroversion × 0.125`，人格卡 `extroversion` 默认 5 → 系数 1.125），配置值 × 系数才是最终概率；日志会打印 `p_raw / ext / factor / p_final` 完整轨迹，方便核对为什么某条被接/被跳过。

模型 prompt 的默认倾向是「不接」，只有被叫到、被提问、或话题确实相关才回。想让机器人更安静就调低概率，想更活泼就切「活跃」。

**复读附和**：如果上一条是别人说的（90 秒内），且和当前消息几乎一样（忽略标点、空格、表情），机器人会直接把上一句原样复读，而不是挨个生成正经回复。同一波复读只跟一次，45 秒内不会重复跟；图片消息（含识图描述）不参与判定。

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

内置插件：

| id | 说明 |
| --- | --- |
| `echo` | 调试用，`echo <文字>` 原样返回 |
| `help` | 帮助菜单：输入 `help / 菜单 / 帮助 / 功能` 或 **@机器人 菜单**，弹出动态功能列表（插件 + 内建功能） |
| `weather` | 天气查询 |
| `hell-joke` | 地狱笑话：可按要求现编黑色幽默（调用模型生成，不消耗固定段子库），也能识别群友的地狱梗并点出笑点；允许历史人物/经典地狱梗，禁止针对群成员、近期真实灾难、色情与未成年人 |
| `what-to-eat` | 今天吃什么：严格触发词（必须是纯问句短句如「吃啥」「中午吃什么」），从内置菜单里随机抽三热、一凉、一汤 |

插件除了 `onMessage` 拦截消息，还可以：

- `systemPrompt`：可选字符串。插件启用后追加到系统提示词，适合「只想给模型加规则 / 加能力、不需要拦截消息」的插件（`hell-joke` 就用它来实现「听懂梗」）。
- `ctx.complete(prompt, opts)`：可选，直接调用当前激活的大模型（主 Provider 失败自动切备用），用于插件自己生成内容。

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

### 4.7 识图与表情包素材

- **识图**默认关闭。`caption` 模式先用视觉模型把图片转成文字描述，再交给主模型；`native` 模式把原图直接发给支持多模态的主模型，识别更准，但要求主模型是 `openai-chat` 协议。
- **媒体能力**开启后，机器人会收集群里出现过的图片/表情包；需要发图时由模型自己判断，并通过 `[sticker:ID]` 标记发出。
- 素材库有每日发送上限和容量上限，避免刷屏；QQ 图片链接会过期，配置 `media.publicBaseUrl` 后会把图片下载到本地，通过 `/media` 长期托管。
- 支持本地 / S3 / OSS 三种存储配置。识图关闭时，表情包仍可收集，但缺少语义描述，匹配效果会差一些。

### 4.8 语音回复（TTS）

语音引擎二选一：

| 引擎 | 特点 |
| --- | --- |
| **MiMo** | 从「模型设置」里选 Provider 和 TTS 模型；`mimo-v2.5-tts-voiceclone` 支持上传 10–30 秒参考音频做声音复刻，样本只上传一次，之后每次合成自动携带 |
| **Fish Audio** | 在 Fish Audio 侧克隆好音色，这里只填 API Key 和音色 ID（`reference_id`），请求只传 ID，不重传音频 |

- 两者都不可用时自动回退 **Edge TTS**（免费、无需 Key）。
- 触发条件：被 @、私聊、或群里叫到人设名字/关键词；默认 30% 概率。对方明确说「发语音 / 用语音说 / 说给我听」时会跳过概率直接发。
- 语音合成成功时**只发语音，不再重复发文字**；合成或发送失败才回退文字。超过 `maxChars` 的回复直接发文字，避免语音只念一半。
- 配置页支持音色、语速、音调、音量、风格提示，以及「试听」；MiMo 参考音频也在同一页上传和试听。
- 群里发语音需要 QQ 群富媒体上传权限；失败时日志会出现 `[tts]` / `[QQ] 语音发送失败`，不影响正常文字回复。

### 4.9 知识库

- 「知识库」页可以新增、编辑、删除文档，按标签管理，并维护实体别名。
- 文档会自动切片；配置了 Embedding 模型时用向量检索，否则自动降级为关键词检索。
- 回复时按群话题和消息里的实体召回相关片段，注入条数 / 单片段长度由 `knowledge.topK`、`knowledge.maxChars` 控制。
- 检索会对「整句字面命中」额外加权（忽略空白与标点），避免「1000-7」「阿乌拉自刎」这类短梗被无关长文靠向量相似度挤掉。
- 知识库使用 SQLite WAL；每次增删改后自动 checkpoint，容器重建 / 异常退出不会丢最近的写入。
- **AI 生成 & 文件导入**：右侧「新增文档」卡片顶部有「✦ AI 帮我写」和「⬆ 导入文件」两个入口——前者用自然语言描述（例如「整理一份明日方舟 W 的百科」）让模型生成结构化草稿；后者支持 `.xlsx / .xls / .docx / .md / .txt / .csv`（单文件 20MB），后端自动解析 + 分段调模型，返回 1~N 条草稿逐条确认。两条路径都**只返回草稿不自动入库**，用户拍板后才切片向量化。
- 页面支持按标签、语义搜索，并显示当前是向量模式还是关键词模式。

### 4.10 定时任务

- 可以在聊天里让机器人建提醒，也可以在「定时任务」页手动创建。
- 支持一次性、每天、工作日、周末重复；目标可以是当前群、指定群或私聊用户。
- 到点由后端调度主动发送，页面上可以启停、删除、立即测试。
- 群里的主动消息需要 QQ 开放平台的「主动消息」权限，否则会返回权限错误。

### 4.11 Token 用量

- 新增「用量」页，按 **Provider + 模型 + 用途** 分桶统计，不同模型即使同名也不会合并。
- 用途分为：对话、识图、向量、语音。语音按字符单独统计；MiMo 如果返回 usage，也会记在该模型下。
- 支持今日 / 近 7 天 / 近 30 天 / 全部，展示总量、输入/输出、请求次数、每日趋势和每个模型的明细。
- 上游没有返回 usage 的调用会标记「未返回」，不会用字数估算 Token。
- 数据落在 `server/data/usage.json`，重启不丢；统计从 0.2.0 开始记录，历史调用不会补记。

### 4.12 私有仓库同步

- 「配置 → 同步仓库」可以配置 Gitee / Git 远程地址、分支和 Token，把群配置、记忆等数据 push 到自己的私有仓库，也可以 pull 回来。
- 支持手动 push / pull 和定时自动 push；Token 在界面和日志里都会打码。
- `server/config.local.yaml` 含密钥，默认不会提交；`server/data/` 默认被忽略，同步前请确认仓库是私有的。

### 4.13 DeepSeek Harness 工具插件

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

控制台基于 Ant Design 搭建，左侧为**分组侧边导航**（概览 / 机器人 / 对话与记忆 / 人格与成长 / 系统），页面组件、反馈提示、文字层级统一由 AntD 与主题令牌控制。

| 页面 | 用途 |
| --- | --- |
| **启动页** | 列出所有机器人：启动 / 停止 / 打开管理界面 / 新增机器人；子机器人直接进入自己的管理界面，不显示启动页 |
| **仪表盘** | 运行模式、模型、插件数、今日 @消息、最近日志 |
| **机器人** | 多机器人管理：查看端口、AppID、运行状态，新增 / 启动 / 停止 / 删除 |
| **用量** | Token 用量、每日趋势、按 Provider / 模型 / 用途分项统计 |
| **聊天管理** | 群印象、黑话、昵称/称呼、暂停、自动整理归档 |
| **记忆管理** | 查看 / 语义搜索 / 分页 / 删除 Mem0 记忆 |
| **知识库** | 文档增删改、标签/别名、向量或关键词检索 |
| **定时任务** | 创建、启停、测试一次性/重复提醒 |
| **内心** | 日记（带锁）、自我进化草稿、核心记忆 |
| **配置** | 运行模式、凭据、模型、Embedding、识图、语音、媒体、人格、记忆、互动、内心、DSH、插件、同步、高级 |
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

**Q：语音回复发不出来，只有文字？**

- 先看「配置 → 语音回复」是否开启；MiMo 复刻要选 `voiceclone` 模型并上传参考音频，Fish Audio 要填 Key 和音色 ID。
- 语音只在被 @、私聊或叫到关键词时触发；默认 30% 概率，明确说「用语音说」会直接发。每日条数超限也会停。
- 群里发语音需要 QQ 群富媒体上传权限；失败时日志会有 `[tts]` 或 `[QQ] 语音发送失败`，会自动回退文字。

**Q：用量页没有数据？**

- 统计从 0.2.0 开始记录，之前的调用不会补记；换到「全部」再刷新看看。
- 上游没有返回 `usage` 时，页面会标「未返回」，不会用字数估算 Token。
- 语音合成按字符单独统计；MiMo 返回 usage 时才会显示对应的 Token。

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

### 8.1 Docker 部署

仓库自带 `Dockerfile`（多阶段构建）和 `docker-compose.yml`。推荐用 [scripts/up.sh](./scripts/up.sh) 启动——它会在 `docker compose up` 前自动 kill 宿主残留的 `node dist/index.js`（四次 session 三次踩这个坑）：

```bash
bash scripts/up.sh           # 日常：build + up（自动 pre-check + 停旧容器）
bash scripts/up.sh rebuild   # 彻底：--no-cache rebuild + up
bash scripts/up.sh start     # 只 up，不 rebuild

docker compose logs -f       # 看日志
docker compose restart       # 改完 config.local.yaml 后重启
docker compose down          # 停止（数据保留在宿主机）
```

访问 `http://localhost:7788/`。默认映射：

| 宿主机 | 容器 | 用途 |
| --- | --- | --- |
| `7788` | `7788` | 管理面板 / API / WebSocket |
| `7801-7820` | `7801-7820` | 多机器人子进程 |

持久化挂载：

| 宿主机 | 容器 | 说明 |
| --- | --- | --- |
| `./config.local.yaml` | `/app/config.local.yaml` | 主配置（进程 cwd） |
| `./server/config.local.yaml` | `/app/server/config.local.yaml` | 备用路径，方便排查 |
| `./server/data` | `/app/data` | 记忆 / 情绪 / 群配置 / 知识库 / 媒体库 |
| `./server/bots` | `/app/server/bots` | 每个子机器人的配置与数据（含密钥，已 gitignore） |

容器启动时会先等端口可用，`/app/healthcheck.sh` 除了检查 `/api/stats` 能通，还会监控容器内 node 进程数（>4 时 warn，防异常多开）；镜像内已为 `better-sqlite3` 重新编译原生绑定。

### 8.2 macOS 常驻（launchd）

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

### 8.3 公网安全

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
│   │   ├── llm-provider.ts     # 多协议模型调用 + usage 采集 + 工具调用
│   │   ├── tts.ts              # 语音合成（MiMo / Fish / Edge）
│   │   ├── usage.ts            # Token 用量统计
│   │   ├── vision.ts           # 识图（转述 / 原图直传）
│   │   ├── media-library.ts    # 表情包 / 图片素材库
│   │   ├── knowledge.ts        # 知识库切片与召回
│   │   ├── reminders.ts        # 定时任务调度
│   │   ├── sync.ts             # 私有仓库 push / pull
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
│   ├── data/                   # 记忆、情绪、群配置、统计、用量（运行时生成）
│   └── config.local.yaml       # 本地配置（不入库）
├── client/
│   └── src/
│       ├── App.tsx                  # AppShell：AntD Layout + 分组侧边菜单
│       ├── theme.ts                 # AntD 主题（低调鸢尾紫 + 二次元点缀色）
│       ├── components/
│       │   ├── NavIcon.tsx          # 自绘 SVG 图标（吉祥物/心形点缀，24×24）
│       │   └── PageHeader.tsx       # 全站统一页面标题组件
│       └── pages/                   # 仪表盘/机器人/用量/群聊/记忆/知识库/定时/内心/配置/插件/日志/表情包库
├── plugins/                    # 外部插件
├── vendor/dsh-tools-shim/      # DSH 工具定义兼容层
├── VERSION                     # 当前版本号
└── README.md
```

---

## 10. 版本

当前版本 **0.5.1**，版本号记录在根目录 [VERSION](./VERSION)。

| 版本 | 日期 | 主要内容 |
| --- | --- | --- |
| 0.5.1 | 2026-12-21 | 表情包标签体系（26 个固定标签 + 自动打标 + 按标签选图发送）、识图六分类 subtype 优化 + 重新识别、表情包库丢失修复（localFile 悬空/容量淘汰不一致/跨进程写竞争/共享文件误删/dedup 按 hash 修复）、dedup 清孤儿文件、清理未标注、情绪状态机事件驱动（仅被针对才变化 + 冷却）、多机器人不分主次（可随时启停 + 状态持久化）、QQ @ 改用官方 is_you + 去重锁精确到单条消息、AI 生图正则 g 标志修复、up.sh 残留进程检测修复 |
| 0.5.0 | 2026-12-18 | 前端 Ant Design 化重构：全面接入 antd + @ant-design/icons，统一组件/尺寸/文字层级；分组侧边导航重构信息架构；message/Modal 替代原生 alert/confirm/prompt；低调鸢尾紫主题 + 二次元吉祥物点缀；克制进入/悬停动画 |
| 0.4.3 | 2026-12-18 | AI 生图插件（LLM 意图判断 + prompt 优化 + safe 关键词）、表情包二进制直传 QQ（base64 JSON file_data，multipart 被 QQ 网关拒）、素材库 backupLocal 去掉永远 false 的 publicBaseUrl 条件 + ensureLocalBuffer 老素材自动补备份、replyGate 外向性 factor 双路径兼容（extroversion 从顶层读）、should-reply-llm 15s 超时 + SKIP、插件 dispatch 锁顺序修正（先 dispatch 后 tryAcquire，防普通聊天消息白占锁窗口）、群聊 sendImageBuffer 必须传 groupOpenid（channelId 在群里是空字符串）、Docker 三重防残留（scripts/up.sh + healthcheck.sh + compose 自定义 healthcheck） |
| 0.4.2 | 2026-12-17 | 跨进程去重加固（原子锁文件 + 30s 回复锁 + 60s 发送内容锁 + msg_seq 全局自增）、QQ 群消息 raw.id 复用修复、提醒三层去重、工具协议泄漏拦截、接话闸门外向性 factor 修复与轨迹日志、判定 15s 超时保护、代码可读性增强 |
| 0.4.1 | 2026-12-14 | 跨 Engine 群事件去重、游戏知识库 25 篇、回复不再拆段、情绪疲惫系数下调 |
| 0.4.0 | 2026-12-14 | 人格自成长模式（emergent）：极简 prompt 让模型从记忆里自然长出人格，与结构化共存；自我边界防昵称漂移；Mem0 不再存机器人自己的话；Docker 内置 git+openssh；帮助菜单动态化；what-to-eat 严格触发词；子机器人消息队列刷屏修复；群级 emergentPersona 覆盖；Git 同步按模式恢复 |
| 0.3.0 | 2026-12-04 | Token 优化：transcript/群块/内心 recall 三处硬编码改成可配置 + 总长度截断；配置页新增「性能/Token」Tab 可视化调整；主动搭话 prompt 同步兜底 |
| 0.2.3 | 2026-12-04 | AI 知识库生成与文件导入、记忆库真分页/排序/翻页、别名确认/忽略前端修复、config.local.yaml 里 hell-joke/what-to-eat 启用 |
| 0.2.2 | 2026-12-02 | 群聊复读附和、今天吃什么插件、别名确认/忽略修复、图片不参与复读 |
| 0.2.1 | 2026-12-02 | 多机器人启动页与机器人管理、AI 人格解析、地狱笑话插件、知识库检索与 WAL 落盘加固、LLM 备用模型兜底、Docker 部署 |
| 0.2.0 | 2026-11-26 | 语音回复（MiMo 复刻 / Fish Audio / Edge 兜底）、Token 用量页、识图与表情包素材库、知识库、定时任务、私有仓库同步、配置页分组优化 |
| 0.1.0 | 2026-11-24 | 首个公开版本：QQ 机器人、Mem0 记忆、情绪/主动搭话、群聊管理、插件系统、Web 控制台 |

### 0.3.0 简述

- **Token 预算可控**：群聊历史（`reply.transcript.maxLines` / `lineMaxChars`）、群资料块（`group.maxBlockChars`）、内心 recall（`inner.coreMemoryTopK` / `inner.recallMaxChars`）从硬编码改为可配置，并加了总长度截断（超限从尾部切，优先保留核心记忆）。
- **控制台新增「性能/Token」Tab**：可视化调整上述参数，带范围校验与大致 token 估算，保存即生效、不用重启。
- **主动搭话同步兜底**：`buildProactivePrompt` 里的群块也按 `maxBlockChars` 截断。
- 默认值与旧行为一致（仅 inner recall 首次有了 1500 字硬上限），升级后表现不会突然变样。

各版本的详细更新说明（含升级说明）见 [RELEASE_NOTES.md](./RELEASE_NOTES.md)，更早的细节见 Git 提交历史。

## 11. 许可

本项目使用 **木兰宽松许可证，第 2 版（Mulan PSL v2）**，详见 [LICENSE](./LICENSE)。

使用前请遵守 QQ 开放平台的相关规范与协议。
