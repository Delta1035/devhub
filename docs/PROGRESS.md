# 进度

> 任务、计划与验证记录在 GitHub Issues 中管理（ADR 0021）。本文件只记录当前阶段、进行中的 issue 与已知问题，保持简短。2026-10-05 之前的详细记录见 [progress-archive.md](progress-archive.md)。

- 看板：[DevHub Roadmap](https://github.com/users/Delta1035/projects/2)
- 待办：[开放的 issue](https://github.com/Delta1035/devhub/issues)

## 当前阶段：v1.13.2 已发布（桌面 MVP、M4 与定时任务已完成）

桌面 MVP（项目/脚本管理、进程与终端、批量任务、工作区、设置、健康检查、运行历史）、M4 远程管理（远程 API、PWA、Android 客户端）与定时任务均已发布，最新版本 v1.13.2；CLI、Jira 与 Wayland 暂缓。

| Milestone                                                        | 内容                                               | Issue       |
| ---------------------------------------------------------------- | -------------------------------------------------- | ----------- |
| [桌面 MVP 发布](https://github.com/Delta1035/devhub/milestone/1) | 两平台升级验证、官网审计告警、提交校验与 CHANGELOG | #7～#11     |
| [M4-1 远程 API](https://github.com/Delta1035/devhub/milestone/3) | ADR、HTTP 自动映射、SSE 事件推送、设置页、E2E      | #12～#16    |
| [M4-2 PWA](https://github.com/Delta1035/devhub/milestone/2)      | HTTP / SSE 客户端、手机布局与托管                  | #17、18     |
| [M4-3 Android](https://github.com/Delta1035/devhub/milestone/4)  | Capacitor ADR（0027）、客户端壳、构建与发布 CI     | #19～21、30 |

### 进行中

> 每个 issue 单独一行，新条目追加到所属分组末尾；只改自己 issue 的那一行，避免并行分支在同一行冲突。

M4-1 远程 API（全部完成）：

- #12 已完成：远程 API 设计（ADR 0022）。
- #13 已完成：HTTP 服务。
- #14 已完成：SSE 事件推送。
- #15 已完成：设置页「远程访问」与配置 API、连接二维码（ADR 0023 引入 uqr）。
- #16 已完成：远程 E2E。

M4-2 PWA：

- #17 已完成：网页版复用桌面 renderer（用户选择），由远程服务托管，扫码即连接；远程不允许的操作已隐藏。
- #25 已完成：监听地址按 Tailscale → 局域网 → 其他 → 代理虚拟网卡（`198.18.0.0/15`，设置页标注）排序，二维码随之使用局域网地址。
- #18 已关闭（未真机验收）：窄屏侧栏改为抽屉、触屏「⋯」菜单、manifest 可安装（不加 service worker）、HTTPS 交给 `tailscale serve`（设置页与官网「手机访问」说明，二维码暂不生成 HTTPS 链接）、终端与设置页按需加载（首屏 gzip 330 → 185 KB）；补齐项目/批量/设置/历史页的窄屏布局、终端触屏滚动与移动端浮动状态栏。
- 未验证：真实手机经 Tailscale 安装与连接、经 `tailscale serve` 时 SSE 不被缓冲（本机未装 Tailscale）；远程相关代码尚未在 Linux 真机上运行（CI 的 Ubuntu 会跑单元测试与 E2E）。

M4-3 Android：

- #19 已完成：先用 Capacitor 包装网页版，Expo 原生客户端推迟（ADR 0027）。
- #20 已完成（v1.4.0）：`apps/mobile-capacitor`（Capacitor 8，`io.github.delta1035.devhub`）：连接页可填地址、粘贴或扫描连接地址，地址与 Token 存 Keystore，返回键先关浮层再退到后台；远程服务只对 `http://localhost` 开放 CORS；App 用单独的构建模式放宽 CSP 的 `connect-src`。
- #21 已完成（v1.4.0）：CI 每个 PR 构建未签名 APK；推 tag 后草稿 Release 含签名的 `DevHub-<版本>.apk` 与网页包（已验证）；版本号随桌面端（ADR 0029）。
- #30 已完成：保留按 Expo 方案做的原生客户端骨架（`apps/mobile`，ADR 0028）作为以后 Expo 客户端的基础；Capacitor 目录改为 `apps/mobile-capacitor`。
- #32 已完成（v1.4.0）：App 跟随所连桌面端的版本在线更新网页包（ADR 0030）；已用真实 GitHub Release（v1.4.0）验证下载、签名校验与切换。
- #35 已完成（v1.4.0）：设置页「复制连接地址」。
- #36 已完成（v1.4.0）：Android 图标与启动画面由桌面端 SVG 生成。
- #37 已完成（v1.4.0）：App 内扫码连接（`@capacitor/barcode-scanner`，不依赖 Google Play 服务，minSdk 26）；实际识别待真机验证。
- #41 已完成：桌面端早于 1.4（不支持 App 的 CORS）时，App 提示升级桌面端，而不是「检查网络」（真机反馈）。
- #47 已完成：连接检查 10 秒超时（此前桌面不可达且丢包时一直「正在连接…」，真机反馈），连接中也可「更换桌面端」；已在模拟器验证，真机上的具体诱因（推测为 Tailscale 未连上）未确认。
- #70 已完成：Android App 连接中可手动取消、保留旧连接信息，并安全重试；`pnpm check` 与 `pnpm e2e` 通过，待真机体验。
- #71 已完成：移动端侧栏展开不再重复重扫工作区，窄屏项目条目按需挂载菜单操作；`pnpm check` 与 `pnpm e2e` 通过，待真机体验。
- #69 已完成：`docs/ANDROID-UPDATES.md` 说明 Android 网页包与原生更新的发布流程、兼容下限和验证方法。
- #73 已发布（v1.7.3）：窄屏侧栏首次展开先显示静态骨架，动画结束后挂载真实列表；后续展开直接显示内容。`pnpm check` 与 `pnpm e2e` 通过，待真机体验。

提示词管理（已合并，跨平台验收进行中，ADR 0035）：

- #197 设计已确认：开放格式、本地优先、仓库关联与手动 Git 同步；实现按以下 issue 分阶段交付。
- #198 已合并（PR #204）：提示词领域模型、模板渲染、仓库标识、Markdown/YAML 编解码与串行原子本地存储；`pnpm check` 通过，Linux 实机待验证。
- #199 已合并（PR #204）：本机 CRUD/搜索、最近使用、仓库绑定匹配与远程隔离；`pnpm check`、完整 E2E 和提示词 IPC 重启用例通过。
- #200 已合并（PR #204）：本地提示词浏览、筛选、编辑、安全 Markdown 预览及变量复制；`pnpm check`、完整 E2E 通过。
- #201 已合并（PR #204）：本机凭据、手动 Git 同步、隔离副本与可恢复发布；`pnpm check` 和完整 E2E 通过，真实 HTTPS 远端核心同步已验证，系统密钥环和 SSH 实机验收待完成。
- #202 已合并（PR #204）：文件、删除、重命名及跨路径重复 ID 冲突的选择、手动合并和原始副本归档；真实 Git 集成测试与 E2E 通过。
- #203 进行中：标准目录导入导出及 Windows 自动化检查已完成；Ubuntu 24.04 的 `pnpm check` 与 Xvfb 下 CI 模式完整 E2E（81 通过、1 跳过）通过。无窗口管理器时标题栏最大化断言失败；CI 模式跳过最大化和最小化断言。真实 GitHub 私有仓库 HTTPS 核心同步在两个隔离库间推送、拉取通过（测试使用内存凭据存储），配置和 Git 配置中不含明文令牌；修复系统密钥环不可用时提示词同步设置只显示笼统错误的问题，验证安全存储不可用时拒绝保存令牌。Ubuntu 图形桌面人工验收、系统密钥环加密保存和真实 SSH 远端验收待完成：当前会话安全密钥环不可用，SSH 443 认证失败、22 端口不可达。
- #205 已实现，待验收：为 Claude Code 和 Codex 增加全局提示词导入、应用与恢复，保留原有文件并检测外部修改（ADR 0037）；`pnpm check` 与 Ubuntu Xvfb 下 CI 模式完整 E2E（83 通过、1 跳过）通过，窗口最大化和最小化断言、Windows 实机未验证。

MCP 管理：

- #206 已实现，待验收：实现 Claude Code / Codex 用户级 MCP 的统一列表、导入及按客户端启停，保留未纳管配置并检测冲突（ADR 0038）；`pnpm check` 与 Ubuntu Xvfb 下 CI 模式完整 E2E（86 通过、1 跳过）通过，窗口最大化和最小化断言、Windows 实机未验证。

Skill 管理：

- #207 已实现，待验收：Claude Code / Codex 的 Skill 导入、仓库安装、按客户端启停、冲突保护及更新／卸载备份恢复（ADR 0039）；`pnpm check` 与 Ubuntu Xvfb 下 CI 模式完整 E2E（88 通过、1 跳过）通过。Ubuntu 隔离目录下真实 Claude Code 2.1.357 和 Codex 0.179.0 新进程发现及保持打开时的列表刷新已验证，刷新可能延迟数秒；Windows 实机和 HTTPS 远端待验证。

M6 多平台仓库管理器：

- #150 已完成：多平台仓库管理器（ADR 0034），按 GitHub → Gogs → Gitee → Gitea → GitLab 顺序接入；统一领域、适配器、缓存、凭据与克隆/绑定核心已完成，前端工作区、无头浏览器冒烟与完整质量验证均通过；五个平台的真实实例验收由用户确认通过（2026-12-06）。
- #151 已完成：统一仓库领域模型、连接基础设施、能力矩阵、凭据抽象与缓存。
- #152 已完成：GitHub 连接、仓库/待办同步、详情与本地项目闭环；真实 GitHub PAT 连接由用户验收确认。
- #153 已完成：Gogs 适配器与仓库/工作项映射；真实 Gogs 实例验收由用户确认通过（2026-12-06）。
- #154 已完成：Gitee 适配器与仓库/工作项映射；真实 Gitee 实例验收由用户确认通过（2026-12-06）。
- #155 已完成：Gitea 适配器与仓库/工作项映射；真实 Gitea 实例验收由用户确认通过（2026-12-06）。
- #156 已完成：GitLab Namespace/Project、Merge Request 与 Pipeline 适配；真实 GitLab 实例验收由用户确认通过（2026-12-06）。
- #173 已完成：连接弹窗按平台给出 PAT 创建入口、最小权限与实例地址提示，官网新增中英「多平台仓库」指南并更新侧栏；Toaster 提升到 z-[60] 修复弹窗遮罩挡住错误提示。`pnpm check`、官网 build/verify 与新增 E2E 用例通过；整套 E2E 中 `groups.spec.ts` 串行用例复现已知 Windows 偶发超时（单独运行通过）。
- #179 已完成：无连接/无仓库时仓库详情区不再被 disabled 查询的 pending 状态卡住；仓库管理器统一区分初始加载、失败、无连接、无仓库与筛选无结果，刷新反馈覆盖全部相关查询；纯逻辑单测、`pnpm check` 与 `pnpm e2e`（70 passed / 3 skipped）通过。

桌面修复：

- #208 进行中：展示项目任务涉及的占用端口，支持确认后单独或批量结束可核验的监听进程；新增持久化 TCP/UDP 端口保护，停止进程树、任务、残留进程及退出/更新前均校验，无法核实时拒绝。自动端口处理仍限制为当前实例任务；Windows 实机验证待完成。
- #89 已发布（v1.13.0，PR #158）：批量步骤区分一次性与持续运行任务；并行/串行都等待真实完成或就绪，持续任务就绪后异常退出会更新批量状态；应用内通知、系统通知和操作记录后续分别规划。
- #22 已完成：启动的子进程不再直接继承 DevHub 的环境：Windows 从注册表修复并补全 PATH（更新后经 Explorer 重启时 `%NVM_HOME%` 未展开、找不到 pnpm），Linux 捕获交互登录 shell 的环境（从桌面启动时缺少 `.bashrc` 中的 nvm）（ADR 0024）。
- #39 已完成：Linux 上收到 SIGTERM 不退出（#8 中发现）。没有运行中的脚本时，`before-quit` 里的 `app.quit()` 会在 Electron 处理信号的 `Quit()` 内部重入，退出状态被外层覆盖，窗口关闭后进程挂住；改为推迟到下一轮事件循环。E2E 覆盖 SIGTERM 退出与停止进程树（Windows 跳过）。
- #42 已完成：远程服务启动时端口被占用（更新后旧进程尚未退出）会重试约 15 秒，期间状态显示「正在重试」；修改设置时的冲突仍立即报告。
- #46 已完成：显示哪个批量任务正在运行：执行结束后只要它启动或复用的脚本还在运行，就算「运行中」（`activeGroups`，shared）；侧栏顶部常驻条（可跳转、停止）、「批量」标签圆点提示、标题栏（窄屏隐藏）、项目详情的脚本行徽标「批量：任务名」。
- #56 已完成：工作区与独立项目中优先置顶活动项目（有运行中终端或脚本），按最新启动时间降序，退出后恢复原相对路径/字母排序。
- #57 已完成：工作区折叠时显示内部活动终端徽标与数量，展开或全部退出后自动隐藏。
- #58 已完成：未选中项目时优先回退到首个活动项目，无活动项目时回退到列表首项。
- #66 已完成：Spring Boot 配置缺少端口时不再因正则回溯卡住主进程；项目悬浮卡片短时间重复打开复用脚本扫描结果。
- #65 已发布，待安装实测：Linux deb 安装版支持应用内检查、下载和授权安装更新；本地打包验证安装类型标记与更新清单（ADR 0031）。
- #67 已完成：v1.6.0/v1.7.0 Linux 包因 `ubuntu-latest` 迁移到 Ubuntu 26，`pty.node` 要求 GLIBC 2.42、无法在 Ubuntu 24.04 启动；安装包改在 Ubuntu 22.04 构建，并校验 GLIBC 不高于 2.35、打包后的 Electron 能实际加载原生模块。
- #75 已发布（v1.8.0），待 Linux/X11 安装版实测：重复启动恢复已有窗口；本机死 PID 的单实例锁安全清理并重试，失败时显示错误；`pnpm check` 与 `pnpm e2e` 通过。
- #76 已发布（v1.8.0）：项目和批量任务支持跨桌面、网页与 Android 共享的手动置顶；置顶优先于活动状态和默认排序，状态随条目持久化并在删除时清理。`pnpm check` 与 `pnpm e2e` 通过。
- #80 已发布（v1.9.0）：刷新时清理确认已删除的工作区与手动项目；扫描失败、不完整、项目运行中或路径状态未知时保留。核心回归测试与 E2E 已覆盖，`pnpm check` 与 `pnpm e2e` 通过。
- #81 已发布（v1.9.0）：移除标题栏中重复的运行中批量任务信息，保留侧栏常驻区域、批量 Tab 提示与脚本行徽标；`pnpm check` 与 `pnpm e2e` 通过。
- #86 已发布（v1.9.0）：新增全局/单脚本端口冲突策略，明确声明端口可在启动前停止占用者并等待释放；默认及推断端口仍报告冲突。正式发布流水线的 Windows/Linux `pnpm check`、完整 Electron E2E 与安装包构建均通过；尚未在本机安装后用业务项目手工执行端口接管。
- #92 已发布（v1.10.0）：移除项目条目的鼠标悬浮详情卡片，避免光标移动时意外弹出遮挡列表；项目信息保留在右键菜单与「⋯」菜单中的「显示详情」弹窗。`pnpm check` 通过。
- #94 已发布（v1.10.0）：重构全局布局骨架：注入 pen 原型设计变量调色板，落地 46px 现代化标题栏（集成 Logo、版本号与居中全局搜索栏）以及 26px 底部常驻系统状态栏（实时反映运行数、就绪端口与远程状态）。`pnpm check` 通过。
- #96 已发布（v1.10.0）：重构左侧项目侧栏：融合工作区分组、置顶与独立「运行中」监视区。`pnpm check` 通过。
- #98 已发布（v1.10.0）：重构工作区主面板与终端面板：4 标签导航、已结束终端折叠与交互命令行。`pnpm check` 通过。
- #100 已发布（v1.10.0）：重构批量任务主面板：对齐原型时间线进度、步骤卡片与状态编排。`pnpm check` 通过。
- #102 已发布（v1.10.0）：重构运行历史与项目设置面板：对齐原型图筛选统计、双栏配置与启动行为。`pnpm check` 通过。
- #104 已发布（v1.10.0）：重构主工作区路由与落地两栏式批量任务中心（对齐画板 vQtHE）。`pnpm check` 通过。
- #106 已发布（v1.10.0）：对齐项目工作区与双栏运行历史面板（对齐画板 eM1tc 与 G3SBfh）。`pnpm check` 通过。
- #108 已发布（v1.10.0）：全面重构为原型科技暗色主题、支持浏览器模式测试并补齐按钮与搜索交互闭环。`pnpm check` 与浏览器端到端测试通过。
- #110 已发布（v1.10.0）：补齐项目设置分栏视图、脚本端口交互与全页面按钮交互反馈。
- #112 已发布（v1.10.0）：全局统一滚动条样式（对齐暗色科技原型设计）。
- #114 已发布（v1.10.0）：统一消息通知中心、精简外观主题模式与基于翠绿主题色焕新软件图标。
- #115 已发布（v1.10.0）：支持 Go 语言项目工作区识别、多入口脚本探测、生命周期任务与端口推断。
- #116 已发布（v1.10.0）：支持 Python 语言项目工作区识别、虚拟环境与现代包管理器嗅探、脚本提取与框架端口推断。
- #117 已完成：左侧改为「项目」「批量」「运行中」功能导航，项目列表与批量/运行中内容统一放入右侧工作区；同步更新 `pen/devhub.pen` 原型、窄屏抽屉行为和导航/运行中 Electron E2E。
- #118 已完成：修复 1024 分辨率下项目详情被压缩至 0 宽导致的 CI E2E 失败；针对性补齐 1024 桌面尺寸回归测试，`pnpm check` 与 `pnpm e2e` 通过。
- #120 已发布（v1.10.8）：全局搜索弹窗浅色主题适配、左侧功能栏紧凑图标化与项目列表宽度可调；`pnpm check` 与 Playwright E2E 通过。
- #121 已发布（v1.10.8）：修复批量任务页面全局溢出滚动、移除项目列表条目编辑器图标；`pnpm check` 与 Playwright E2E 通过。
- #122 已发布（v1.10.8）：运行态主窗口与系统任务栏/Dock 图标随深浅色模式动态同步；`pnpm check` 通过。
- #123 已发布（v1.10.8）：支持在设置页「外观」栏一键切换 Windows 桌面快捷方式图标风格（深色/浅色）；`pnpm check` 通过。
- #124 已修复并验证，随 v1.10.9 发布：慢速 Windows CI 上手机端终端 E2E 失败的真实原因是窄屏进入终端 tab 后项目列表仍占据大量高度，终端可视区仅 15px（1 行），断言看不到后续 `tick` 输出；现在窄屏终端页隐藏项目列表并让详情占满剩余高度，终端可视区提升到 225px。同时为 E2E Electron 关闭增加 10 秒超时兜底，避免 Windows PTY 子进程退出挂起拖垮 CI。本地用例、完整 CI（含 Windows）与 v1.10.9 Release workflow 均已通过。
- #128 已发布（v1.11.0，PR #129）：定时单个脚本或批量任务，支持表单化规则（单次、每天、每周、固定间隔）与 5 段 Cron；仅在 DevHub 运行期间执行，目标冲突默认跳过，也可停止后重跑（ADR 0032）。
- #126 已发布（v1.12.0）：项目和批量任务支持显式排序按钮与选项切换；项目支持默认排序、名称升降序、路径升降序，批量任务支持默认排序、名称升降序、最近运行；排序状态持久化保留且保持置顶最高优先级；纯函数测试与 Playwright E2E 全部通过。
- #137 已发布（v1.12.0）：修复批量任务子任务运行态仍显示灰色已完成与编辑弹窗名称输入框左边框遮挡；抽离纯 TS 状态解析函数 `resolveGroupStatus` 并补齐单测，批量列表与详情联动长任务活跃态高亮，更新相关 E2E 断言；`pnpm check` 与 Playwright `pnpm e2e` 全部通过。
- #138 已发布（v1.12.0）：项目详情脚本列表支持显式排序（默认/名称升降序/运行中优先），排序保持来源分组内生效，持久化存入 localStorage；纯函数测试与 Playwright E2E 全部通过。
- #141 已发布（v1.12.0）：为每一个脚本增加启动成功的检测标识与多模态就绪感知；支持 ports/http/output/alive 多模态探针与 alive 默认存活窗口，UI 渲染启动呼吸/就绪常亮/无响应警告指示灯与悬停目标提示，无障碍友好；单测与 Playwright E2E 全部通过。
- #143 已发布（v1.12.1）：统一右侧工作区顶栏与操作按钮样式规范；统一使用 bg-card/60 顶栏容器底色与 px-6 py-3.5 内边距，统一主副标题间距（gap-0.5）与 font-heading 字族，统一新建操作按钮尺寸（h-8 px-3 text-xs font-semibold shadow-xs）与图标尺寸（size-3.5）；pnpm check 与 Playwright pnpm e2e 全部通过。
- #145 已发布（v1.12.1）：对齐「运行中」工作区顶栏与页面布局规范；统一顶栏为通栏 bg-card/60 与 px-6 py-3.5 内边距，移除大图标方块与双重标题，内容区增加 max-w-4xl 居中约束并优化空状态与条目内边距；pnpm check 与 Playwright pnpm e2e 全部通过。
- #148 已完成：优化底部状态栏在多任务运行时的单行紧凑摘要与健康详情 Popover 定位，抽离纯函数状态汇总模块 `status-bar-summary.ts` 并补齐单测，点击详情条目可直达对应脚本终端；`pnpm check` 与 `pnpm e2e` 通过。
- #147 已完成：解耦项目列表选中态与运行态视觉表现，选中项使用主色边框/浅底与左侧指示条，运行状态由右侧 `ActiveRunsIndicator` 表达；`pnpm check` 与 `pnpm e2e` 通过。
- #125 已完成：移除批量任务列表冗余的执行与停止全部按钮，将整张任务卡改为可点击直接选中；`pnpm check` 与 `pnpm e2e` 通过。
- #127 已完成：在「运行中」页面按批量任务父卡片与缩进子任务树展示父子层级与跨批量关联关系，抽离纯逻辑 `running-hierarchy.ts` 并补齐单测，支持运行中页面快捷重新执行批量任务；`pnpm check` 与 `pnpm e2e` 通过。
- #54 已回退：PR #176 增加的 Linux 无边框窗口 bounds 守卫（`linux-window-bounds.ts`）在 GNOME Shell/X11 下因 `setBounds` 与 `_GTK_FRAME_EXTENTS` 坐标不同步导致渲染页面偏移及鼠标点击坐标错位（且异步 `move` 事件会耗尽重试额度、最大化 `hide -> show` 存在短暂 `unmaximize` 竞态）；已移除该守卫以恢复页面与点击对齐，待重新设计方案。
- #174 已完成：更新、崩溃或重启后弹窗提示一键恢复之前的批量任务、持续脚本与交互式终端，支持选择恢复与崩溃遗留进程自动清理；`pnpm check` 与 `pnpm e2e` 通过。
- #180 已完成：E2E 默认以 `DEVHUB_E2E_HEADLESS=1` 隐藏窗口，不再弹窗干扰本机；依赖真实窗口可见性的用例显式有界面启动，手机网页窗口截图仍正常；`pnpm check` 与 `pnpm e2e`（70 通过、3 跳过）通过。
- #185 已完成：交互式终端支持按平台追踪当前工作目录（Linux 读取 `/proc/<pid>/cwd`，Windows 通过 PEB 查询并辅以 OSC 7 输出解析），重启/恢复时保留 `cd` 后的工作目录，目录不存在时安全回退到项目根目录；`pnpm check` 与 `pnpm e2e` 通过。
- #187 已完成：停止脚本或终端后不再残留占端口的守护进程（nginx 把 SIGHUP 当作重载，会比根进程活得久）。停止结束时对整个会话补一次 SIGTERM → SIGKILL 清扫，自然退出的运行不清扫；`pnpm check` 与 `pnpm e2e` 通过。
- #188 已完成（PR #195）：自动更新错误区分检查/下载/安装阶段（`UpdateStatus.phase`），UI 按阶段显示「检查失败 / 下载失败 / 安装失败」并支持安装失败后直接重试与 Linux deb 手动 `sudo dpkg -i` 命令提示；接入 `autoUpdater.logger` 保留真实 `pkexec` stderr 并附加到错误摘要。
- #60 第一/二步已完成（待 Linux 长时间运行观测）：主进程接入 `crashReporter.start({ uploadToServer: false })`、零依赖轮转文件日志（`userData/logs/main.log`，5MB × 5，`console.*` 同步落盘）、`uncaughtException`/`unhandledRejection`、`render-process-gone`（防循环自动 reload）/`child-process-gone`、启动前异常退出与最新 minidump 检测，以及每 5 分钟内存与核心资源（运行数/pty/监听器/SSE）采样。
- #219 已完成：运行历史页把「脚本 chips」「状态统计 + 排序说明」「最近 7 天」三行筛选合并成一行工具栏（脚本改下拉、状态用分段控件、排序与保留策略改为图标 + `title`），header 右侧「导出日志」「清空历史」同样只留图标；状态判定与日志导出流程从组件抽为 `features/runs/run-record-status.ts` / `run-history-export.ts` 纯模块并与运行详情面板共用，`ToggleSwitch` 修正圆球几何（轨道内边距对称、两态贴边）并改用语义 token。`pnpm check` 与 `pnpm e2e`（86 通过 / 3 跳过）通过。
- #220 已完成（PR #226、#228；Windows 实机验收通过——占用端口时 Dialog、原生 toast 与 Bell 各一次，点击通知聚焦窗口；Ubuntu 桌面的原生气泡与无 daemon 降级未实测）：端口冲突默认「报告冲突」——项目设置「端口与健康检查」不再用假的本地 state，改绑真实 `settings.portConflictPolicy`（与设置页同一项，远程客户端只读），并消费 `settings-updated` 同步缓存；core 新增 `run-blocked` 事件（`run-manager` 两个抛错点 + `reportPortConflict` 复核上报），主进程据此发系统原生通知（点击聚焦窗口、15 秒去重、无通知服务时降级），应用内通知中心同步保留（ADR 0040）。`pnpm e2e` 87 通过 / 3 跳过，含 `ports.spec.ts` 新增的通知中心断言。

桌面 MVP 发布：

- #9 已完成：官网 Vite 经 pnpm overrides 提升到 6.4.3（ADR 0025），审计剩 2 high（electron-builder 链 http-cache-semantics、shadcn 链 braces，上游无修复）；VitePress 2 稳定后删除该 override。
- #10 已完成：提交信息校验与 CHANGELOG（ADR 0026），Release 正文取自 `CHANGELOG.md`，已在 v1.7.2 发布时核对一致；更早版本的 Release 正文暂不修改。已同步到模板仓库 [electron-desktop-template](https://github.com/Delta1035/electron-desktop-template)（78e45ce，模板 ADR 0009）。
- #8 已完成：Linux Mint（X11）上 AppImage 自动更新 1.3.0 → 1.4.0 实测通过（增量下载、替换文件、自动重启、数据保留）。
- #119 已完成：优化流水线执行效率与资源占用（静态检查去重、路径过滤与 PR 分级）；`pnpm check` 通过。
- #131 已完成：整理 E2E 测试目录结构，抽出 support/ 夹具与 features/、process/、remote/、system/ 子目录；`pnpm check` 与 `pnpm e2e` 全部通过。
- #132 已完成：收敛 process 模块所有单元测试与 fixture 至 `__tests__/` 目录，恢复源码目录纯净；`pnpm check` 全部通过。
- #133 已完成：支持单元测试与系统集成测试快慢分流（拆分真实端口用例至 integration，配置 vitest projects 及 test:unit / test:int 脚本）；`pnpm check` 全部通过。

桌面模板维护：

- #72 已完成：核对 DevHub 与独立桌面模板的通用能力、差异和手动同步规则（`docs/DESKTOP-TEMPLATE.md`）。

GPUI 实验原型：

- #77 已合并（PR #130）：独立保存 Rust / GPUI 实验原型（ADR 0033），移除开发机绝对路径；`pnpm check`、Electron E2E（40 通过、1 跳过）、Rust 格式/编译/9 个单测通过；GPUI UI、Windows 与数据兼容性未验收，运行需隔离配置；正式客户端仍为 Electron。

项目设置与关联批量任务（#221～#223）：

- #221 已实现，待验收：项目详情「任务」标签与项目设置的「关联批量任务」可直接启动、停止，并「在任务中心打开」定位到对应任务；步骤显示脚本名。
- #222 已实现，待验收：「自定义脚本」编辑器读写真实的 `.devhub.yaml`，输入时实时校验，非法内容不能保存。
- #223 已实现，待验收：`.devhub.yaml` 新增 `env`（项目级 / 脚本级环境变量）与 `start`（端口检查、重复启动策略），「启动行为」「环境变量」分栏直接写入文件；「自动滚动日志」为本机按项目的显示偏好；「远程访问」分栏显示真实状态（ADR 0041）。不提供并行运行多个同名进程。

启动行为设置（#225）：

- #225 已实现，待验收：「启动前检查端口占用」「脚本已在运行时再次启动」改成「全局默认 + 项目覆盖」（ADR 0042）——设置 → 进程新增 `checkPortsOnStart` / `duplicateRunPolicy`，`.devhub.yaml` 的 `start` 变为按字段覆盖，缺省跟随设置；`ScriptService.find` 统一解析，`RunManager` 与 `reportPortConflict` 只用解析结果（关闭检查后不再谎报「启动被端口占用阻止」）；客户端预检同样跳过已关闭检查的项目；`patchProjectConfig` 用 `null` 删除覆盖，删空后移除整段 `start`；项目设置分栏显示「跟随设置 / 本项目覆盖」并提供「跟随设置」按钮。

## 已知问题 / 待定

- 脚本命令目前是字符串（经 shell 执行）；进程管理时再决定是否改为 argv 形式
- E2E 偶发：Windows 上 `groups.spec.ts` 的串行用例在整套连续运行时偶尔超时（结束时关闭应用超过 60 秒，约 1/20），单独重复运行未复现；原因未查明
- 安装包多带了 node-pty 的其他平台预编译文件与源码 / 测试（Linux 包约 2 MB 未压缩，`.pdb` 已被 electron-builder 默认排除）；已评估收益小（安装包 100+ MB），且排除规则写错只会在打包版中暴露，暂缓到下次修改打包配置时处理
- 运行历史：异常中断的结束时间/退出码无法还原，日志检查点之后的最后一部分可能未保存；旧记录没有历史日志。
- Maven / Gradle 多模块识别仅覆盖静态声明；Gradle 插件继承、版本目录别名和动态 include，Maven Profile / pluginManagement / 外部父 POM 未计算，可用 `.devhub.yaml` 显式补充；本机未实际构建 Java 应用。
- Expo 客户端骨架（`apps/mobile`）：只在 Windows 上的模拟器（API 36）经 Expo Go 验证过，未在真机上运行；Windows 本地原生构建因 pnpm 路径过长失败（ADR 0028），尚无 APK 构建（#21 只构建 Capacitor）；没有应用内扫码（需粘贴连接地址）；日志页只显示最近 128 KB 纯文本
- Capacitor 客户端（`apps/mobile-capacitor`）：只在模拟器上验证过，未在真机上运行；扫码的实际识别未验证（模拟器虚拟场景不显示自定义二维码图片）；本地构建需 JDK 21（`D:\projects\_envs\jdk-21`）且 Gradle 要走代理
- Android 项目的 `assembleDebug`、`installDebug` 等任务暂不识别
- Linux 上自己 `setsid` 脱离进程组的守护进程杀不到；崩溃后的遗留进程只有当记录的根进程本身存活时才能发现（子进程脱离后根进程已退出的情况发现不了）
- Windows 上 node-pty 在进程自然退出后会在 stderr 打印 `AttachConsole failed`（释放资源时的辅助进程），不影响功能
- Windows 上 Node.js 子进程在 ConPTY 下收不到新尺寸（`process.stdout.columns` 不更新，libuv 行为）；调整终端大小后 Node 工具的换行可能仍按旧宽度
- Linux 只在 X11（Cinnamon）上验证过，Wayland 会话未测，按用户要求暂不验证
- 在 VSCode 集成终端中启动 `pnpm dev` 需先清除 `ELECTRON_RUN_AS_NODE`（VSCode 会设置它，导致 Electron 以 Node 模式运行）：`env -u ELECTRON_RUN_AS_NODE pnpm dev`
- 终端：Windows 上清屏后若终端尺寸变化，ConPTY 会重发旧屏幕内容
- 编辑器：本机已安装 IDEA（D 盘自定义目录），经注册表检测成功；实际打开项目待人工点一次确认；检测不到时可在设置中手动指定；`reg query` 输出按系统代码页解码，安装路径含中文时可能识别不到
- 发布待办（GitHub 仓库设置，非代码）：开启 Immutable releases；为 `v*` tag 加 ruleset 限制创建者
- 发布：安装包不做签名（已决定，Windows SmartScreen 会提示）；v0.1.2 及更早版本没有 latest.yml，需手动升级一次
- 自制标题栏：Win11 悬停最大化按钮的贴靠布局菜单不再出现
- 端口推断是启发式的：脚本里没写端口、也不是已知工具时默认应用 `alive` 存活检测（稳定存活 2000ms 即就绪），可在 `.devhub.yaml` 中写 `port` 或显式配置 `health` 探针覆盖
- 运行历史的「最近 7 天」只是文案：core 按每脚本保留最近 20 次记录（`runHistoryLimit`），没有时间维度过滤；真正的范围筛选见 #224
