# Rabbit Robot 前端 UI 重构计划（Ant Design 化）

> 版本：v1.0　·　创建日期：2026-12-18　·　目标版本：v0.5.0
> 本文档是本次 UI 重构的**唯一执行依据**，开发过程中严格按本计划推进；遇阻塞项先记录于「阻塞项与风险」章节，并在提交前完成消除。

---

## 1. 目标与范围

### 1.1 目标

将 Rabbit Robot Web 控制台（`client/`）从「自研 Tailwind + 手搓组件」整体迁移到 **Ant Design（AntD v5）**，统一视觉规范、交互反馈与信息架构，并把当前过于张扬的「樱花粉 + 天空蓝」主题替换为**低调但保留二次元特色**的主题色。

### 1.2 范围

| 项目 | 说明 |
| --- | --- |
| 涉及目录 | `client/`（前端全部） |
| 涉及文件 | `client/package.json`、`client/src/main.tsx`、`client/src/App.tsx`、`client/src/index.css`、`client/src/tailwind.config.js`、`client/src/components/**`、`client/src/pages/*.tsx` |
| 不涉及 | `server/`、`scripts/`、`test-suite/`、`kb-drafts/`、`plugins/`（后端逻辑与接口契约保持不变） |
| 文档 | `README.md`、`RELEASE_NOTES.md`、`VERSION` |

### 1.3 约束

- **不改后端接口**：`api.ts` 中的类型与请求封装保持兼容，仅按需整理导入。
- **保持双态路由**：Manager 进程（`/` 为 Launcher、`/app/*` 为管理界面）与子机器人进程（根路径直接管理界面）的 `shellPrefix` / `rootPath` 逻辑不变。
- **TypeScript strict**：`client` 使用 `strict: true`，所有改动需通过 `tsc -b` 与 `vite build`。
- **React 18 + React Router v6**：AntD v5 与之兼容。

---

## 2. 现状分析

### 2.1 现有技术栈

- React 18.3、React Router 6.28、Vite 6、Tailwind 3.4、TypeScript 5.7
- 依赖中没有 AntD（需新增 `antd` 与 `@ant-design/icons`）

### 2.2 现有 UI 问题（对应需求）

| 需求点 | 现状 | 问题 |
| --- | --- | --- |
| 1. 引入 AntD | 全部组件手搓 | 无统一组件库，重复造轮子 |
| 2. 组件样式一致性 | `.btn/.chip/.input` 全局类，但各处尺寸/圆角/内边距不统一 | A 页面与 B 页面按钮宽高不一致 |
| 3. 提示语 | `window.alert`（19 处） | 弹窗体验差、阻塞、无统一风格 |
| 4. 弹窗 | 手搓固定定位遮罩层（仅 AppShell 的停止确认） | 未用 Modal/Drawer |
| 5. 文字样式 | 每页自行拼 `text-xl/text-sm/...` | 标题/说明/正文无统一层级 |
| 6. 功能分区 | 顶部 12 项平铺导航 | 无分组、混乱 |
| 7. 动画 | 仅有 `floaty`/`pulse-dot` 两处 | 过渡效果差 |
| 8. 主题色 | 高饱和樱花粉 `#FF8AAD` + 天空蓝 `#77AEFF` | 过于张扬 |

### 2.3 关键文件清单

```
client/src/
├── main.tsx                  # 入口，需包裹 ConfigProvider + App + zh_CN
├── App.tsx                   # AppShell：手搓顶栏/导航/停止弹窗 → AntD Layout
├── index.css                 # 自定义 .glass/.btn/.chip/.input + 动画
├── tailwind.config.js        # sakura/sky2/cream/ink 色板（重构后弱化）
├── api.ts                    # 类型 + 请求封装（保持兼容）
├── components/
│   └── NavIcon.tsx           # 自绘 SVG 图标（保留，AntD 图标补充）
└── pages/                    # 14 个页面
    ├── Dashboard.tsx         # 仪表盘
    ├── Launcher.tsx          # 启动页（Manager）
    ├── Bots.tsx              # 多机器人管理
    ├── Config.tsx            # 配置（3766 行，最大）
    ├── Usage.tsx             # Token 用量
    ├── MediaLibrary.tsx      # 表情包素材库（新，未跟踪）
    ├── Groups.tsx            # 聊天管理
    ├── Memories.tsx          # 记忆管理
    ├── Knowledge.tsx         # 知识库
    ├── Reminders.tsx         # 定时任务
    ├── Inner.tsx             # 内心（日记/进化/情绪）
    ├── Plugins.tsx           # 插件
    └── Logs.tsx              # 日志
```

