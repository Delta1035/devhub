import type { ActiveGroup, GroupRunState } from '@devhub/shared'

export interface GroupActions {
  /** Starting, running, or finished with scripts of the group still alive. */
  active: boolean
  canStart: boolean
  canStop: boolean
  /** How the last execution ended, for a group that is not active. */
  lastStatus: string | null
  /** "启动中 1/3" style summary while active. */
  progress: string | null
}

const endedLabels: Partial<Record<GroupRunState['status'], string>> = {
  ready: '上次运行：已就绪',
  done: '上次运行：已完成',
  failed: '上次运行：失败',
  stopped: '上次运行：已停止'
}

/**
 * What the buttons of a batch task may do. Starting is refused while it is active (the core
 * would answer GROUP_ALREADY_RUNNING) and clients without `manage` only watch.
 */
export function groupActions(
  active: ActiveGroup | undefined,
  state: GroupRunState | undefined,
  canManage: boolean
): GroupActions {
  const running = active !== undefined
  const label = (phase: ActiveGroup['phase']): string =>
    phase === 'starting' ? '启动中' : phase === 'degraded' ? '异常' : '运行中'
  return {
    active: running,
    canStart: canManage && !running,
    canStop: canManage && running,
    lastStatus: !running ? (state ? (endedLabels[state.status] ?? null) : null) : null,
    progress: active ? `${label(active.phase)} ${active.current}/${active.total}` : null
  }
}

export const describeGroupMode = (mode: 'parallel' | 'serial'): string =>
  mode === 'parallel' ? '并行启动' : '串行流水线'
