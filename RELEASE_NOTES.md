# Rabbit Robot 发布说明

本文件记录各版本的**完整**更新说明（新 → 旧），README 只保留版本表与当版简述。

---

## v0.5.1（2026-12-21）

这个版本的核心是**表情包体系重做**（标签化 + 按标签选图发送 + 识图分类优化 + 素材库丢失修复），另外附带情绪状态机事件化、多机器人不分主次、QQ @ 判定修复等一批稳定性改进。

### 一、表情包标签体系（0f3cddc / f2409ca）

- **旧逻辑为什么从不发表情包**：概率命中后用消息文本和素材的 150 字冗长 `description + tags` 做 bi-gram 相似度匹配（阈值 0.12），素材 `tags` 全空 → 候选永远为空 → 模型永远拿不到候选 → 概率拉到 0.7 也从未发过表情包（日志 `已发送表情包` = 0，`useCount` 全 0）。
- 新增 `server/src/sticker-tags.ts` 固定词表（两级 26 个标签）：
  - **日常使用**（10）：日常 / 打招呼 / 收到 / 疑问 / 围观 / 敷衍 / 感谢 / 加油 / 安慰 / 晚安
  - **情绪表达**（16）：开心 / 难过 / 悲伤 / 生气 / 惊讶 / 害羞 / 无语 / 得意 / 委屈 / 犯贱 / 疲惫 / 思考 / 害怕 / 嫌弃 / 期待 / 撒娇
  - 每个标签带触发关键词；`matchStickerTags()` 从对话文本匹配标签（ASCII 关键词大小写不敏感），`normalizeStickerTags()` 过滤 LLM 返回的标签（只留词表内、去重、最多 3 个）
- 识图（`vision.ts`）输出新增 `tags`（从词表选 1-3 个）并把 `desc` 压到 ≤30 字，新入库表情包自动带标签
- 新增 `server/src/sticker-tagger.ts` + `POST /api/media-library/retag`：用激活 LLM 批量（10 条/批）给已有表情包打标签 + 重写短描述；支持 `providerId/modelId` 指定模型（activeLLM 不可用时可用备用模型）
- **发送逻辑**：回复生成后按 `stickerProbability` 掷骰 → 用「用户消息 + 回复文本」匹配标签 → `pickByTag()` 从对应标签池挑图（优先 `useCount` 最少、同分随机）→ 自动在正文末尾附 `[sticker:id]`；没有匹配标签则回落「日常」池；模型也可自己写 `[sticker:标签]`（engine 支持中文标签解析）。`sendImages` 不再传 `replyMessageId`（同一 replyMessageId 二次回复会被 QQ 40054005 去重，与 image-gen 保持一致）
- 管理页「表情包库」：分类筛选（全部/日常使用/情绪表达/图片/未标注）+ 标签筛选 + 搜索、卡片与预览只显示标签与简短描述、编辑/新增改为分组标签多选、统计行显示「共 N 张 · 表情包 X · 图片 Y · 已标注 M · 未标注 K」

### 二、识图分类优化 + 重新识别（53c34ca）

- 旧 prompt 让视觉模型在 `sticker / image` 二选一，实测误判严重：游戏商店/购买体力弹窗截图、播放器界面、机械键盘照片、车内导航、医院场景、四格漫画、年度长图等全被判成表情包（两库 241 条全部 `kind=sticker`）。
- 新增 `describeImageBuffer()` 对本地文件重识别（不走 URL 缓存）；`POST /api/media-library/reclassify` 对现有 `kind=sticker` 逐张重跑识图（并发 4，支持 `providerId/modelId` 覆盖），改判为 `image` 的自动降级并清空标签
- prompt 改为先细分 `subtype` 六类再推导 `kind`（`sticker`/`meme` → 表情包；`illustration`/`photo`/`screenshot`/`other` → 图片），并点名列出易误判反例
- `PUT /api/media-library/:id` 支持透传 `kind`；`MediaLibrary.update()` 支持改 `kind`；管理页加「重新识别」按钮、分类加「图片」、编辑弹窗可手动改类型（表情包/图片）
- 实测：241 张 → 53 张改判为图片（主库 10 / 大肥鱼 43）

### 三、表情包库「丢失」修复（fa5f220 / c0d2211 / fb5f5d7）

- **根因 1**：`add()` 忽略 `saveLocal()` 返回值——新图 dHash 命中 `media/` 已有文件（孤儿文件等）时复用旧文件不写新文件，但 `item.localFile` 仍写成 `${新id}.${ext}` → 悬空（界面显示「丢失」），随后被 dedup Phase4 删掉
- **根因 2**：容量淘汰与 `persist()` 的 `diskOnly` 合并互相打架 → 内存 200 / 磁盘 206，列表时多时少（205↔200）像丢表情包
- **根因 3**：多进程（控制台 retag/reclassify 独立实例 + 子 bot 进程）无锁读-改-写同一 json，会互相覆盖；`writeFileSync` 非原子，读进程可能读到半截 JSON
- **根因 4**：dedup Phase3 让多条素材共享同一 `localFile` 后，`remove()`/淘汰直接删文件会误伤其他条目
- **根因 5**：dedup Phase4 直接删除「本地文件缺失」的条目，不尝试按 `imageHash` 找回
- **修复**：
  - `add()` 接住 `saveLocal()` 实际文件名：复用文件被已有条目占用 → 视为重复返回该条目；是孤儿文件 → 直接认领；拿到锁后重读再查重；淘汰真正生效（登记 `deletedIds` + 删文件 + 日志）；查重落败时清掉刚写的新文件
  - 新增 `withLock()` 跨进程文件锁（可重入、陈旧锁 5s 清理）+ `persist()` 临时文件 + rename 原子写，覆盖 add/update/remove/markUsed/persist
  - 新增 `unlinkIfUnused()`：还有其它条目引用同一文件时不删
  - dedup Phase4 先按 `imageHash` 匹配 media 文件修复 `localFile`，修不了才删；返回 `repaired`
  - **dedup Phase6**：清理孤儿文件（`media/` 里没有任何条目引用的文件；10 分钟内新写入的保护不删），返回 `orphanFilesRemoved`；前端去重提示同步展示修复/孤儿文件数量
  - **清理未标注**：`MediaLibrary.purgeUntagged()` + `POST /api/media-library/purge-untagged` + 管理页「清理未标注」按钮（删除 `tags` 为空的所有素材及本地文件，共享文件安全）