---

## 3. 设计决策

### 3.1 组件库选型

- 引入 **AntD v5**（`antd`）与 **`@ant-design/icons`**。
- 依赖版本：`antd` 与 `@ant-design/icons` 使用 npm 最新稳定 5.x 系列。
- 与 Tailwind 共存策略：**不引入 antd 的 `reset.css`**（避免与 Tailwind preflight 冲突），仅依赖 AntD 的 CSS-in-JS 组件样式；Tailwind 继续承担布局工具类（间距/flex/grid），AntD 承担全部交互组件。

### 3.2 主题色（需求 8：低调 + 二次元特色）

在 `ConfigProvider` 的 `theme.token` 中统一配置：

| Token | 值 | 说明 |
| --- | --- | --- |
| `colorPrimary` | `#6E62B8` | 静雅鸢尾紫，作为主色，低调 |
| `colorInfo` | `#6E62B8` | 与主色一致 |
| `colorLink` | `#6E62B8` | 链接色 |
| `colorBgLayout` | `#F6F7FB` | 页面底色（近白冷灰） |
| `colorBgContainer` | `#FFFFFF` | 卡片/容器底色 |
| `colorTextBase` | `#2E3248` | 正文墨色（低饱和） |
| `colorBorder` | `#E7E9F2` | 边框 |
| `borderRadius` | `10` | 圆角统一（不再满屏 pill） |
| `controlHeight` | `36` | 控件高度统一（需求 2） |
| `fontFamily` | PingFang SC / Hiragino Sans GB / Microsoft YaHei / system-ui | 保持现有中文字体栈 |

**二次元特色保留点**：`home-hero.jpg` 吉祥物继续作为 Logo 与仪表盘立绘；保留一个**低饱和樱花粉 `#EFAFC6`** 作为点缀色（心形图标、在线状态、徽标、标题下划线等），仅用于情感化点缀，不作为大面积底色或主按钮色。

### 3.3 组件映射表（需求 1/2/4）

| 现有实现 | 替换为 AntD |
| --- | --- |
| `.btn-primary` / `.btn-ghost` / 裸 `<button>` | `<Button type="primary|default|text|dashed" danger>` |
| `.chip`（标签胶囊） | `<Tag>` |
| `.input` / `.textarea` / `.select` | `<Input>` / `<Input.TextArea>` / `<Select>` |
| 手搓切换器 | `<Switch>`、`<Radio.Group>`、`<Segmented>`、`<Checkbox>` |
| 手搓 Tab（如 Config/Inner 的 TABS） | `<Tabs>` |
| `.glass` 卡片 | `<Card>`（统一样式） |
| 手搓遮罩确认框 | `<Modal>` / `Modal.confirm` / `<Drawer>` |
| 表格 | `<Table>` / `<List>` |
| 进度条/情绪条（Inner 的 Bar） | `<Progress>` |
| 筛选/下拉 | `<Select>` / `<Segmented>` |
| 时间/日期 | `<DatePicker>`、`<TimePicker>`（按需） |
| 空状态 | `<Empty>` |
| 加载态 | `<Spin>` / `<Skeleton>` |
| 顶部在线状态徽标 | `<Badge status="success|default">` |
| 手绘 SVG 图标 | 保留 `NavIcon`（作为 Logo/吉祥物点缀），通用图标改用 `@ant-design/icons` |

### 3.4 反馈体系（需求 3）

- `window.alert` → `message.success` / `message.error` / `message.info` / `message.warning`
- `window.confirm` → `Modal.confirm`（或 `<Popconfirm>` 用于表格行内删除）
- `window.prompt`（Config 插件 id 输入）→ `<Modal>` + `<Input>` 或 `<Drawer>` + 表单

统一通过 AntD 的 `<App>` 上下文（`App.useApp()`）获取 `message` / `modal` 实例，保证静态方法能吃到主题。

### 3.5 文字体系（需求 5）

创建共享组件 **`PageHeader`**（`components/PageHeader.tsx`），全站统一：

