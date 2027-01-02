import type { PortConflict } from './domain'

/** Why a start was refused; `port-release-failed` means the automatic release did not work. */
export type RunBlockedReason = 'port-conflict' | 'port-release-failed'

/** "端口 5173 已被 node.exe（PID 1234）占用；端口 8080 已被占用" */
export function describePortConflicts(conflicts: PortConflict[]): string {
  return conflicts
    .map(({ port, pid, processName }) =>
      processName
        ? `端口 ${port} 已被 ${processName}${pid === null ? '' : `（PID ${pid}）`}占用`
        : `端口 ${port} 已被占用`
    )
    .join('；')
}

export interface RunNotice {
  title: string
  body: string
}

/**
 * One wording for a blocked start, shared by the system notification on the host and the
 * in-app notification centre, so the two cannot drift apart.
 */
export function portConflictNotice(blocked: {
  reason: RunBlockedReason
  scriptName: string
  conflicts: PortConflict[]
}): RunNotice {
  const detail = describePortConflicts(blocked.conflicts)
  return {
    title: '端口被占用',
    body:
      blocked.reason === 'port-release-failed'
        ? `${blocked.scriptName} 端口释放失败：${detail}`
        : `无法启动 ${blocked.scriptName}：${detail}`
  }
}