- 现场验证：4 条悬空条目按 hash 找回文件修复；清理 43 个孤儿文件；清理 50 条未标注素材（均为改判后的普通图片）；素材库容量建议调大（本地已调至 1000）

### 四、情绪状态机改为事件驱动（8210151）

- 只对「@ 机器人 / 消息里叫了机器人名字 / 私聊」的消息做情绪判定（其余消息直接跳过，不调 LLM）；判定 prompt 改为判断「是否在针对机器人本人表达情绪」
- NEU 消息完全不动数值（不再引用 `joyNeu` / `fatigueActivity`），三个值不再按说话频率累积
- 同会话冷却：NEG 10 分钟 / POS 3 分钟；默认增量统一为 `joyPos 4 / joyNeg -4 / stressPos -4 / stressNeg 4 / fatigueNeg 2 / fatiguePosRelax -3 / affinityDelta 3`（`config.ts` 与 `mood.ts` 对齐）
- 被旧逻辑推高的会话重置回基线（保留好感度）；控制台「互动 → 情绪状态机」说明文案同步更新

### 五、多机器人：不分主次（181c1af）

- 默认机器人（原「主机器人」）也可随时启停；停止状态持久化（`desiredRunning`），重启后不自动拉起，且控制台保持可用（可再手动启动）
- 旧数据兼容：registry 里名为「主机器人」的显示为「默认机器人」

### 六、QQ @ 判定与跨引擎去重锁修复（ae2d7db）

- **@ 判定根因修复**：`mentions[].member_openid` 是 32 位十六进制 OpenID，与原代码比对的纯数字 `appId` 永远不相等 → 所有群 @ 被误判为「@的是别的机器人」直接跳过。改用官方 `mentions[].is_you` 字段判断，保留事件类型/自身 openid 学习兜底；无法判断时不再吞消息
- **去重锁修复**：锁 key 从「群」精确到「群 + 消息内容」，此前只按群加锁会在 30 秒窗口内挡住自己后续所有回复；插件锁/复读锁同步修正
- 调试日志补充 `mentions` 明细（`:bot` / `:me` 标记）

### 七、AI 生图修复（068c5a3）

- `LOOSE_HINT_RE` 带 `g` 标志导致 `.test()` 保留 `lastIndex` 状态污染 → 绘画请求偶发完全不触发；去掉 `g`
- 消息超过 500 字直接 `return null` 且无日志 → 放宽到 2000 且超长只截断不丢弃
- 补充「生图能力」system prompt 段，避免模型否认自己有画图能力

### 八、脚本修复（8dc253f）

- `scripts/up.sh` 宿主残留进程检测：含空格 cwd 改用 `lsof -p <pid> -a -d cwd -Fn | sed` 取完整路径（原 `awk '{print $NF}'` 把 `/…/Code/New Bot/server` 截成 `Bot/server` 导致漏判）；`pgrep -f` 的三选分支改用 ERE 的 `|`（原来误用 BRE 的 `\|` 永远匹配不到）

### 升级说明

- 无破坏性变更：依赖未变（仅版本号升到 0.5.1），重启即可生效
- 素材库数据结构兼容：新增字段/标签不影响旧数据；建议升级后在「表情包库」点一次「智能标注」（给存量素材补标签）与「一键去重」（修复悬空条目 + 清孤儿文件），存量未标注素材可点「清理未标注」删除
- `media.librarySize` 默认 200：素材多时请按需调大（本次本地已调至 1000）；超出上限会按「淘汰最久未用的」真正删除（含本地文件）

---

## v0.5.0（2026-12-18）

这个版本做的是**前端控制台的全面 Ant Design 化重构**——把原本手搓的 Tailwind 组件、五彩斑斓的「樱花粉 + 天空蓝」主题、满屏的原生 `alert/confirm/prompt`，一次性收敛成一套统一、低调、可维护的 AntD 界面。后端接口与业务逻辑**零改动**。

### 一、引入 Ant Design 组件库

- 新增 `antd`（v5.x）与 `@ant-design/icons` 依赖，`client/src/main.tsx` 用 `ConfigProvider` + `<App>` 包裹整个应用，配置 `zh_CN` 语言与主题令牌。
- 全部交互组件替换为 AntD 现成组件：按钮 `Button`、标签 `Tag`、输入 `Input/Input.TextArea`、下拉 `Select`、开关 `Switch`、多选 `Checkbox`、分段 `Segmented`、表格 `Table`、列表 `List`、卡片 `Card`、进度条 `Progress`、滑杆 `Slider`、空态 `Empty`、加载 `Spin`、弹层 `Modal/Drawer` 等，不再手搓。
- 保留自绘 SVG 图标 `NavIcon.tsx`，仅用于吉祥物 / 心形等情感化点缀；通用图标全部改用 `@ant-design/icons`。

### 二、样式一致性

- 主题令牌统一 `controlHeight: 36`、`borderRadius: 10`，按钮 / 输入框 / 下拉框跨页面尺寸、圆角、内边距一致，消除「A 页面按钮和 B 页面按钮宽高不一样」的问题。
- 新建共享组件 `PageHeader`，全站页面标题（`Typography.Title level={4}` + 说明文字）统一。
- 文字层级统一：标题 / 区块标题 / 说明 / 正文分别对应 `Typography` 的 Title 与 Text（secondary）。

### 三、反馈与弹层规范化

- 原生 `window.alert` → AntD `message.success/error/warning/info`（共清理 19 处）。
- 原生 `window.confirm` → `Modal.confirm` / `Popconfirm`，危险操作统一带红色 `danger` 确认。
- 原生 `window.prompt`（插件 id 输入）→ 受控 `Modal` + `Input`。
- 手搓遮罩弹窗统一改为 `Modal` / `Drawer`；所有页面通过 `App.useApp()` 获取带主题上下文的 `message` / `modal` 实例。

### 四、信息架构重构（功能分区）

- `AppShell` 从「顶部平铺 12 项导航」改为 **AntD `Layout`（可折叠 Sider + Header + Content + Footer）**，侧边菜单按功能分组：
  - 概览（仪表盘）
  - 机器人（机器人管理）
  - 对话与记忆（聊天管理 / 记忆管理 / 知识库 / 定时任务 / 表情包库）
  - 人格与成长（内心）
  - 系统（配置 / 插件 / 日志 / 用量）
- 双态路由（Manager 启动页 vs 子机器人直达）的 `shellPrefix` / `rootPath` 逻辑保持不变；停止服务确认、在线状态改用 `Modal` + `Badge`。

