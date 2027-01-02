# ADR 0040：端口受阻由 core 事件驱动系统通知

- 状态：已接受
- 日期：2027-01-02
- Issue：#220

## 背景

用户要求：默认在端口被占用时「提示用户」，并且既要有系统级原生通知，也保留应用内通知。

冲突判定有两条路径：`packages/shared/src/start-script.ts` 的客户端预检（core 完全不知道发生了什么，直接抛 `PortConflictError`）和 `core/process/run-manager.ts` 抛的 `PORT_IN_USE` / `PORT_RELEASE_FAILED`。同一台机器上的脚本也可能由手机 / PWA 启动，而原生通知属于宿主能力：`ShellApi` 按定义不对远程开放（ADR 0022），core 又不允许依赖 Electron。

## 决策

- core 新增 `run-blocked` 事件（`reason`、`projectId`、`scriptId`、`scriptName`、`conflicts`），在两个抛错点先发射再抛；SSE 与 IPC 自动扇出，因此任何客户端触发的受阻启动都会到达宿主。
- 客户端预检新增 `reportPortConflict(projectId, scriptId)` 上报（`remoteAccess` 归为 `control`，否则手机连上报都做不到）。core 不信任入参：用现有 `createPortGuard` 重新核验端口，已释放就静默返回。`start-script.ts` 里 fire-and-forget，上报失败不改变启动结果。
- 系统通知只在 Electron 主进程发出：`main/system-notifications.ts` 依赖注入（`show` / `isSupported` / `onActivate` / `now`），点击通知聚焦主窗口；`Notification.isSupported()` 为 false（Ubuntu 无 notification-daemon）时降级为仅应用内；同一 `projectId:scriptId` 在 15 秒窗口内只发一次，避免批量与定时任务刷屏。每次冲突都发，不按窗口焦点过滤。
- 应用内通知保留：renderer 在 `useRunEventsSync` 里把同一事件写入通知中心（顶栏铃铛），不带 toast——即时反馈已由脚本行的内联 Alert 承担。
- 文案由 `packages/shared/src/ports.ts` 的 `portConflictNotice` 统一生成，系统与通知中心不会各说一套。

## 备选与理由

- 桌面 renderer 自己检测冲突再调宿主能力：远程客户端触发的启动不会通知本机用户，且把 OS 通知做成了 `ShellApi` 那样的宿主专属调用，与「事件推给所有 UI」的既有模型相反。
- core 直接 `new Notification`：违反 core 不得依赖 Electron 的边界（`main/core/` 将来要通过 HTTP 提供给手机端）。
- 只在窗口失焦时发系统通知：用户明确要求每次冲突都发；批量任务里连续的冲突靠去重窗口抑制，而不是靠焦点判断。
- E2E 断言原生 toast：Playwright 看不到操作系统通知中心，改为断言同一事件已沉淀到应用内通知中心，OS 通知在 Windows / Ubuntu 人工验收。
