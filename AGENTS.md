# DevHub — AI 协作规则

DevHub 是一个桌面客户端：自动发现本地项目中的脚本（npm / maven / gradle / 自定义），统一启动、停止、查看日志，在内置终端中执行命令，并可把多个项目的脚本组成批量任务一键启动。目标平台：Windows、Ubuntu；Android 为已发布的远程客户端，不单独运行项目脚本。

开始任何任务前先读：`docs/PROGRESS.md`（当前阶段）→ 对应 issue（`gh issue view <n>`）→ `docs/ARCHITECTURE.md`（结构与边界）→ 需要时读 `docs/PRD.md`。

## 工作流程

任务与进度在 GitHub Issues 中管理（ADR 0021，看板 DevHub Roadmap）。一个 issue 是一个小任务，按 milestone 归入阶段。

1. 非琐碎任务先给出方案，确认后再写代码。一次只做一个小任务（一个 issue）；没有 issue 的非琐碎任务，先建 issue（模板「开发任务」）。
   - **工作区隔离（避免串分支/冲突）**：开始修改文件前先用 `git status`（必要时 `git worktree list`）检查当前分支。若发现存在与当前任务无关的未提交改动，或当前分支正用于另一项未完成任务：不要擅自 `stash`、`restore`、`reset`、`clean` 或混同提交原有改动；先向用户说明观察到的改动，并建议将当前任务拆到独立 `git worktree` 中执行（确认后再创建，用户已明确授权时可直接执行）。优先复用已有且对应的 worktree；新建时放到仓库目录之外（如工具约定的 worktree 目录或同级目录），基于最新的 `origin/main` 切新分支（`git fetch origin main`），不要从无关功能分支直接派生（若当前任务依赖原有改动，先与用户确认基线）。进入新 worktree 后注意补齐依赖/本地配置（如 `pnpm install`）并留意 dev/E2E 端口冲突；任务合并后提醒或协助清理该 worktree。
2. 完成标准：issue 的验收标准全部满足，且 `pnpm check` 全部通过（格式、lint、类型、测试）。不通过不算完成。改动 UI、IPC/preload 或进程管理时，还要跑 `pnpm e2e`（构建后用 Playwright 驱动真实应用，约 30 秒；CI 每次都跑）。
3. 新增或修改核心逻辑（`apps/desktop/src/main/core/`、`packages/shared/` 以及 renderer 独立业务逻辑）必须同时写测试。
4. 任务结束时在 issue 下评论验证结果（跑了哪些检查、结果、未验证的部分），由完成提交的 `Closes #n` 关闭。阶段、进行中的 issue 或已知问题变化时更新 `docs/PROGRESS.md`；改变了结构或约定则同步更新 `docs/ARCHITECTURE.md`。
   - 这两份文档常被并行分支同时修改，为减少冲突：`PROGRESS.md`「进行中」每个 issue 单独一行，只改自己 issue 的那一行，新条目追加到所属分组末尾；`ARCHITECTURE.md` 新增内容写成独立条目，不要插在别人可能修改的条目中间；开 PR 前和有 PR 刚合并进 main 后，先 `git fetch origin main && git merge origin/main`，在本地解决冲突。
5. 做出重要技术决策（新依赖、新模式、推翻旧决策）时，在 `docs/decisions/` 新增 ADR，并在 issue 中链接。
6. 提交信息使用 Conventional Commits（`feat:` / `fix:` / `refactor:` / `docs:` / `test:` / `chore:`），说明「为什么」，并在末尾引用 issue（`Refs #n`；完成该 issue 的提交用 `Closes #n`）。
7. 在 GitHub 上创建、关闭、评论 issue 或改看板属于对外操作：用户确认任务范围后可直接执行，但不要擅自关闭未完成的 issue。

## 架构硬规则（ESLint 已强制，不要绕过或禁用规则）

- UI（renderer）只能通过 `@renderer/api` 访问核心；禁止在 renderer 中 import `electron`、Node 内置模块，禁止直接访问 `window.devhub`。
- `apps/desktop/src/main/core/` 不得依赖 Electron —— 它将来也要通过 HTTP 提供给手机端。需要的能力通过参数注入。
- `packages/shared/` 必须平台无关（不得 import `electron` 或 Node 内置模块）。
- 新增 API 方法：先改 `packages/shared/src/api.ts` 的 `DevhubApi` 和 `devhubApiMethods`，再在 core 中实现；IPC 与 preload 会自动映射，不要手写通道。
- 所有来自 renderer、配置文件、外部进程的输入，在 core 中用 zod 校验。
- 单文件不超过 400 行；超过前先拆分。
- 不要使用 `any`、`@ts-ignore`、`eslint-disable`。确有必要时在同一行写明原因。

## 前端与 UI 规范（面向 AI 的解耦与测试要求）

- **业务逻辑与视图解耦（Headless 优先）**：复杂客户端状态与业务逻辑（如过滤搜索、状态编排、批量操作状态机、数据转换）必须抽离为独立于 React 生命周期的纯 TS 模块（纯函数、纯类或外部 Store），严禁将复杂业务逻辑和异步副作用堆砌在 React 组件或自定义 Hook 中。
- **纯逻辑测试先行（TDD 闭环）**：复杂前端逻辑必须编写 Vitest 单元测试并纳入 `pnpm check`，先跑通单测再挂载视图。日常调试严禁依赖耗时昂贵的 Playwright E2E（E2E 仅作为端到端冒烟与集成防线）。
- **组件哑巴化（Dumb Components）**：React 组件只负责布局、样式与属性绑定（受控属性进，Action 触发）。禁止在组件内写复杂业务判断、隐式跨组件同步或在 `useEffect` 中编排异步业务。

## 依赖

已批准的技术栈见 `docs/decisions/0001-tech-stack.md`。引入清单外的依赖前，先说明理由并征得同意，然后补 ADR。

## 常用命令（在仓库根目录执行）

- `pnpm dev` — 启动桌面端（热更新）
- `pnpm check` — 完整质量检查
- `pnpm e2e` — 构建并运行 Playwright E2E（在 VSCode 终端中需先 `env -u ELECTRON_RUN_AS_NODE`）
- `pnpm test` / `pnpm lint` / `pnpm typecheck`
- `pnpm --filter @devhub/desktop build:win` / `build:linux` — 打包
- `pnpm release patch|minor|major` — 改版本、提交并打 tag（只能在与 `origin/main` 同步的干净 `main` 上执行，`scripts/release-guard.mjs` 会检查）；`git push --follow-tags` 后由 CI 发布草稿 Release

## 平台注意事项

- 所有路径处理用 `path` 模块，不要拼接 `/` 或 `\`。
- 进程管理必须同时考虑 Windows 与 Linux：杀进程必须杀整棵进程树，并为两个平台写测试。
- Android App 的原生部分（Capacitor 或插件版本、`apps/mobile-capacitor/android/`、`capacitor.config.ts`）有变化时，把 `apps/mobile-capacitor/live-update.json` 的 `minVersionCode` 调到即将发布版本的 versionCode（ADR 0030），否则旧 APK 会下载到它运行不了的网页包。