### 五、主题色：低调但有二次元特色

- 主色从高饱和的樱花粉 / 天空蓝改为**静雅鸢尾紫 `#6E62B8`**，页面底色近白冷灰 `#F6F7FB`，边框低饱和。
- 保留低饱和樱花粉 `#EFAFC6` 作为情感化点缀色（心形、徽标、标题下划线），吉祥物 `home-hero.jpg` 继续作为 Logo 与仪表盘立绘，二次元气质不丢、观感更克制。

### 六、动画

- 组件过渡交给 AntD 自带动画（菜单折叠、Modal/Tabs/Collapse、Switch、Progress）。
- 自定义动画收敛为克制的：内容区进入淡入上移（`fade-in-up` 0.3s）、吉祥物柔和浮动（幅度减半）、卡片悬停轻微反馈；移除旧的高饱和发光与大面积模糊色块。

### 七、配套清理与文档

- 移除 `index.css` 中不再使用的 `.glass/.btn/.chip/.input` 等旧类，精简 `tailwind.config.js`（Tailwind 只保留布局工具类，组件样式交给 AntD）。
- `README.md` 更新技术栈、控制台说明与版本表；`VERSION` 与各 `package.json` 统一升至 `0.5.0`。

### 升级说明

- 前端改动对运行数据无影响，无需迁移；直接 `npm install` 安装新增的 `antd` 依赖后重启即可。
- 后端接口、配置字段、数据存储均未变化，升级无破坏性变更。

---

## v0.4.3（2026-12-18）

这个版本的核心是**三件事**：让机器人能**真的 AI 生图**、让**表情包二进制直传**（QQ 不接受 multipart）、以及**宿主残留进程三重防护**——因为手动起了 `node dist/index.js` 忘了停，跟容器里的 bot 绑同一个 QQ AppID，反复导致同一句话被处理两次、图发出去了 LLM 还说"我不能出图"。

### 一、AI 生图插件（image-gen）

- **不用正则做意图判断**，改为 LLM（`ctx.complete`）判定 `{wantImage: bool, prompt: 优化后的英文}`：正则永远追不上"出一张"、"给我整个"、"画风好画"的自然语言表达，LLM 能正确区分"真的要图"和"聊天里提了画字"。system prompt 同时要求 LLM 把中文描述翻成英文、补全 `masterpiece / best quality / highly detailed` 等画质词，文生图模型效果显著好。
- **粗筛 + 精判**：先用极宽松关键词（含「画/图/生/生成/draw/image」任一字样）做前置粗筛，没命中直接 return null 零开销；命中了才打 LLM 精判，避免每条消息都消耗 token。
- **safe 关键词双保险**：LLM prompt 里要求加 `sfw / safe / wholesome / no nsfw`，同时 `enforceSafe()` 在发送前强制追加（contains 检测避免重复），防止 gpt-image-2.6-flare 生成过度暴露的图。
- **wantImage=true 但跑不起来时 return true 拦截**：不想让 LLM 管线接着说"我还不能出图"污染对话（氖喵没配 image provider 时），静默吞掉，有 provider 的兄弟机器人处理。
- **文案不泄漏内部信息**：不管成功/失败/没 provider/超时，用户只看到通用反馈——`好嘞~ 马上给你画出来 🎨`、`画失败了，再试一次吧~`，不暴露中转站、模型名、prompt 内容、错误堆栈。

### 二、表情包二进制直传 + 素材库备份加固

- **QQ 网关不接受 multipart 富媒体**：实测 `multipart/form-data POST /v2/groups/{id}/files` 会被网关以 `40093007 富媒体文件下载失败` 拒掉，所有失败的 multipart 代码删掉，只留 base64 JSON 直传：`POST /v2/groups/{id}/files` body 是 `{ file_type, file_name, file_data: buf.toString('base64'), srv_send_msg: false }`，返回 `file_info` 后用 `/v2/groups/{id}/messages msg_type=7` 发送。
- **素材库 backupLocal() 根因修复**：旧条件 `storage.type === 'local' && publicBaseUrl`，但两个 config 的 `publicBaseUrl` 都是空字符串——**200 条老素材从未被备份过**。改成只看 `storage.type === 'local'`，老素材首次使用时 `ensureLocalBuffer()` 会自动补备份（QQ 图链没过期就能救回来）。
- **QQ `channelId` 在群里是空字符串**：`qq-adapter` 把 QQ 群消息的 `group_openid` 塞进 `channelId` 吗？不，`group_openid` 是独立字段，`channelId` 在群聊里始终为空。image-gen 插件里必须用 `targetOf(msg) = groupOpenid || channelId || userId` 兜底，否则 `POST /v2/groups//files` 变成双斜杠报 404。

### 三、群聊 replyMessageId + msg_seq 40054005

- QQ 对同一个 `replyMessageId` 的回复，不管 seq 递增不递增，都可能被判定"该消息已回复过"。image-gen 里先 `sendReply("好嘞~")`（带 replyMessageId）、后 `sendImageBuffer`（也带 replyMessageId）会触发 `40054005 消息被去重`。修法：图片**不传 replyMessageId**，作为主动消息发到群里，跟文字回复解耦。

### 四、插件 dispatch 锁顺序修正

- **旧代码**：`tryAcquire(key, 'plugin')` 在 dispatch 之前调用 → 抢到锁但插件返回 null（消息不是命令）时，锁窗口 5 秒白白耗掉 → 同群后续消息被另一个进程白白挡掉。
- **新代码**：先 dispatch，**只在 hit=true 时才 tryAcquire**。命中了才标记"这个群已被插件处理"，没命中就不占锁窗口，继续正常 replyGate 管线。

### 五、should-reply-llm 15s 超时

- 判定模型（gac/gpt-6-sol 等）偶尔卡 30-490 秒，整个消息队列堆住。加 `Promise.race(timeout)`，超时直接 SKIP，不阻塞后续消息。

### 六、Docker 三重防残留

四次 session 三次踩"手动起了 `node dist/index.js` 忘了停"的坑——残留进程跟容器绑同一个 QQ AppID、收同群消息、但旧代码正则没命中生图意图 → replyGate keyword 命中 → LLM 接话"我还不能出图"。