| 层级 | 组件 | 用途 |
| --- | --- | --- |
| 页面标题 | `<Typography.Title level={4}>` | 每页顶部标题（含可选图标） |
| 页面说明 | `<Typography.Text type="secondary">` | 标题下方的说明文字 |
| 区块标题 | `<Typography.Title level={5}>` | 卡片内区块标题 |
| 正文 | `<Typography.Text>` / `<Typography.Paragraph>` | 普通文本 |
| 弱化说明 | `<Typography.Text type="secondary" style={{fontSize:12}}>` | 提示、注脚 |

所有页面顶部统一使用 `PageHeader`，避免各页标题字号/颜色不一致。

### 3.6 功能分区与布局（需求 6）

`AppShell` 从「顶部平铺导航」改为 **AntD `Layout`（Sider 分组菜单 + Header + Content）**：

- `Layout.Sider`：可折叠侧边栏，`Menu` 使用 `items` 分组（`Menu.ItemGroup`）：
  - **概览**：仪表盘
  - **机器人**：机器人管理
  - **对话与记忆**：聊天管理、记忆管理、知识库、定时任务、表情包库
  - **人格与成长**：内心
  - **系统**：配置、插件、日志、用量
- `Layout.Header`：左侧 Logo + 「Rabbit Robot」标题（保留 `home-hero.jpg` 头像）；右侧在线状态 `Badge`、「停止服务」按钮、「Gitee」链接（Manager 模式下保留返回启动页按钮）。
- `Layout.Content`：可滚动内容区，内边距统一。
- 导航项 `to` 继续拼接 `shellPrefix`，激活态由 `Menu` 的 `selectedKeys` 依据当前路由推导，保持双态路由不变。
- 停止服务确认框由手搓遮罩改为 `<Modal>`。

### 3.7 动画（需求 7）

- AntD 组件自带过渡（Menu 折叠、Modal、Tabs、Collapse、Drawer 滑动、Switch、Progress）。
- 自定义 CSS 动画仅保留少量、克制：
  - 页面内容进入淡入上移（`fade-in-up`，0.3s ease）
  - 卡片 hover 轻微上浮 + 阴影（`hover:-translate-y-0.5 transition-shadow`）
  - 吉祥物柔和浮动（保留现有 `floaty`，降低幅度）
  - 在线状态呼吸点（保留 `pulse-dot`，降低透明度幅度）
- 删除旧的高饱和发光、大面积模糊色块装饰，改为极淡的底色渐变或纯色。

---

## 4. 任务拆解

### 阶段 0：基础脚手架（先行，单人完成，其余阶段的前置）

1. `client/package.json` 新增 `antd`、`@ant-design/icons` 依赖并安装（`npm install` 更新根 `package-lock.json`）。
2. 新建 `client/src/theme.ts`：导出 `themeConfig`（`theme.token` 见 3.2）与 `zhCN` locale。
3. 改造 `client/src/main.tsx`：外层包裹 `<ConfigProvider locale={zhCN} theme={themeConfig}><AntdApp>...`，`AntdApp` 内渲染 `<App />`。
4. 改造 `client/src/index.css`：精简为 Tailwind 指令 + 字体栈 + 少量动画；**暂时保留** `.btn/.chip/.input/.glass` 等旧类（等页面全部迁移后清理）。
5. 新建共享组件 `client/src/components/PageHeader.tsx`。
6. 改造 `client/src/App.tsx`：`AppShell` 改为 AntD `Layout`（Sider 分组 Menu + Header + Content），停止确认改 `<Modal>`，在线状态改 `<Badge>`；`DashboardRoutes` 路由逻辑保持不变。
7. 基础构建验证：`npm --workspace client run build` 通过。

### 阶段 1：页面逐批迁移（可并行，依赖阶段 0）

| 批次 | 文件 | 说明 |
| --- | --- | --- |
| A | `Dashboard.tsx`、`Logs.tsx`、`Usage.tsx` | 仪表盘/日志/用量 |
| B | `Launcher.tsx`、`Bots.tsx` | 启动页/多机器人 |
| C | `Config.tsx` | 最大文件，单批 |
| D | `Knowledge.tsx`、`MediaLibrary.tsx`、`Plugins.tsx` | 知识库/素材库/插件 |
| E | `Groups.tsx`、`Memories.tsx`、`Reminders.tsx`、`Inner.tsx` | 聊天/记忆/提醒/内心 |

每批的改造要求一致（见 4.3 验收标准）。

### 阶段 2：文档与版本

