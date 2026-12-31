import type { ProcessKiller } from '../process/process-killer'
import type { LaunchEnvDeps } from './launch-env'
import { runInLoginShell } from './env-readers'

export function createProtectedShellReader(killer: Pick<ProcessKiller, 'forceKill'>): {
  run: LaunchEnvDeps['runInLoginShell']
  activePids(): number[]
} {
  const active = new Set<number>()
  return {
    run: (shell, command, env, timeout) =>
      runInLoginShell(shell, command, env, timeout, (pid) => killer.forceKill(pid), {
        start: (pid) => {
          active.add(pid)
        },
        exit: (pid) => {
          active.delete(pid)
        }
      }),
    activePids: () => [...active]
  }
}