| 层级 | 文件 | 作用 |
| --- | --- | --- |
| L1 宿主 pre-check | `scripts/up.sh` | `pgrep` 扫所有 node dist/index.js → 逐个看 cwd 是不是 New Bot → kill -9；再 `docker compose down` 停旧容器，最后 `build && up -d`；支持 `rebuild`（--no-cache）和 `start`（只 up）两种模式 |
| L2 容器 healthcheck | `scripts/healthcheck.sh` | 除了 wget `/api/stats`，还 ps 检查 node 进程数（>4 时 warn）；healthcheck test 从 wget 单命令换成 `/app/healthcheck.sh` |
| L3 互信 | `RABBIT_SHARED_DEDUP_DIR` | 氖喵 ENV 里显式设 `/app/data`，两个进程共享锁目录，宿主残留进程没这个 ENV，锁永远撞不上 |

> 残留进程的真正威胁不是"消息重复"，而是**旧代码跟新代码同时跑**——旧 image-gen 是正则匹配，新的是 LLM 判定；旧引擎可能没插件 dispatch 锁；旧 config 可能没生图 provider。宿主残留进程每次都是**最老那版代码**，导致你在容器里改了又改，群里还是出旧 bug。

---

## v0.4.2（2026-12-17）

这个版本的核心是**「重复消息彻底收口」**——把多机器人同时跑在同一群里反复出现的重复回复、重复提醒、语音发不出去，从"多处打补丁"收敛成一套确定性的去重体系；顺带修好了潜水机器人"每句必回"和判定卡死拖垮消息队列的问题。

### 一、跨进程去重加固（重复回复根治）

| 层次 | 位置 | 作用 |
| --- | --- | --- |
| L0 入站 | `qq-adapter.ts` | 入站去重键从 `raw.id` 改为 `userId + 内容哈希`，10 秒窗口；QQ 群消息 `raw.id` 会在不同消息间复用，旧键会误去重或漏去重 |
| L1 单引擎 | `engine.ts` 复读/接话路径 | 同一个 engine 内 45s 窗口，同群同句只接一次 |
| L2 跨引擎 | `group-dedup.ts` | `fs.openSync(path, 'wx')` 原子创建锁文件（O_EXCL），消除 read-check-write 的 TOCTOU 竞态；reply / repeat 锁窗口 5s → **30s**（覆盖 shouldReplyLLM 3~14s 的判定耗时） |
| L3 发送层 | `engine.ts` `sendReply()` | 群聊发送前按 `contentKey`（去空白/标点/emoji + 小写 + djb2 哈希）加 **60s** 内容锁，同群同内容只发一次 |
| L4 队列 | `engine.ts` | 按会话串行 + 多条合并，减少并发抢跑 |

- **`msg_seq` 全局自增**：QQ 回复序号原本每段从 1 开始，遇到 `raw.id` 复用必然撞 `40054005`（msg_seq 冲突）；改为进程内全局 1~90 循环自增后不再冲突。`40054005` 不再"换序号重发"（重发本身就是重复），直接视为已发送。
- **锁文件路径隔离**：锁目录改 cwd 相对路径，并在 spawn 子进程时显式传 `RABBIT_SHARED_DEDUP_DIR`，两个进程共享同一个锁目录（此前用各自的 `DATA_DIR`，锁永远撞不上）。

### 二、提醒去重（三层）

1. tick 内按 `target:time` 去重，同群同时刻只发一条；
2. 跨 bot 锁 key 从 `reminder:${r.id}` 改为 `reminder:${r.time}:${dayKey}`（两个 bot 的 reminder id 完全不同，旧 key 永远撞不上）；
3. `create()` 幂等检查：同群 + 同时刻 + 同内容 + 同 repeat 模式直接复用，不再重复插入。

### 三、接话闸门修复（潜水机器人每句必回）

- **外向性 factor 读不到**：`replyGate` 只读 `persona.traits.extroversion`，但 engine 传的是 `PersonaContext`（`extroversion` 在顶层），导致系数恒为 1.0，配置概率原封不动生效、不受人格调节。改为两条路径兼容：`traits.extroversion ?? 顶层 extroversion`。
- **轨迹日志**：闸门每次决策打印 `mode / p_raw / ext / factor / p_final`，一眼看出最终概率怎么来的。
- **判定超时**：`shouldReplyLLM` 的 `chat()` 外面包 `Promise.race` 15s 超时——推理模型（如 gemini 推理档）判定一个词也可能"思考" 3~8 分钟，卡住会把队列堆到几十条。超时按 `SKIP` 处理（潜水模式的安全侧），其他错误仍按 `REPLY` 兜底不漏回。

### 四、其他修复

- **工具调用协议泄漏**：`sanitizeReply` 检测回复正文里出现 `<tool_call>` / `search_memory` 等工具协议片段时返回空串，上层跳过发送，避免把 XML 当消息发到群里。
- **代码可读性增强**：`index.ts` 路由按功能分节加标题、各 `src/*.ts` 补模块头注释、`engine.ts` 方法分组（保留原位，不拆分逻辑）。
- **`.gitignore`**：新增 `test-suite/`、`test-docs/`，本地测试套件与测试文档不入库。

### 五、运维提示

宿主机上残留的旧 `node server/dist/index.js` 进程会以旧代码继续连接 QQ 网关、与容器内实例"双开"抢消息，表现为同一句话被回两三遍。重建容器前建议先清一遍：

```bash
pkill -f "node.*server/dist/index.js" 2>/dev/null
docker compose down && docker compose build && docker compose up -d
```

---

## v0.4.1（2026-12-14）

### 一、新特性

- **跨 Engine 群事件去重（group-dedup）**：多个机器人（如爱弥斯 + 大肥鱼）同时监听同一个 QQ 群消息时，plugin 响应（help/hell-joke/what-to-eat）、复读附和（+1）、正常 LLM 回复三条管线全部加 5 秒窗口跨进程去重——共享 DATA_DIR 下一个 JSON 文件做协调，同一群同一条消息只让第一个到达的 engine 触发，后续 engine 直接跳过。被 `@` 时保留各自回复（用户明确点名了两个）。
- **内建插件不再误触发**：插件触发条件严格化——help/菜单/功能必须是纯关键词（无多余字符）或紧跟 `@机器人`；what-to-eat 加了正则首尾锚定 + 长度上限（≤15），不会被长篇讨论误触。

### 二、优化