1. `VERSION` → `0.5.0`。
2. `server/package.json` 版本 → `0.5.0`（服务端对外暴露版本保持一致；`client/package.json` 同步 `0.5.0`）。
3. `README.md`：更新控制台截图描述/功能说明、技术栈（加入 Ant Design）、主题说明。
4. `RELEASE_NOTES.md`：顶部新增 `v0.5.0` 章节，说明 UI 重构内容。

### 阶段 3：验证与提交

1. 全量构建：`npm --workspace client run build` 通过（`tsc -b` + `vite build`）。
2. 可选冒烟：`npm run dev` 确认无运行时报错。
3. 清理 `index.css` 中不再使用的旧自定义类。
4. 分两次提交（见 5. 提交策略）。

---

## 5. 提交策略

> 已与需求方确认：**先提交现有在途改动，再单独提交 UI 重构**。

1. **提交 1（WIP 落盘）**：将当前未提交的 v0.4.3 之后在途改动（AI 生图插件、表情包素材库、识图增强、`MediaLibrary.tsx`、`image-hash.ts` 等）作为一次独立提交，信息如：
   `chore: 落盘 v0.4.3 后在途改动（AI 生图 / 表情包素材库 / 识图增强）`
   - 注意：`.qoder/` 目录属于本地知识库导出，**加入 `.gitignore`，不提交**。
2. **提交 2（UI 重构）**：`PLAN.md` + 前端 UI 重构 + `README.md`/`RELEASE_NOTES.md`/`VERSION` 作为一次提交：
   `feat(ui): Ant Design 化重构 — 统一组件/主题/交互与信息架构（v0.5.0）`

---

## 6. 验收标准（逐条对应需求）

| # | 需求 | 验收标准 |
| --- | --- | --- |
| 1 | 引入 AntD | `antd`/`@ant-design/icons` 已安装；所有交互组件均为 AntD 组件，无手搓替代实现 |
| 2 | 样式一致 | 按钮/筛选框/下拉框使用统一尺寸（`controlHeight=36`、统一 `size`、统一圆角），跨页面无宽高不一致 |
| 3 | 提示语 | 全站无 `window.alert/confirm/prompt` 残留，改用 `message`/`Modal.confirm`/`Popconfirm` |
| 4 | 弹窗 | 所有弹层使用 `Modal`/`Drawer`，无手搓遮罩层 |
| 5 | 文字统一 | 所有页面使用 `PageHeader` 与 `Typography` 标题/说明/正文层级 |
| 6 | 功能区分 | 导航改为分组侧边菜单，信息架构清晰 |
| 7 | 动画 | 页面有克制的进入/悬停过渡动画，体验明显优于现状 |
| 8 | 主题色 | 主色为低调鸢尾紫，无高饱和大面积底色；吉祥物与樱花粉点缀保留二次元特色 |
| 9 | 文档 | `README.md`、`RELEASE_NOTES.md` 已更新 |
| 10 | 提交 | 分两次提交，历史清晰 |

---

## 7. 阻塞项与风险

| # | 阻塞/风险 | 状态 | 处理方案 |
| --- | --- | --- | --- |
| 1 | 未提交 WIP 与重构文件重叠（App/api/Config/Usage/package-lock） | ✅ 已解决 | 先提交 WIP，再重构 |
| 2 | `Config.tsx`（3766 行）单文件重构工作量大、易引入类型错误 | ✅ 已解决 | 单批处理 + `tsc` 强校验，最终 0 类型错误 |
| 3 | AntD 与 Tailwind preflight 冲突 | ✅ 已解决 | 不引入 antd reset.css，仅用组件级 CSS-in-JS，构建通过 |
| 4 | 双态路由（Manager/子机器人）迁移后导航错位 | ✅ 已解决 | 保持 `shellPrefix`/`rootPath` 逻辑，Menu `selectedKeys` 由路由推导，冒烟验证通过 |
| 5 | 免费模型额度可能耗尽触发付费模型接管 | ℹ️ 提示 | 属预期行为，按结果继续验收 |
| 6 | `.qoder/` 知识库导出目录被误提交 | ✅ 已解决 | 加入 `.gitignore` |

> 阻塞项记录原则：新增阻塞即补记于此；提交前必须全部标记为已解决。

---

## 8. 执行约定

- 每批改造完成后运行 `npm --workspace client run build`（或至少 `npx tsc -b` + `vite build`）自检。
- 不修改 `api.ts` 的类型与请求语义，仅整理导入/新增必要的 UI 辅助类型。
- 后端文件（`server/**`）在本次重构中不修改。
