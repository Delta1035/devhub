import type { PortConflict } from './domain'

/** A snapshot of every visible TCP listener on one port. */
export interface ListeningPort {
  port: number
  addresses: string[]
  owners: {
    pid: number
    name: string | null
    canStop: boolean
    managedTask?: { title: string; pid: number }
  }[]
  tasks: { projectId: string; projectName: string; scriptId: string; scriptName: string }[]
  managedRuns: { runId: string; title: string; pid: number }[]
  /** Opaque snapshot identifier used to confirm exactly what the user saw. */
  snapshot: string
}

export interface StopPortRunResult {
  stillInUse: boolean
}

export interface PortProcessSelection {
  snapshot: string
  pid: number
}

export interface PortProcessStopResult {
  processes: { pid: number; status: 'stopped' | 'failed' | 'skipped'; message?: string }[]
  ports: { port: number; state: 'free' | 'occupied' | 'unknown' }[]
}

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