- **回复不再拆段连发**：去掉了早期 AstrBot 风格的"短文本按句末标点拆成多条连发"（`segmentReply`），不管 structured 还是 emergent 模式，一条回复就是一条消息。之前短回复如"对啊对啊！就是这样嘛～"会被拆成两条连发，群里看起来像重复。
- **情绪状态机疲惫系数下调**：默认值从 `fatigueNeg=8 / fatigueActivity=2 / baseline=15 / sleepy=70` 改为 `fatigueNeg=4 / fatigueActivity=1 / baseline=5 / sleepy=85 / halfLife=2h`，夜活跃群里疲惫自然衰减加快，不会频繁触发"困倦"模式。

### 三、修复

- **复读/help 重复触发**：根因是两个 engine 独立监听同一群、各自独立决定"该触发"，之前只在 plugin 和 repeat 两条路径加了去重，正常 LLM 回复管线漏了——补齐后三条路径全部覆盖。
- **Docker 同步失败**：镜像缺少 git + openssh-client，SSH key 未挂载。Dockerfile 加 `apk add git openssh-client`，compose.yml 加 `~/.ssh:/root/.ssh:ro` + `HOME=/root`。
- **大肥鱼 emergent 模式频繁说"困"**：三层叠加问题——Mem0 自我强化循环（掐断，只存用户消息）、prompt 暗示深夜打盹（删除）、情绪状态机每条消息都涨疲惫（改为 NEG 才涨、POS 反而降）、模型底色（加自我边界段约束"不要编造生理状态"）。

---

