# 架构

## 总览

桌面基础模板已迁出本仓库，独立维护于 [Delta1035/electron-desktop-template](https://github.com/Delta1035/electron-desktop-template)（本地同级目录 `../electron-desktop-template`，ADR 0016 补充）；DevHub 不依赖模板。DevHub 中适用于任何桌面应用的基础设施改动（CI、发布、提交校验等）需手动同步到模板仓库。提取方案见 `docs/DESKTOP-TEMPLATE.md`，模板标识与初始化方式见 ADR 0017。

```
devhub/                        pnpm monorepo
├── apps/desktop/              Electron 桌面客户端
│   ├── e2e/                   Playwright E2E：驱动构建产物，每个测试独立 userData（ADR 0001 补充）
│   │   ├── support/           测试夹具与基础设施（fixtures, port-fixtures, diagnostics, web-app）
│   │   ├── features/          业务功能用例（projects, scripts, groups, schedules, workspaces）
│   │   ├── process/           进程与端口用例（runs, ports, orphans, terminal, shell）
│   │   ├── remote/            远程访问与移动适配用例（remote, remote-web, remote-web-mobile）
│   │   └── system/            系统与生命周期用例（navigation, settings, history, quit 等）
│   └── src/
│       ├── main/              主进程（Node）
│       │   ├── index.ts       应用生命周期：单实例、托盘、窗口
│       │   ├── single-instance.ts Linux 失效单实例锁的安全恢复
│       │   ├── window.ts      主窗口（无系统边框，关闭 = 隐藏到托盘）
│       │   ├── window-controls.ts  自制标题栏的窗口按钮处理器与状态推送（ADR 0010）
│       │   ├── tray.ts        托盘菜单
│       │   ├── ipc.ts         把 DevhubApi 自动映射为 IPC 通道；ShellApi 处理器
│       │   └── core/          ★ 业务核心，不依赖 Electron
│       │       ├── devhub-core.ts   组装各服务，实现 DevhubApi
│       │       ├── api-result.ts    IPC 与远程共用的 IpcResult 信封
│       │       ├── remote/          远程 HTTP API：鉴权、remote.json、服务与生命周期（ADR 0022）
│       │       ├── storage/         通用 JSON 存储（见 ADR 0002）
│       │       ├── projects/        项目注册与持久化
│       │       ├── workspaces/      工作区：扫描目录发现项目、同步规则（ADR 0018）
│       │       ├── detectors/       脚本探测器：每种项目类型一个文件
│       │       ├── scripts/         按项目扫描脚本（listScripts）
│       │       ├── process/         进程管理：PTY、杀进程树、RunManager、输出缓冲（ADR 0003）
│       │       ├── env/             子进程环境：Windows 读注册表、Linux 捕获登录 shell（ADR 0024）
│       │       ├── events/          事件总线：把 core 事件分发给各传输层（ADR 0004）
│       │       ├── editors/         检测并启动外部编辑器（VS Code / IDEA）
│       │       ├── shells/          检测可用的交互式 shell，Git Bash 启动文件（ADR 0005）
│       │       ├── terminals/       检测并启动系统终端（Windows Terminal / GNOME Terminal 等），不受 DevHub 管理
│       │       ├── groups/          批量执行：任务存储、继续条件、执行器（ADR 0006）
│       │       ├── settings/        核心设置（settings.json）（ADR 0007）
│       │       ├── ports/           推断脚本端口、查找占用进程、启动前冲突检测
│       │       ├── health/          运行中脚本的就绪检查：启动中 / 就绪 / 无响应（ADR 0011）
│       │       ├── history/         运行历史、异常中断恢复与每次运行的持久化日志（ADR 0015）
│       │       ├── schedules/       定时任务：规则计算、schedules.json 持久化与触发（ADR 0032）
│       │       ├── repositories/    多平台仓库：平台适配器、同步缓存、绑定/克隆与凭据抽象（ADR 0034）
│       │       ├── net/             本地端口连通性检测、HTTP 检查
│       │       └── fs/              文件系统小工具；finder.ts：按候选位置查找已安装程序
│       ├── preload/           暴露 window.devhub（DevhubApi）、window.devhubEvents（事件订阅）与 window.devhubShell（ShellApi）
│       └── renderer/src/      React UI
│           ├── api/           ★ UI 访问核心的唯一入口
│           ├── features/<x>/  按功能组织：组件 + hooks（projects、scripts、schedules、terminal）
│           ├── components/ui/ shadcn 生成的组件（由 CLI 管理，不手改）
│           └── lib/           工具函数
├── apps/mobile/               Expo 原生客户端骨架（Expo SDK 57 + expo-router，ADR 0028），以后 Expo 客户端的基础；当前 Android 以 Capacitor 为准（ADR 0027）
│   └── src/
│       ├── app/               页面（基于文件的路由）：连接页、项目列表、脚本列表、日志
│       ├── api/               ★ 页面访问桌面端的唯一入口：expo/fetch 适配 shared 远程客户端，Token 存 expo-secure-store
│       ├── features/<x>/      TanStack Query hooks 与可测试的纯逻辑（日志文本、运行状态）
│       └── lib/               主题颜色、列表占位
├── apps/mobile-capacitor/     Android 客户端：Capacitor 8 包装 renderer 的网页构建（ADR 0027）
├── apps/website/              官网与使用文档（VitePress，中英双语，部署到 GitHub Pages，ADR 0020；构建后 `verify` 检查中文搜索与旧 /zh/ 跳转；Vite 经 overrides 提升到 6.x，ADR 0025）
└── packages/shared/           平台无关：API 契约、领域模型（zod schema）、错误类型
```

## 核心原则：API 契约 + 可替换传输层

```
React UI ──> @renderer/api ──> DevhubApi (packages/shared)
                                   │
              桌面: preload ─IPC─> ipc.ts ─┐
            远程(M4): HTTP/SSE client ──> http server ─┤
                                                         └─> core (createDevhubCore)
```

- `DevhubApi`（`packages/shared/src/api.ts`）是 UI 与核心之间唯一的契约；所有方法返回 Promise。
- `core/` 实现该契约，与传输方式无关，依赖通过参数注入，因此可直接单元测试。
- IPC 层和 preload 根据 `devhubApiMethods` 自动生成，新增方法无需手写通道。
- 网页版（手机）复用同一份 renderer（ADR 0022 补充）：`vite.web.config.ts` 构建到 `out/web`，由远程服务托管（`core/remote/static-files.ts`）；终端（xterm）与设置页用 `React.lazy` 按需加载，网页版另把 React 与其他常用库分包，`md` 以下侧栏为抽屉（ADR 0022 补充 #18）。`@renderer/api` 在没有 preload（`window.devhub`）时改用 shared 的 `createRemoteClient`（`api/remote-connection.ts`：令牌取自 `#token=` 并存 localStorage `devhub.remoteToken`），`features/remote/remote-gate.tsx` 在 `GET /api/v1/session` 接受令牌前显示连接页，并设置 `access.terminal`。界面按 `access.manage` / `access.terminal` 隐藏远程不允许的操作；新增会改变主机上运行内容的入口时，同样要按 `access` 判断。
- Android 客户端（ADR 0027）：`apps/mobile-capacitor` 只放 `capacitor.config.ts`（`webDir` 为 `../desktop/out/capacitor`：`vite.web.config.ts` 的 `capacitor` 模式，只比网页版多放宽 CSP 的 `connect-src` 以便连接用户指定的桌面端；`androidScheme: 'http'`，不启用 `CapacitorHttp`，它会破坏 SSE 流式读取）与提交进仓库的 `android/` 原生工程（`network_security_config` 允许明文 HTTP，关闭备份），不另写 UI；`pnpm --filter @devhub/mobile-capacitor sync` 按该模式构建并 `cap sync`。`@renderer/api` 以原生桥注入的 `window.Capacitor` 识别 App：`remote-connection.ts` 的地址与 Token 存储由调用方注入（网页版 `web-storage.ts`：同源 + localStorage；App `native-app.ts`：Keystore 安全存储，并处理返回键——先关闭打开的浮层，否则退到后台），`native-app.ts` 只在 App 中动态加载；ESLint 禁止 `@renderer/api` 之外 import Capacitor 插件。App 的连接页多一个地址输入框，用 shared 的 `readConnectForm` 解析整段连接地址，也可以「扫码连接」（`native-app.ts` 的 `scanQrCode`，`@capacitor/barcode-scanner`）。Android 图标与启动画面由 `apps/desktop/scripts/generate-icons.mjs` 生成。WebView 从 `http://localhost` 跨域访问远程 API：`core/remote/cors.ts` 只对该来源加 CORS 头（含错误响应与 SSE）并应答 `OPTIONS` 预检，其他来源的预检返回 403。之后的 Expo 原生客户端（`apps/mobile`，骨架已完成，ADR 0028）只复用 shared 的类型、`createRemoteClient` 与 `readConnectForm`。
- Android 在线更新（ADR 0030）：App 显示与所连桌面端同版本的网页包。远程会话带 `appVersion`；`@renderer/api` 的 `appUpdates`（`api/app-update.ts`，只在 App 中非空）在会话被接受后调用 `native-live-update.ts`（Capawesome Live Update，动态加载）：按 shared `planLiveUpdate` / `checkLiveUpdate` 从对应 Release 读清单（`CapacitorHttp`，GitHub 下载地址不带 CORS 头）、下载并校验签名、`setNextBundle`，由 `features/remote/app-update-banner.tsx` 提示重启；`RemoteGate` 渲染后调用 `ready()`，否则 10 秒后回滚。网页包与清单由 `scripts/live-update-bundle.mjs` 在 Release 中生成并签名，原生兼容下限在 `apps/mobile-capacitor/live-update.json`。
- 远程 HTTP（`core/remote/`，ADR 0022）：`remote-server.ts` 用 `node:http` 把 `devhubApiMethods` 映射为 `POST /api/v1/<method>`（请求体 `{ args }`，上限 1 MB），依次检查失败次数限速、Bearer Token、shared 的 `remoteAccess` 分级与 JSON 类型，再调用与 IPC 相同的 `api` 对象，返回同一 `IpcResult` 信封（`api-result.ts`）。`GET /api/v1/events`（`event-stream.ts`）以 SSE 推送全部 core 事件：订阅后先发 `ready`，15 秒心跳，单连接积压超过 4 MB 即断开；服务关闭时主动结束所有事件流并取消订阅。`remote-host.ts` 由 `createDevhubCore` 创建，按 `remote.json`（`remote-config.ts`，首次读取时生成 Token）决定是否监听，启动失败只记录日志；`dispose` 时最先关闭。远程配置经 `getRemoteState` / `updateRemoteConfig` / `regenerateRemoteToken`（级别 `local`）读写：`remote-host.ts` 串行执行，每次修改校验后保存并重启服务（新 Token 因此断开旧连接），监听失败（端口占用、地址不可用）记为状态而不抛出；监听地址只能是本机网卡地址（`network-addresses.ts`，排序：Tailscale → 局域网私有地址 → 其他 → 代理虚拟网卡 `198.18.0.0/15`，各组内 IPv4 在前；虚拟网卡在设置页标注手机通常无法访问）、`127.0.0.1` 或 `0.0.0.0`。设置页「远程访问」（`features/settings/remote-section.tsx`）只在桌面端显示（`shell` 非空），二维码内容为 shared `remoteConnectUrl`（Token 在 `#` 片段中，ADR 0023），由 `uqr` 编码、React 绘制 SVG。
- 移动端导航：`App` 挂载时订阅工作区查询；返回前台时重扫，打开窄屏抽屉时不重复重扫。窄屏项目行只挂载按钮与更多菜单入口，菜单操作在打开时才挂载；宽屏保留右键菜单、更多操作和编辑器按钮（已移除悬浮卡片以避免遮挡与误触）。
- 窄屏侧栏首次展开时先显示静态骨架，Sheet 的进入动画结束后才挂载真实侧栏；取消展开后仍保留骨架状态，再次打开可继续等待动画。真实侧栏挂载过一次后，后续打开直接显示内容；偏好减少动态效果时立即显示内容。
- 功能导航布局（#117）：`features/sidebar/sidebar.tsx` 只承载「项目」「批量」「运行中」三个稳定入口及选中态/运行数量提示；项目列表与详情由 `features/projects/project-workspace.tsx` 在右侧内容区组合，批量由 `BatchWorkspace` 自持列表与详情，运行中由 `features/runs/running-workspace.tsx` 展示脚本和批量任务。窄屏抽屉只挂载功能导航，选择入口后关闭，桌面端与远程网页共用同一布局。
- 仓库导航（#150）：侧栏新增「仓库」入口，`features/repositories/` 提供连接管理、仓库搜索筛选、详情、待办与克隆/绑定流程；远程端只展示只读仓库信息，本地操作通过 `shell` 可用性隐藏。
- 功能导航与项目列表布局（#120）：桌面端左侧功能导航栏为 56px 紧凑图标栏，保留图标、角标提示与右侧悬浮提示（Tooltip）；项目列表宽度调整（`useResizableWidth`）移入 `features/projects/project-workspace.tsx` 的项目列表区，持久化键为 `devhub.projectListWidth` 并兼容旧键；全局搜索弹窗基于设计令牌统一浅色与暗色模式。

这些边界由 ESLint 强制（见根目录 `eslint.config.mjs`）。

### 前端状态与逻辑解耦（面向 AI 协作与高可测性）

- **业务逻辑与视图解耦（Headless 优先）**：UI 组件（`features/<x>/`）只负责结构布局、样式呈现与事件绑定（受控属性进，Action 触发）。复杂状态机、数据计算、筛选过滤与异步流程必须抽离为独立于 React 生命周期的纯 TS 模块（纯函数、纯类或外部 Store），严禁在组件或自定义 Hook 中滥用 `useState`/`useEffect` 堆砌业务。
- **纯逻辑单测先行（TDD 闭环）**：前端独立的纯逻辑模块必须编写 Vitest 单元测试并纳入 `pnpm check`；通过毫秒级单测为 AI 协作提供确定性闭环，避免日常开发调试依赖高成本的 Playwright E2E（E2E 仅作为发版与关键链路冒烟防线）。
- **契约与服务端状态**：与核心的交互严格通过 `@renderer/api` 与 TanStack Query 进行数据查询与缓存失效，契约与领域模型由 `packages/shared` 单一事实来源约束。

### 错误处理

- 预期内的失败在 core 中抛出 `DevhubError(code, message)`（`packages/shared/src/errors.ts`）；`message` 面向用户，直接显示在 UI。
- IPC 上传输 `IpcResult` 信封 `{ ok, value | error }`，preload 解包后在 renderer 抛出干净的 `Error`（避免 Electron 给错误信息加前缀）。
- 非预期异常在主进程记录日志，以 `INTERNAL` 返回。

### Expo 原生客户端（`apps/mobile`，ADR 0028）

- 后续方案的骨架：当前 Android 客户端是 Capacitor（`apps/mobile-capacitor`，ADR 0027）；Expo 客户端恢复开发时在此基础上继续。
- 只共享 `packages/shared`（契约、`createRemoteClient`、`OutputCursor`、`stripAnsi`），UI 是独立的 React Native 页面，不复用 renderer。
- `src/api/`：`remote.ts` 用 `expo/fetch`（可流式读取响应体，SSE 依赖它）实现 shared 的 `FetchFn`；原生 `TextDecoder` 不一定支持流式解码，`utf8-chunks.ts` 把跨分块的多字节字符留到下一块再解码。连接地址的解析（`readConnectForm`，解析地址或整段 `remoteConnectUrl`，ADR 0023）在 shared 的 `connect-input.ts` 中，与 Capacitor 连接页共用。`connection-provider.tsx` 启动时读取 secure-store 中保存的连接并调用 `session()` 校验，Token 被拒（401）时清除并回到连接页；`events.onReady` 时让全部查询失效（断线期间的事件不会补发）。
- 页面由 `Stack.Protected` 按连接状态切换（`connect` ↔ 其余页面）。事件同步（`run-updated` / `run-removed` / `projects-updated`）在根布局挂载一次；日志页先订阅再取快照，快照到达前暂存实时片段，用 `OutputCursor` 拼接，`LogText`（`packages/shared/src/log-text.ts`）去掉 ANSI 并按 `\r` 改写当前行，手机端最多保留 128 KB。
- 手机端不提供交互式终端和本机专属操作（`local` / `terminal` 级别的方法）。
- ESLint：`apps/mobile` 禁止 import Electron 和 Node 内置模块；`src/api` 之外禁止直接 import `expo/fetch`、`expo-secure-store`。可测试逻辑放在不依赖 React Native 的 `.ts` 文件中，用 Vitest 测试，纳入 `pnpm check`。
- `android/` 由 `expo prebuild` 生成，不提交；明文 http 由 `expo-build-properties` 的 `usesCleartextTraffic` 开启。

### ShellApi：仅桌面端可用的能力

原生对话框、用系统浏览器打开链接、自动更新（`main/updater.ts`，ADR 0009）、窗口控制（自制标题栏，`main/window-controls.ts`，ADR 0010）等只在本机有意义的能力放在 `ShellApi`（`window.devhubShell`），不进入 `DevhubApi`。
UI 通过 `@renderer/api` 的 `shell` 访问；远程客户端中它为 `null`，UI 需据此隐藏相关入口。
ShellApi 的通道在 `shellChannel` 中手动定义（数量少，不走自动映射）。
`openProjectFolder(projectId)` 在系统文件管理器中打开项目目录：renderer 只传 id，路径由 `core/shell/project-folder.ts` 从项目注册表查出并确认是目录，再交给 `shell.openPath`。

更新安装入口通过注入的清理函数等待 `core.dispose()` 成功，再调用 `quitAndInstall()`；不能仅依赖 `before-quit`，因为 electron-updater 会先启动安装再请求退出。清理失败不安装。
Linux 已打包版本由 `APPIMAGE` 或 electron-builder 写入 `resources/package-type=deb` 判断更新支持；electron-updater 按安装格式选择 AppImageUpdater 或 DebUpdater。deb 下载校验使用 Release 的 `latest-linux.yml`，安装通过系统授权执行。
自动更新错误携带出错阶段（`check` / `download` / `install`）；`main/updater.ts` 为 `autoUpdater` 挂载 `logger` 缓冲最近错误日志，将 `pkexec` 等命令的 stderr 摘要附入错误状态，并在 Linux deb 安装失败时提供手动 `dpkg -i` 提示与直接重试安装入口。

## 质量与诊断

- `pnpm check` 包含格式、架构 lint、类型检查和测试；E2E 驱动真实 Electron 构建产物。
- 主进程在 Electron ready 前不因重复启动提前创建窗口，由正常启动流程在 ready 后显示。Linux 单实例锁失败时，仅清理由本机已退出 PID 持有且链接未被替换的 `SingletonLock` / `SingletonSocket` / `SingletonCookie`，再重试一次；无法恢复时显示启动错误，活实例的重复启动仍只激活原窗口。
- 主进程诊断（#60）：`main/main-logger.ts` 提供零依赖轮转文件日志（`userData/logs/main.log`，5MB × 5）并桥接 `console.*`；`main/diagnostics.ts` 在 ready 前启用 `crashReporter`（仅本地 minidump，不上传）、监听 `uncaughtException` / `unhandledRejection` / `render-process-gone`（限频自动 reload） / `child-process-gone`，在 `createDevhubCore` 规范化状态前检测上次异常退出并附最新 minidump 路径，并每 5 分钟记录 `app.getAppMetrics()`、`process.memoryUsage()` 与 `core.diagnostics()`（活跃运行数、pty、事件监听数与 SSE 连接数）。
- E2E 从启动起捕获 Electron stdout / stderr；失败或关闭超过 10 秒时保存退出状态与系统进程快照至 `test-results`，随 CI 失败产物上传。诊断不扩大测试超时，也不吞掉活应用的关闭错误。
- E2E 默认以 `DEVHUB_E2E_HEADLESS=1` 启动：主进程不显示主窗口与手机网页窗口，避免弹窗抢占本机焦点；验证真实窗口可见性的用例用 `launchDevhub({ headless: false })` 显式有界面，`DEVHUB_E2E_HEADLESS=0 pnpm e2e` 可全局临时看界面（#180）。隐藏窗口仍可被 Playwright 驱动并正常截图。
- CI 的独立依赖审计任务展示全部依赖告警并保存原始 JSON；目前为报告模式，网络或格式错误仍失败（ADR 0012）。
- 提交信息由 husky `commit-msg` 钩子与 CI `commit-messages` 任务校验（`scripts/commit-msg.mjs`）；`pnpm release` 经 `apps/desktop` 的 `version` 生命周期调用 `scripts/changelog.mjs` 生成 `CHANGELOG.md` 段落，Release 工作流以其作为 Release 正文（ADR 0026）。仓库根的 `scripts/*.mjs` 是零依赖 Node 脚本，测试为同名 `*.test.mjs`（`node --test`，包含在 `pnpm test` 中）。
- 发版保护：`pnpm release` 先运行 `scripts/release-guard.mjs`，要求当前在 `main`、工作区干净、与 `origin/main` 完全同步，且最新的 `v*` tag 在 HEAD 的历史中，否则报错退出（#63）。发版提交必须落在 main 上，否则 `git describe` 找不到上一个 tag，下一次的 CHANGELOG 会重复列出已发布的提交。
- Android APK（ADR 0029）：`ci.yml` 与 `release.yml` 的 `android` 任务在 Ubuntu 上用 JDK 21 执行 `mobile-capacitor sync` 与 `assembleRelease`；版本号由 `android/app/build.gradle` 从 `apps/desktop/package.json` 计算，签名 keystore 只来自 GitHub Secrets（`ANDROID_KEYSTORE_BASE64` 等），推 tag 时缺少即失败；APK 以 `DevHub-<版本>.apk` 随安装包进入校验和、构建来源证明与草稿 Release。该任务是 DevHub 专有的，不同步到桌面模板仓库。
- Linux 安装包固定在 GitHub Actions `ubuntu-22.04` 构建，原生模块的 GLIBC 需求不得高于 2.35；`scripts/verify-linux-package.mjs` 检查打包后 `pty.node` 的符号版本，并通过打包后的 Electron 实际加载它。不要把桌面 Linux 构建改回会漂移系统版本的 `ubuntu-latest`。

## 领域模型（`packages/shared/src/domain.ts`）

| Group | 批量任务：跨项目的一次性/持续脚本列表，并行或串行（带完成/就绪条件）；存于 `groups.json` |
| Run | 终端标签里的一个进程：`script`（识别出的脚本）或 `shell`（交互式终端）；状态、PID、退出码 |
| `.devhub.yaml` | 项目内可选配置：自定义脚本（ADR 0008）、项目级环境变量 `env` 与启动行为 `start`（ADR 0041），由 `detectors/config-detector.ts` 读取；项目设置通过 `core/projects/project-config-service.ts` 读写 |
| RunHealth | 运行中脚本的就绪状态：starting / ready / unhealthy，与 Run 分开推送（ADR 0011） |
| RunRecord | 脚本执行记录：running / finished / interrupted、时间、退出码、是否用户停止；存于 `run-history.json` |
| RepositoryConnection | 一个远端平台账号/实例，不含令牌；能力矩阵描述平台支持范围 |
| Repository | 远端仓库，含平台 remoteId、连接、命名空间与克隆地址；存于 `repositories.json` |
| RepositoryBinding | 远端仓库与本地 Project 的显式关联，不耦合删除 |
| WorkItem | 分配的 Issue、创建的 PR/MR 或请求评审的 PR/MR |

- 手动置顶：`Project` 与 `Group` 以可选的 `pinnedAt` 随各自 JSON 记录持久化；排序时置顶优先于活动状态与默认顺序。置顶 API 对已鉴权远程客户端开放，并通过 `projects-updated` / `groups-updated` 事件同步各端。

## 脚本探测

- `ScriptDetector { source, detect(dir) }`（`core/detectors/types.ts`）：不适用返回 `[]`；构建文件损坏时抛出面向用户的 `Error`。
- 新增项目类型 = 新增一个探测器文件，并加入 `detect-scripts.ts` 的 `createDefaultDetectors(platform)`。
- 需要平台信息的探测器（如选择 `mvnw` / `mvnw.cmd`）用工厂函数注入 `platform`，以便在任一系统上测试两个平台。
- 读取构建文件、判断文件存在的公共逻辑在 `detectors/fs-utils.ts`。
- `detectScripts` 并行执行所有探测器，失败的探测器转为 `warnings`，不影响其他结果。
- 脚本 id 形如 `<source>:<name>`，重新扫描保持稳定，供进程管理关联运行状态。
- 不缓存：每次 `listScripts` 都读磁盘。
- npm 包管理器按目录就近识别：每层优先 `packageManager`，其次 lockfile（pnpm / yarn / npm），最后 `pnpm-workspace.yaml`；当前目录缺失时最多查找 5 层父目录，检查含 `.git` 文件或目录的这一层后停止。仅继承包管理器，脚本仍来自当前子包并在子包目录执行；上级 package.json 损坏时返回探测警告。
- Gradle / Maven 多模块探测见 ADR 0013：Gradle 静态 `include` 与 `projectDir = file("相对路径")` 由 `gradle-settings.ts` 解析，子项目启动命令用完整任务路径；多项目根应用用 `:bootRun` / `:run` 避免启动其他子项目。Maven 由 `maven-pom.ts` 读取静态 XML 模块、直接插件声明和已扫描的直接本地父模块插件继承（尊重 `inherited=false`），最多扫描 3 层；应用模块分别提供构建依赖和启动脚本，聚合 POM 不提供启动，根应用含模块时用 `-N`。命令都使用根 wrapper 并在根目录执行，端口来自应用模块；动态声明可用 `.devhub.yaml` 补充。

- 项目配置的读写（ADR 0041）：`projects/project-config-service.ts` 提供 `readProjectConfig`（磁盘内容 + 解析结果或错误）、`validateProjectConfig`（只校验文本）、`writeProjectConfig`（校验通过才写盘，`.devhub.yaml` 或已存在的 `.devhub.yml`）与 `patchProjectConfig`（用 `yaml` 的 Document API 只改 `start` / `env`，保留注释与其余内容；文件无法解析时拒绝修改）。`ScriptService.find` 在每次启动前重新读取 `env` / `start`；文件无法读取时两者回退默认值，其他来源的脚本照常启动。

## 工作区（`core/workspaces/`，见 ADR 0018）

- `workspace-scanner.ts`：只读扫描，按构建文件判定项目，找到即不再深入；不跟随符号链接 / junction，最多读取 5000 个目录。返回 `unavailable`（根目录不可读）或带 `complete` 标记的结果；`readDir` 可注入以测试读取失败。
- `workspace-sync.ts`：纯函数，根据扫描结果规划增删。扫描不完整、根目录不可用、项目运行中或路径状态因权限 / I/O 错误无法确认时不移除；完整扫描后可移除已删除或不再符合项目条件的路径，已排除路径始终移除。
- `workspace-service.ts`：工作区存储与 API 实现；所有操作排队串行，并发重扫合并；通过 `ProjectService.addDiscovered` / `removeMany` 一次写入，移除的项目经注入的 `forgetProject` 清理历史。重扫也会校验手动添加项目的路径，确认不存在且没有运行中进程时移除，权限 / I/O 错误时保留。`removeProject`（DevhubApi）也由它实现，以便把被移除的工作区内项目记入 `excluded`。
- 路径比较统一用 `core/fs/path-compare.ts`（Windows 不区分大小写；`isWithin` 只把 `..` 段视为越界）。
- renderer：`features/workspaces/` 提供查询（查询即重扫，挂载与窗口聚焦时触发）、`projects-updated` 事件同步、项目列表与工作区设置对话框；项目条目在 `features/projects/project-item.tsx`（悬停详情 `project-summary.tsx`、右键菜单与触屏「⋯」菜单 `project-menu.tsx`（共用菜单项，动作在 `use-project-menu-actions.ts`）、移除确认与详情对话框 `project-dialogs.tsx`，对话框状态由 `project-list.tsx` 统一持有），由 `project-workspace.tsx` 与项目详情并列呈现。功能入口由 `features/sidebar/sidebar.tsx` 管理，侧栏宽度由 `features/sidebar/use-resizable-width.ts` 管理（拖动 / 方向键 / 双击复位，存 localStorage）。

## 进程管理（`core/process/`，见 ADR 0003）

- `pty.ts`：`PtySpawner` 接口 + node-pty 实现；命令经平台 shell 执行。
- 子进程环境（`core/env/`，ADR 0024）：不直接继承 DevHub 的环境，而是在每次启动前调用 `createLaunchEnvResolver`。Windows 读注册表 Environment，修复并补全 PATH（`windows-env.ts`，缓存 5 秒）；Linux / macOS 每个会话用 `$SHELL -ilc` 捕获一次环境（`shell-env.ts`）；失败时退回继承的环境。真正的 I/O 在 `env-readers.ts` 中，通过注入使用。RunManager、编辑器和系统终端统一使用解析后的环境。
- `process-killer.ts`：两阶段停止。Windows：Ctrl+C → `taskkill /T /F`；Linux：进程组 SIGTERM → SIGKILL。另有 `sweep` 清扫停止后仍存活的会话成员（Linux：SIGTERM → 500ms → SIGKILL；Windows 无法枚举根进程已退出的树，故为空操作）。
- `run-manager.ts`：对外 API 与输入校验；脚本每个只保留最新一次运行；交互式 shell 每个项目可多个（ADR 0005）；`dispose()` 停止全部运行。
- `run-entry.ts`：启动一个运行（spawn、输出缓冲最近 512 KB、退出时更新状态）；`stop-run.ts`：两阶段停止一个运行，并发停止共享一次结果，停止失败时恢复未退出运行的状态并允许重试。
- 停止：脚本先 `interrupt`（Ctrl+C / SIGTERM），shell 用 `hangup`（SIGHUP / `taskkill /T`）；超时后 `forceKill`，Linux 上同时扫描整个会话；结束时无论根进程是否已退出都执行一次 `sweep`（#187），因为 nginx 这类守护进程把 SIGHUP 当作重载，会比根进程活得久并继续占用端口。自然退出的运行不清扫。
- `batch-prompt.ts`：Windows 停止脚本时自动回答 cmd 的「终止批处理操作吗(Y/N)?」。
- `run-registry.ts` + `process-identity.ts`：把运行的 pid 与进程启动时间记入 `runs.json`，崩溃后下次启动发现仍存活的进程并提示用户处理。
- `createDevhubCore` 返回 `DevhubCore`（`DevhubApi` + `dispose`）；主进程在 `before-quit` 中等待 `dispose()`（最多 10 秒）。
- renderer 只传 id，命令由 core 重新扫描得到。
- 端口冲突策略（#86、#208）：`settings.portConflictPolicy` 默认为 `error`，`.devhub.yaml` 可覆盖为 `error` / `terminate`；推断端口仍只报告冲突。按用户要求，自动处理仅允许停止 DevHub 管理的运行，外部或未知监听者只报告，不再终止。RunManager 按脚本与端口排队，核验监听者后经正常运行停止流程处理受管进程，确认端口释放后才启动；身份变化、权限不足和释放失败均报告错误。
- 受阻启动的通知（ADR 0040）：冲突无论从哪条路径产生都由 core 发 `run-blocked`——`run-manager.ts` 的两个抛错点直接发射；客户端预检（`shared/start-script.ts`）先抛 `PortConflictError`，随后 fire-and-forget 调 `reportPortConflict`，core 用 `createPortGuard` 重新核验（端口已释放就静默）。主进程 `system-notifications.ts` 订阅该事件调用 Electron `Notification`（点击聚焦主窗口，`isSupported()` 为 false 时降级为仅应用内，同一 `projectId:scriptId` 15 秒内去重，每次冲突都发不按焦点过滤）；renderer 把同一事件写入通知中心（`useRunEventsSync`，不带 Toast）。文案统一出自 `shared/ports.ts` 的 `portConflictNotice`。

- 脚本环境与启动行为（ADR 0041）：`process/script-env.ts` 把启动环境、项目级 `env.values` 与脚本级 `env` 合成进程环境（`inherit: false` 时只保留启动必需的系统变量；Windows 变量名不区分大小写）。`start.checkPorts: false` 跳过端口检查与释放；`start.duplicate` 决定脚本已在运行时再次启动的结果：`error`（提示）、`restart`（先停止）、`reuse`（沿用）。两者的机器默认值是 `settings.checkPortsOnStart` / `settings.duplicateRunPolicy`（设置 → 进程），`start` 只记录本项目的覆盖，缺省字段跟随设置（ADR 0042）；唯一的解析点是 `ScriptService.find`，`RunManager` 与 `reportPortConflict` 只用解析结果，客户端预检（`shared/start-script.ts`）也用同一函数，关闭检查时不再发 `checkScriptPorts`。`patchProjectConfig` 里 `null` 表示删除覆盖，删空后整段 `start` 一并移除。

## 用编辑器打开项目（`core/editors/`）

- `editor-locator.ts`：按平台列出候选位置（PATH、注册表、Toolbox、默认安装目录），第一个存在的胜出；文件系统 / 注册表经参数注入，路径用 `path.win32` / `path.posix`，两个平台的查找逻辑在任何系统上都可测试。
- `editor-launch.ts`：可执行文件直接启动（不经 shell）；Windows 的 `.cmd` 启动脚本经 `cmd /d /s /c` 并加引号。以 detached 独立进程启动，不进入 RunManager。去掉 `ELECTRON_RUN_AS_NODE`，否则 VS Code（同为 Electron）会以 Node 模式启动。
- 系统终端（`core/terminals/`，`getSystemTerminal` / `openInSystemTerminal`）同理：`terminal-locator.ts` 按平台给出候选终端及「在目录中打开」的参数，第一个存在的胜出；复用 `launchDetached` 与 `launchEnv`，不隐藏窗口。
- 放在 `DevhubApi`（`listEditors` / `openInEditor`）而不是 ShellApi：启动进程不需要 Electron，逻辑可测试；renderer 只传项目 id 与编辑器 id，路径由 core 查出。

## 事件推送（见 ADR 0004）

- `DevhubEvents.subscribe` 独立于 `DevhubApi`：请求-响应走自动映射的 IPC，推送走 `devhubEventChannel`（主进程 `webContents.send` → preload → `@renderer/api` 的 `events`）。远程端改用 SSE（`GET /api/v1/events`，ADR 0022）。
- 事件：`run-updated`、`run-removed`、`run-output`（带流偏移量）、`run-health`（就绪状态，ADR 0011）、`history-updated`（历史处理完成，ADR 0015）、`group-updated`（批量任务进度）、`settings-updated`、`projects-updated`（工作区同步改变了项目或扫描结果，ADR 0018）、`repositories-updated`（连接、同步缓存或本地绑定变化，ADR 0034）、`run-blocked`（启动被端口占用挡住，ADR 0040）。
- 设置分两处（ADR 0007）：影响 core 行为的存 `settings.json`；纯显示偏好（深色/浅色/跟随系统模式、终端字号等）存 renderer 的 localStorage（`lib/appearance.ts`、`terminal-prefs.ts`）。全局消息与通知总线（`lib/notifications.ts`）统一协调即时 Toast 浮层与顶栏 Bell 通知中心沉淀。组件只用语义 token（`bg-primary`，运行状态用 `success` / `warning` / `info`），不写死颜色。renderer 用事件直接更新 TanStack Query 缓存（`useRunEventsSync`，在 App 挂载一次）。
- 终端：先订阅再取 `getRunOutput` 快照，用 shared 的 `OutputCursor` 去重拼接；core 中输出按 16 ms 合并后推送。
- renderer 的 `terminal-sessions.ts` 为每个运行保留一个 xterm 实例（切换标签只移动 DOM 节点，关闭标签时释放）；只有可见终端使用 WebGL。快捷键在 `terminal-keys.ts`，外观偏好（主题、字号、渲染方式）在 `terminal-prefs.ts`。

## 批量运行视图与安装目录

- 历史由 `core/history/run-history.ts` 串行保存，脚本启动确认前写入运行记录；恢复中断时保留未知结束时间和退出码。`history-log-store.ts` 原子保存每个 runId 的日志，`history-output.ts` 保留最近 512 KB UTF-8 输出。每秒检查点、退出时刷新；记录淘汰或清理时同步移除日志（ADR 0015）。
- renderer 的运行历史弹层提供清空与查看日志；日志对话框以纯文本显示，旧记录没有日志时显示不可用。移除项目清理其历史，并忽略仍在运行的旧进程之后发来的历史事件；不改变原有进程生命周期。

- `features/groups/group-detail.tsx` 展示任务运行详情（包含 `GroupProgressBar` 分段进度条、`GroupStepCard` 步骤时间线卡片与 `GroupOutputPanel` 嵌入式任务输出面板，纯逻辑与时间/条件格式化由 `packages/shared/src/group-format.ts` 提供），App 管理项目与任务选择；日志入口携带具体 `runId` 切换到项目终端。步骤卡片默认只显示项目、脚本、耗时与状态，等待条件、状态消息、进程信息和输出由「步骤详情」按钮展开；展开后 `StepOutput`（`features/groups/step-output.ts`）按 `OutputCursor` 拼接快照与实时片段，并用 shared 的 `LogText` 转成纯文本显示该步骤运行的输出（最多保留 512 KB）。
- `GroupRunState` 可选保存执行配置快照与每步 `reused` 标志，随最近结果持久化。流程状态与实时 Run / RunHealth 独立，停止使用最近执行配置，兼容旧历史（ADR 0006 补充）。
- 新建或编辑的批量步骤以 `executionKind` 区分 `oneShot` 与 `persistent`：前者等待退出码 0，后者等待输出、端口、HTTP 或延时就绪，并在就绪后继续监听 Run 退出事件。并行与串行都使用这套判定；旧步骤缺少类型时保持旧执行语义，编辑保存后写入明确类型。步骤分别使用 `completed` / `ready` / `stopped` / `failed`，包含持续步骤的启动流程使用批量状态 `ready`；持续任务异常退出后批量状态转为 `failed`。
- 「正在运行的批量任务」由 shared 的 `activeGroups(states, runs)` 从最近执行状态与实时 Run 推导（执行中，或执行结束但步骤的 `runId` 仍未退出），不新增 API；renderer 经 `features/groups/use-active-groups.ts` 用于侧栏常驻条、「批量」标签、标题栏与脚本行徽标。
- Windows 使用 NSIS 安装向导，`build/installer.nsh` 的 nsDialogs 目录页在浏览选择时更新输入框、手动输入时预览最终路径，统一规范新选目录为 `devhub` 尾目录，并保留原安装位置及静默升级路径（ADR 0014）。

## 多平台仓库管理（`core/repositories/`，ADR 0034）

- shared 定义 `RepositoryConnection`、`Repository`、`RepositoryBinding`、`RepositoryView`、`RepositoryDetail`、`WorkItem` 与 `Pipeline`；远端仓库不替代本地 `Project`，两者通过绑定关联。
- `adapters.ts` 注册 GitHub、Gogs、Gitee、Gitea、GitLab；forge 适配器共享实现但保留各平台 API 版本与分页参数，GitLab 独立处理 Namespace/Project、Merge Request 与 Pipeline。
- `provider-utils.ts` 校验实例地址：github.com 使用公共 API，其他地址要求 HTTPS（回环地址除外），拒绝 URL 内凭据、查询参数与片段。
- `http-client.ts` 负责 Bearer 请求、分页、超时与无令牌泄漏的错误映射；`repositories.json` 原子保存连接、仓库、绑定、工作项与 Pipeline 缓存。
- `repository-service.ts` 串行更新每个连接的缓存，读取全部成功后才替换，失败保留旧缓存并记录 `lastError`；远端仓库 ID 以连接内 remoteId 保持稳定。
- 令牌只由 `repository-token-vault.ts` 经 Electron `safeStorage` 加密保存；core 只依赖 `CredentialVault` 接口，Linux `basic_text` 与不可用安全后端会被拒绝。
- `clone-project.ts` 使用无 shell 的 git argv 和临时目录原子落地；HTTPS 令牌通过 `GIT_ASKPASS` 与子进程环境传入，不写入 URL、命令行或普通 JSON。克隆成功后注册本地项目并建立绑定。
- `DevhubApi` 的仓库查看方法可远程访问；连接、断开、克隆、绑定和解绑为 `local`。renderer 在远程端隐藏本地入口。

## 安全

- renderer 运行在 sandbox + contextIsolation 下，只能访问 `window.devhub` 与 `window.devhubShell`。
- 来自 renderer 的参数一律视为不可信，在 core 中用 zod 校验。
- 交给系统打开的 URL（ShellApi `openExternal`、`setWindowOpenHandler`）统一经 `core/shell/external-url.ts` 校验，只允许 http / https：链接可能来自不可信的进程输出。
- 远程 API 默认关闭；开启时必须 Token 鉴权（ADR 0022）。每个 `DevhubApi` 方法在 shared 的 `remoteAccess` 中标注 `read` / `control` / `terminal` / `local`，新增方法不归类则编译失败；`local` 永不远程开放，`terminal` 需单独开关。Token 存 `remote.json`，不进 `settings.json`（设置会推送给所有客户端）。

## GPUI 实验原型（独立项目）

- `apps/desktop-gpui/` 是独立 Cargo 项目（ADR 0033），`src/domain` 放 Rust 模型，`src/core` 放脚本发现、存储、PTY、批量任务和历史的原型实现，`src/ui` 与 `app_state.rs` 放 GPUI 界面和交互状态。它尚未接入 shared API 契约，也不进入现有 pnpm 构建与发布流程；正式客户端仍为 Electron。
- Rust 格式、编译和测试单独用 Cargo 验证；Electron E2E 不覆盖 GPUI。原型默认存储位置可能与正式客户端重叠，运行前必须按原型 README 隔离配置；GPUI UI、Windows 与数据兼容性待验收。

## 定时任务（`core/schedules/`，ADR 0032）

- `packages/shared/src/schedules.ts` 定义脚本/批量任务目标、单次/每天/每周/间隔/Cron 规则、冲突策略和最近结果；时间计算是纯函数，Cron 为标准 5 段、按本地时区计算。
- `schedule-service.ts` 使用 `schedules.json` 串行持久化，负责恢复启用任务、计算下一次执行、在停机恢复时跳过错过的计划，并通过注入的 `ScheduleTargetExecutor` 调用 `RunManager` / `GroupRunner`。
- 定时任务只在 DevHub 进程存活期间执行。目标已在运行时默认记录跳过；配置停止后重跑时先停止同一目标，再启动一次新运行。调度锁确保同一任务不会并发触发。
- `DevhubApi` 的定时任务方法由 IPC 与远程 HTTP 自动映射；`schedules-updated` 事件让 renderer 和远程客户端更新列表与最近结果。renderer 的 `features/schedules/` 只负责表单、展示和 API 绑定，规则转换与校验放在独立的 `schedule-draft.ts`。

## 会话恢复（`core/recovery/`，#174）

- `packages/shared/src/recovery.ts` 定义会话恢复原因（`update` / `crash` / `restart`）、可恢复条目（批量任务、独立运行脚本、交互式终端）以及选择/恢复结果契约；`DevhubApi` 提供 `getSessionRecovery`、`restoreSessionRecovery`、`dismissSessionRecovery`，并由 `session-recovery-updated` 事件同步。
- `session-recovery.ts` 监听 `run-updated` / `run-removed` / `group-updated` 实时将活跃任务（借助 `activeGroups` 去重批量任务覆盖的脚本）写入 `session-recovery.json`，空闲时保持磁盘无多余文件。`core.dispose(reason)` 在停止任何进程前先幂等冻结快照，确保更新（`update`）与正常退出（`restart`）能准确保留退出前任务；崩溃未执行 `dispose` 时保留现场（`crash`）。
- 恢复时校验项目、脚本、批量任务与可用 shell 是否仍存在；若崩溃遗留进程（`runRegistry.orphans()`）仍存活，一键恢复前先结束遗留进程树再按「批量任务 → 独立脚本 → 交互式终端」顺序重启选中项。renderer 的纯逻辑放在 `features/recovery/recovery-model.ts`，由 `RecoveryDialog` 在应用入口弹窗提示。

## 提示词库基础（开发中，#198）

- shared 定义提示词文档、模板替换与仓库标识纯逻辑；`core/prompts/` 提供 Markdown/YAML 编解码和串行本地文件存储。
- 提示词 CRUD、搜索与使用记录经本机 `DevhubApi` 访问；最近使用单独存于 `prompt-local.json`，仓库项目匹配通过已有绑定解析。`prompts-updated` 事件仅发本地 renderer，远程 HTTP 和 SSE 均拒绝提示词访问。
- 本地 renderer 的 `features/prompts/` 提供筛选列表、编辑、变量替换和复制；草稿状态与业务操作放在独立控制器中。Markdown 使用禁用 HTML 的 `markdown-it` 解析，只渲染允许的文本节点和标签，不加载图片（ADR 0036）。
- 手动 Git 同步复用安全凭据库，在隔离副本执行 fetch 和合并；受控 Git 环境禁用钩子及外部配置，发布使用可恢复事务。冲突处理在独立候选副本上校验后发布，并归档原始冲突现场；本地准备和发布使用串行锁，网络操作期间允许本地编辑并在发布前检查变化。
- Git 子进程设有超时，并在核心关闭时终止活动进程树；标准目录导入使用独立候选和可恢复事务，导出不覆盖已有目录。
- 导入在独立候选库中校验 ID、路径、UTF-8 和文件类型后以事务发布；导出创建新目录，不包含 Git 元数据或设备状态。编辑和删除可携带原始版本作并发校验，避免同步后用旧草稿覆盖新内容。使用方法见 `docs/PROMPT-VAULT.md`。

## 客户端指令管理（#205）

- `core/prompts/prompt-clients.ts` 在用户显式操作时管理 Claude Code 和 Codex 的全局指令文件，记录原始内容、启用项和可恢复的未完成操作；外部修改会阻止覆盖，解除管理时归档状态。共享契约及所有客户端方法仅允许本地调用（ADR 0037）。
- renderer 的 `prompt-client-controller.ts` 负责异步状态和变量校验，视图只绑定操作；保存库内容后需显式重新应用。E2E 为 Electron 注入独立的临时用户目录，避免访问真实客户端文件。

## 本机 MCP 管理（#206）

- `core/mcp/` 对 Claude JSON 进行保留无关原文的局部编辑，并在隔离目录通过 Codex CLI 处理 TOML；服务记录、客户端快照及未完成操作仅存本机，外部修改或同名冲突拒绝覆盖（ADR 0038）。
- shared 定义受 zod 校验的 MCP 类型，全部 MCP API 为 `local`；renderer 的无头控制器负责编辑和异步状态，视图提供按客户端启停与显式解除管理。使用说明见 `docs/MCP.md`。

## 本机 Skill 管理（#207）

- `core/skills/` 对 Claude Code 与 Codex 用户级 Skill 做显式导入、仓库安装、内容快照及按客户端启停。导入保留源文件；客户端同名冲突、外部修改和不安全文件拒绝覆盖，停用将目录移入客户端备份。未完成操作持久化并等待显式解除管理（ADR 0039）。
- 仓库获取复用受限 Git 进程；主副本以不可变目录存储，更新和卸载保留可恢复备份。shared 提供经 zod 校验的类型，全部 API 为 `local`；renderer 的无头控制器负责业务状态，视图负责交互。使用方法见 `docs/SKILLS.md`。

## 项目任务端口（#208，进行中）

- `core/ports/port-inventory.ts` 使用 Linux `ss` 或 Windows `Get-NetTCPConnection` 查询监听端口；`listening-port-service.ts` 将结果限制在已登记项目脚本声明或推断的端口，并通过 PID、进程树与启动身份识别受管任务。API 为 `local`，远程客户端不显示入口。
- 手动操作接受一次性快照中由用户单独或批量选定的可识别监听进程；操作前重验监听状态、启动身份和受保护进程，确认窗口说明进程树、其他端口与其他实例的影响。当前实例受管任务走正常停止流程，外部进程使用进程树终止器；批量遇错后停止继续并逐项报告，最后复查所选端口。系统可能隐藏部分占用者，结果不会把已选进程结束等同于端口释放；未识别或无法核验的进程不能选择。未声明或未推断的端口无法提前关联任务。
- 受保护端口保存在 `settings.json`，覆盖 TCP/UDP 的本地端口。`port-protection.ts` 在结束进程前核验进程树；Linux 对受管任务同时检查 PTY 会话，并将目标进程句柄与系统套接字 inode 交叉核对，跨网络命名空间或无法归属的套接字会保守拒绝。Windows 若受保护端口仍有活动套接字，因无法确认所有进程句柄而保守拒绝。设置写入与信号发送串行；停止、重启、批量、定时、残留清理及退出/更新均经保护检查，环境采集及 Git/MCP 后台命令的超时清理也使用受保护的停止流程。退出或更新被阻止时保留应用并允许解除保护后重试。

## 项目设置与关联批量任务（renderer `features/projects/`，#221～#223）

- 项目设置的每个分栏都绑定真实数据：编辑器、启动行为、环境变量通过 `use-project-config.ts` 读写 `.devhub.yaml`；「自定义脚本」输入时用 `validateProjectConfig` 实时校验，纯逻辑在 `config-editor-state.ts`；端口策略写全局设置；远程访问复用 `features/settings/use-remote` 的状态，不提供按项目的远程权限（访问按桌面端的令牌授权）。「自动滚动日志」是本机显示偏好，按项目存 localStorage，由 `TerminalSession` 在写入输出时保持视图位置。
- 项目详情的「任务」标签与项目设置的「关联批量任务」共用 `ProjectGroupList`：可用的操作由纯函数 `project-group-actions.ts` 根据 `activeGroups` 与客户端权限得出（启动 / 停止 / 在任务中心打开）。