| 版本 | 日期 | 主要内容 |
| --- | --- | --- |
| [v0.4.2](#v0422026-12-17) | 2026-12-17 | 跨进程去重加固（原子锁/30s回复锁/60s发送锁/msg_seq自增）、raw.id 复用修复、提醒三层去重、工具协议泄漏拦截、接话闸门外向性 factor 修复+轨迹日志、判定 15s 超时 |
| [v0.4.1](#v0412026-12-14) | 2026-12-14 | 跨 Engine 群事件去重、游戏知识库 25 篇、回复不再拆段、情绪疲惫系数下调 |
| [v0.4.0](#v0402026-12-14) | 2026-12-14 | 人格自成长模式（emergent）、Mem0 隔离、Docker Git 同步、帮助菜单动态化、刷屏修复、插件触发词严格化 |
| [v0.3.0](#v0302026-12-04) | 2026-12-04 | Token 优化：三处硬编码注入改成可配置 + 总长度截断，配置页新增「性能/Token」Tab |
| [v0.2.3](#v0232026-12-04) | 2026-12-04 | AI 知识库生成与文件导入、记忆库真分页/排序/翻页、别名确认/忽略前端修复 |
| [v0.2.2](#v0222026-12-02) | 2026-12-02 | 群聊复读附和、今天吃什么插件、别名确认/忽略修复、图片不参与复读 |
| [v0.2.1](#v0212026-12-02) | 2026-12-02 | 多机器人启动页与机器人管理、AI 人格解析、地狱笑话插件、知识库检索与 WAL 加固、LLM 备用兜底、Docker 部署 |
| [v0.2.0](#v0202026-11-26) | 2026-11-26 | 语音回复、Token 用量页、识图与表情包素材库、知识库、定时任务、私有仓库同步 |
| v0.1.0 | 2026-11-24 | 首个公开版本：QQ 机器人、Mem0 记忆、情绪/主动搭话、群聊管理、插件系统、Web 控制台 |

---

## v0.4.0（2026-12-14）

这个版本的核心是**「人格自成长」**——不再把机器人的性格、语气、禁忌全部写死在 system prompt 里，而是让模型从真实群聊记忆里自然长出自己的样子。结构化人格卡没有删，两种模式共存，一键切换。

### 一、人格自成长模式（emergent）

**配置入口**：Config → 人格 Tab 顶部切换 chip：🎯 结构化人格卡 / 🌱 人格自成长。后端配置字段 `personaMode: structured | emergent`。

两种模式对比：

| | 结构化（structured） | 自成长（emergent） |
|---|---|---|
| system prompt 长度 | ~1500-2000 token | ~300 token |
| 人格来源 | 五维分数表 + 性格特质 + 禁词 + 规则 + few-shot | 名字 + 群里人眼中的形象 + 关系 + 原生特征认领 + 语气感 + 自我边界 |
| 安全红线 | ✅ | ✅（两个模式共用同一个 SAFETY_BLOCK） |
| 自我边界 | ❌ | ✅（防昵称漂移 + 禁止编造生理状态） |
| 最大回复字数 | ≤80 字（默认） | ≤200 字（默认） |
| 拆段发送 | 是（最多 4 条） | 否（一条回复一条消息） |

**技术实现**：
- [types.ts](server/src/types.ts) 新增 `PersonaMode` 类型和 `EmergentPersona` 接口
- [persona-compiler.ts](server/src/persona-compiler.ts) 新增 `compileEmergentPersona()` 编译器和统一分发函数 `buildPersonaSystemPrompt()`（同时导出 `SAFETY_BLOCK` 常量两个模式共用）
- 4 个调用点（主回复链路、主动搭话、定时提醒文案、接话闸门）全部换成分发函数
- 群级 emergent 覆盖：群 profile 里可独立设置 `emergentPersonaOverride`

**建议**：切换 emergent 模式时同时清空旧的 Mem0、core-memory、diary、evolution——旧记忆是 structured 模式产物，留着会干扰 emergent 模式"从零长"的效果。

### 二、Mem0 隔离（只记用户，不记机器人）

上一个版本里 Mem0 会把机器人自己说的话也抽成事实存进去，导致**自我强化循环**（"我有点困"→ 被抽成事实"她很困"→ 每轮召回 → 模型继续说困 → 无限循环）。

这次修复后 Mem0 只存用户消息，机器人自己的话不再进入 Mem0 的抽取流程。机器人自己的话仍然在其他地方起作用：
- 短期对话（内存 history）：完整保留
- 内心反思（inner-life.ts）：用户说的 + 机器人说的一起交给反思模型判断要不要沉淀成日记/核心记忆/自我进化

这才是正确的分工——**Mem0 存世界事实**，**inner-life 存人格记忆**。

### 三、人格自成长保护（自我边界段）

emergent 模式额外注入「自我边界」一节，放在 identity/relations 之后、nativeTraits 之前，由编译器自动生成、不写死具体昵称：

```
- 你的名字只有「星氖」。群里其他任何名字、昵称、外号都属于别人，不是你。
- 别人的昵称常常就是普通词语，可能和你身上的任何词撞上——那只是他们的名字，和你的状态没有任何关系。
- 不要从别人的名字、别人的话、别人的状态里推断自己的情绪、身体感受或习惯。
- **不要编造自己的生理状态**：困、累、饿、想睡觉、头痛——这些如果你此刻真的有感觉就说，没有就不要硬编出来当回复的开头。
- 别人描述自己的状态时，先想清楚他在说谁——很可能他说的是他自己的事，而不是在给你下定义。
```

这个段**只在 emergent 模式里有**，structured 模式的 prompt 字节未动。

### 四、Docker 镜像修复：内置 git + openssh

之前容器里没有 git，Git 同步功能一跑就 `ENOENT`。现在 Dockerfile runner 阶段多装了 `git openssh-client`，docker-compose.yml 多挂载了宿主机 SSH 密钥（`~/.ssh:/root/.ssh:ro`）+ 显式设 `HOME=/root`。重建后 `git@gitee.com:...` 格式的仓库直接就能 push/pull，不用额外配置。

### 五、帮助菜单动态化

help 插件改成**动态菜单**：内容从 `ctx.pluginsList`（engine 构造时注入的动态 getter，每次访问都拿当前已加载插件）取；触发条件放宽到纯 `help/菜单/帮助/功能` 或 **@机器人 + 上述关键词**；菜单里除了插件还会列出 9 项内建功能。以后新增插件或热重载，菜单自动更新，不用改 help 代码。

### 六、what-to-eat 插件触发词严格化

之前宽松正则 `/(?<![不没])吃(点|些)?(什么|啥)/` 会把"新三国的梗是啊吃啥啊"也拦下来，导致群友玩梗时弹出一堆"今天吃什么"回复。现在改成：
- `^...$` 开头结尾严格匹配 + 明确分类
- 合法：纯问句短句（吃啥 / 中午吃什么 / 推荐点菜 / 吃啥好）
- 非法：带长语境的梗图讨论、陈述句、非推荐意图
- 额外长度限制 ≤15 字双保险

### 七、子机器人刷屏修复

engine.ts 入口加了**按会话串行队列**：
- 每个群/私聊一个独立队列，空闲时逐条处理
- 多条连续消息合并为单条上下文（可配置 mergeWindowMs、maxMergeCount、maxMergeChars）
- 被 @ 的消息标记为紧急，合并时保留 atBot 标识，不会被接话闸门过滤
- 合并参数默认：600ms 窗口、最多 6 条、最多 1000 字符

大肥鱼（gemini-4-neon）之前因为模型响应慢，消息密集时会同时发起多个 LLM 请求、连续刷出 6 条回复，这次修复后每条消息只发一条。

### 八、其他

- 子机器人 Mem0 数据库损坏时的处理：直接删除重建（之前每次启动都会因为 malformed SQLite 崩掉）
- 同步（sync.ts）push 按 `personaMode` 决定导出 `emergentPersona.json` 还是原 `persona.json`；pull 时按保存的模式字段恢复
- `/api/compile-persona` 接口支持 emergent 编译预览

---

## v0.3.0（2026-12-04）

发布日期：2026-12-04 · 上一版本：v0.2.3（2026-12-04）

本次更新做的是 **system prompt 的 token 预算控制**：把三处此前硬编码、且会随聊天量无限膨胀的注入点改成可配置 + 总长度兜底，并在控制台新增「性能/Token」Tab。不改记忆内容本身，也不引入额外的摘要调用。

---

### 一、Token 优化（可配置 + 硬截断）

每轮发给模型的 system prompt 里，有几块此前完全没有总量控制（群聊密集时尤其明显）。这次全部改成配置项，**管理页面里就能调，不用改源码**：

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `reply.transcript.maxLines` | 10 | 注入 system prompt 的最近群聊条数（原来硬编码 `slice(-10)`） |
| `reply.transcript.lineMaxChars` | 120 | 单条群聊最大字符数（原来硬编码 `slice(0, 120)`） |
| `group.maxBlockChars` | 1500 | 群资料块（印象 / 黑话 / 称呼规则）总上限，超出从尾部截断 |
| `inner.coreMemoryTopK` | 6 | recall() 语义召回核心记忆的条数（原来硬编码 6） |
| `inner.recallMaxChars` | 1500 | 整个 innerBlock（核心记忆 + 日记 + 进化调整）总上限 |

要点：

- **群资料块此前完全不截断**。群多、印象写得长时很容易挤爆上下文窗口。现在超出上限从尾部切，末尾标注「…（群块太长已截断）」。
- **内心 recall 此前完全没有长度限制**。日记 / 进化调整条目多时能塞到 3000+ 字。现在总预算超出时**优先保留核心记忆**，日记 / evolution 从尾部切。
- 群聊历史默认 10 条 × 120 字，群聊密集时建议调到 7 × 100。
- 主动搭话的 prompt（`engine.buildProactivePrompt`）走了另一条路径，这次也同步加了 `maxBlockChars` 兜底，避免绕过截断。

### 二、控制台新增「性能/Token」Tab

- 4 个卡片：群聊历史（transcript）/ 群资料块 / 内心 recall / 参考说明。
- 每个数值输入带范围校验，并给出粗略 token 估算（按 1 汉字 ≈ 1.5 token）。
- 保存后下一轮对话立即生效，**不需要重启进程**（配置热重载从 v0.2.1 起就已支持）。
- 「参考说明」卡片列出其他注入块的现状：人格（完整注入、不建议截断）、mem0（ownMem topK=5 + relatedMem topK=2）、知识库（topK=3 + maxChars=500）、插件块、工具列表。

### 三、澄清：这些块本来就已有控制

之前口头描述里把上面几块说成"全塞"，其实不准确。现状是：

- coreMemory：已按 topK 语义召回
- transcript：已按 10 条 × 120 字截断（本次只是让它可调）
- mem0：已按 ownMem topK=5 + relatedMem topK=2 召回，带去重与敏感词过滤
- knowledge：已按 topK=3 + 单条 maxChars=500 召回

本次真正补上的缺口是：**inner recall 无上限**、**group block 无上限**、**transcript 三个参数硬编码**。

### 四、升级说明

1. 安装包覆盖安装，或 Docker 执行 `docker compose up -d --build`；配置与数据不受影响。
2. 旧的 `config.local.yaml` 缺少新增字段时会**自动补默认值**（zod default），不需要手改。
3. 默认值与旧行为保持一致，唯一差异是 inner recall 首次有了 1500 字硬上限。若发现日记 / 进化内容被截掉，可在「性能/Token」把 `recallMaxChars` 调大（或直接改配置）。
4. 调参入口：控制台「配置 → 性能/Token」。改完保存即生效。

---

## v0.2.3（2026-12-04）

发布日期：2026-12-04 · 上一版本：v0.2.2（2026-12-02）

### 一、知识库 AI 增强

- 新增 **AI 帮我写**：在知识库右侧「新增文档」卡片顶部点按钮，用自然语言描述想新增的条目（例如「整理一份明日方舟 W 的百科」），后端走用户自己配的主模型（失败自动切备用）整理成 `title / tags / source / content` 结构化草稿，前端预览可编辑，**确认入库** 才会切片 + 向量化，AI 从不直接写库。
- 新增 **导入文件**：支持 `.xlsx / .xls / .docx / .md / .txt / .csv`（单文件 20MB 上限）。后端用 `xlsx` 逐 sheet 解析 Excel、用 `mammoth` 提取 Word 纯文本、用 `gray-matter` 剥 Markdown frontmatter 元数据。长文件自动分段多次调模型避免超 token，返回 1~N 条草稿，逐条「确认入库 / 跳过 / 上一条 / 下一条」。
- 新增依赖：`xlsx`、`mammoth`、`gray-matter`、`multer`（文件上传内存存储，不落盘）。

### 二、记忆库真分页

- `GET /api/mem0` 改为后端真分页：直接跑 SQLite `SELECT COUNT(*)` + `SELECT ... ORDER BY createdAt DESC LIMIT ? OFFSET ?`，不再把全量拉到内存再 slice。
- 新增 `sort=desc | asc` 查询参数，支持新→旧 / 旧→新两种排序。mem0 的向量 payload 用驼峰 `createdAt`，之前写 `created_at` 会导致 ORDER BY 全是 NULL，现在已修正。
- 前端「记忆库」页底部改为 antd / shadcn 风格翻页组件：当前页前后各露 1 页数字、远处用 `…` 省略号、首尾页永远可见、`‹ ›` 前后翻、页码数字直接跳、输入框输数回车跳转。
- 之前前端顶格显示 2000 条是因为 `mem0-client.ts` 的 `list()` 和 `listAll()` 各写死了一个 2000 上限，现已都改成 50000，同时 API 返回真实的 total。

### 三、群聊别名确认 / 忽略前端修复

- `api()` 通用函数之前没给 JSON body 自动补 `content-type: application/json`，浏览器 fetch 不会自动加，导致 Express 的 `express.json()` body parser 解析不到 body，后端收到空对象、返回 404。`api()` 现在只要 body 存在且调用方没自己设 content-type 就自动补。
- 「确认」按钮的绑定之前只读 `pendingBind[a.name]`（用户手动改过下拉框的值），而模板显示值用了 `pendingBind[a.name] ?? suggestedUid ?? ''` 链，用户没手动改下拉时显示的是 suggestedUid，但 confirm 函数拿到的是 undefined，直接提前 return。现已把 suggestedUid 也传给 confirm 函数，取值链与模板完全一致。

### 四、升级说明

- 新增了 4 个后端依赖，Docker 需重新构建镜像；源码升级需重新 `npm install`。
- 文件导入走内存存储，单文件上限 20MB，不落盘。
- 记忆库分页接口参数向后兼容，旧调用不带 `page` / `sort` 时行为不变。

---

## v0.2.2（2026-12-02）

发布日期：2026-12-02 · 上一版本：v0.2.1（2026-12-02）

### 一、群聊互动

- 新增复读附和：不同的人在 90 秒内发了几乎一样的话（忽略标点、空格、表情），机器人直接把上一句原样复读，不再对着同一句话挨个生成正经回复。
- 同一波复读只跟一次；45 秒内不重复跟，同一句话 3 分钟内只跟一次，避免跟着刷屏。
- 图片消息（包括识图后拼进正文的图片描述）不参与复读判定，避免把两张图的描述当成同一句话。

### 二、插件

- 新增内置插件 `what-to-eat`（今天吃什么）：群友问「吃什么 / 吃啥 / 推荐点菜」时，从内置菜单随机抽三热、一凉、一汤，直接回复搭配，不调用大模型。
- 菜单按菜谱资料整理：热菜 200+、凉菜 50+、汤 80+，覆盖家常菜、八大菜系、宴席菜和水产。

### 三、群聊管理

- 修复「待确认的别名建议」点确认/忽略后又出现的问题：自动整理改为基于最新群档案合并，并用最新忽略池过滤，不再用调用模型前的旧快照整体覆盖。
- 加载群档案时兜底剔除已在忽略池里的建议；忽略池统一小写并去掉空串。

---

## v0.2.1（2026-12-02）

发布日期：2026-12-02 · 上一版本：v0.2.0（2026-11-26）

### 一、多机器人

- 新增启动页：列出所有机器人，支持启动 / 停止 / 打开管理界面 / 新增机器人；主进程与子机器人各自独立配置、数据与端口（默认 7801 起）。
- 新增「机器人」管理页，可查看端口、AppID（打码）、运行状态，并删除机器人。
- 子机器人数据落在 `server/bots/<id>/`，已加入 `.gitignore`；Docker 部署时挂载持久化。
- 修复：同步人格时新机器人会把原机器人的 `persona.name` 一起复制，导致自称别人；现在强制改为自己的名字。

### 二、人格

- 新增「AI 人格解析」：粘贴整段人设文本，调用当前模型提炼为结构化人格（姓名、五维性格、说话风格、规则、背景、示例对话），预览后确认覆盖。
- 后端新增 `POST /api/persona/parse`，自动清洗模型返回的 Markdown / 多余前缀，并用 `normalizePersona` 补全字段。

### 三、聊天链路

- 关键词命中现在优先于「消息太短」规则，只发「小爱」两个字也会回复。
- LLM 请求遇到 `fetch failed` 自动重试 2 次（指数退避）；HTTP 4xx/5xx 不重试。
- 主 Provider 调用失败（敏感词拦截、额度、网络）时自动切换下一个配了 Key 的 Provider，并在日志里提示。
- 修改 QQ AppID / AppSecret 后自动重连网关，不再需要重启进程。

### 四、群聊管理

- 黑话别名的「确认 / 忽略」现在会写入 `ignoredAliasNames` 并持久化；每 5 分钟的群聊整理不会再把你忽略过的别名加回来。

### 五、知识库

- 检索新增「整句字面命中」加成（忽略空白与标点），修复短梗被无关长文挤出 Top1 的问题。
- SQLite WAL 改为每次写入后 checkpoint，并调低自动 checkpoint 阈值，避免容器重建时丢最近的文档。

### 六、插件

- `NewBotPlugin` 新增可选 `systemPrompt`，启用后自动拼进系统提示词，适合只给模型加规则、不需要拦截消息的插件。
- `BotContext` 新增 `complete(prompt, opts)`，插件可直接调用当前激活模型（自动走备用 Provider）。
- 新增内置插件 `hell-joke`（地狱笑话）：模型现编黑色幽默，也能识别群友的地狱梗；可在插件页一键启停。

### 七、部署

- 新增 `Dockerfile`、`docker-compose.yml`、`.dockerignore`：多阶段构建，`better-sqlite3` 在镜像内重新编译，配置与数据全部挂载持久化，自带健康检查。

---

## v0.2.0（2026-11-26）

发布日期：2026-11-26 · 上一版本：v0.1.0（2026-11-24）

本次更新新增语音回复、Token 用量统计和表情包素材库，补全知识库、定时任务、私有仓库同步，并把控制台配置页重新分组。安装包可直接覆盖升级，配置与数据不受影响。

---

### 一、新增功能

#### 1. 语音回复（TTS）

- 三种引擎，配置页里二选一，另有免费兜底：
  - **MiMo**：从「模型设置」里选 Provider 和 TTS 模型；`mimo-v2.5-tts-voiceclone` 支持上传 10–30 秒参考音频做声音复刻，样本只上传一次，之后每次合成都自动携带。
  - **Fish Audio**：在 Fish Audio 侧克隆好音色，这里只填 API Key 和音色 ID，请求不重传音频。
  - **Edge TTS**：免费、无需 Key，前两者不可用时自动回退。
- 触发条件：被 @、私聊、群里叫到人设名字，默认 30% 概率；对方明确说「发语音 / 用语音说」时跳过概率直接发。
- 合成成功时**只发语音，不再重复发文字**；合成或发送失败才回退文字；超过 `maxChars` 的回复直接发文字，避免只念一半。
- 配置页支持音色、语速、音调、音量、风格提示和「试听」，参考音频也在同一页上传试听。
- 注意：群里发语音需要 QQ 开放平台的**群富媒体上传权限**，失败只记日志，不影响文字回复。

#### 2. Token 用量页

- 新增「用量」页面，按 **Provider + 模型 + 用途** 分桶统计，同名不同模型不会合并。
- 用途分为：对话、识图、向量、语音；语音按字符统计，MiMo 返回 usage 时也记在对应模型下。
- 支持今日 / 近 7 天 / 近 30 天 / 全部，展示总量、输入 / 输出、请求次数、每日趋势和模型明细。
- 上游没有返回 usage 的调用标记为「未返回」，不做字数估算。
- 数据落在 `server/data/usage.json`，重启不丢；从 0.2.0 开始记录，历史调用不补记。

#### 3. 识图与表情包素材库

- 识图支持 `caption`（先转文字描述）和 `native`（原图直传多模态模型）两种模式，后者更准，要求主模型是 `openai-chat` 协议。
- 开启媒体能力后，机器人会收集群里出现过的图片 / 表情包，需要发图时由模型判断并用 `[sticker:ID]` 发出。
- 素材库有每日发送上限和容量上限；配置 `media.publicBaseUrl` 后会把图片下载到本地，通过 `/media` 长期托管，避免 QQ 图片链接过期。
- 支持本地 / S3 / OSS 三种存储。

#### 4. 知识库

- 新增「知识库」页：文档增删改、按标签管理、维护实体别名。
- 文档自动切片；配置了 Embedding 模型时用向量检索，否则自动降级为关键词检索。
- 回复时按群话题和消息中的实体召回片段，召回条数与单片段长度可配。

#### 5. 定时任务

- 可以在聊天里让机器人建提醒，也可以在「定时任务」页手动创建。
- 支持一次性、每天、工作日、周末重复；目标是当前群、指定群或私聊用户。
- 到点由后端调度主动发送，页面可启停、删除、立即测试。
- 群里主动消息需要 QQ 开放平台的「主动消息」权限。

#### 6. 私有仓库同步

- 「配置 → 同步仓库」可配置远端地址、分支和凭证，把群配置、记忆等数据 push 到私有仓库，也可 pull 回来。
- **新增 HTTPS 支持**：远端填 `https://` 地址时，可直接填账号和 Access Token（私有仓库必填）；账号留空会依次尝试 `oauth2`、Token 当账号、`x-access-token` 三种方式。
- Token 保存在配置文件里，界面和日志中都会打码；支持手动 push / pull 与定时自动推送。

#### 7. 群聊管理增强

- 支持同步群成员名单，昵称自动登记。
- 新增「待确认别名」流程：模型从聊天里推测的称呼需要确认或忽略，避免误记。
- 新增群状态接口，暂停、归档、群印象可分别查看。

---

### 二、控制台变化

- 新增「用量」页。
- 「配置」页重新分组：运行模式、凭据、模型、Embedding、识图、**语音**、**媒体**、人格、记忆、互动、内心、DSH、插件、同步、高级。
- 「聊天管理」页增加成员同步、别名确认等操作。
- 文档同步更新到 v0.2.0。

---

### 三、修复

- **Windows 下同步仓库失败**：原先用 shell 拼字符串执行 git，参数被 POSIX 单引号包裹，Windows 的 cmd 不认，`git config core.sshCommand` 直接报 `error: no action specified`。现改为按参数数组调用 git，不再经过 shell。
- **重复点击快捷方式没反应**：应用已在运行时再启动会因端口被占用而崩溃（`ws` 转发的错误无人处理，且窗口是隐藏的）。现在识别为「已有实例」，直接打开控制台后正常退出。
- 修复重复启动的实例退出时误删正在运行实例 `rabbit.pid` 的问题。
- 每次同步结束后「上次同步时间 / 状态」现在能正确落盘。

---

### 四、升级说明

1. 安装包覆盖安装即可；配置、数据、日志都在 `%APPDATA%\RabbitRobot`，不会被覆盖或清空。
2. 源码升级需要重新执行 `npm install`（本版新增 TTS / 用量等依赖）。
3. 配置文件新增 `tts` 等段落，旧配置启动时会自动补默认值，不需要手改。
4. 语音功能默认开启但需要先配好引擎（或依赖 Edge 兜底），并确认 QQ 侧有富媒体上传权限。
5. 用量统计从本版本开始记录，之前的调用不会补记。
