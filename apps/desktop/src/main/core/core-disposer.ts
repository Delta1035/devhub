import type { Run, Settings } from '@devhub/shared'
import type { PortProtectionCoordinator } from './ports/port-protection-coordinator'

interface Deps {
  protection: PortProtectionCoordinator
  getSettings: () => Promise<Settings>
  runs: { list(): Run[]; dispose(): Promise<void>; resumeAfterFailedDispose?(): void }
  recovery: { freeze(reason: 'quit' | 'update'): Promise<void>; thaw(): Promise<void> }
  remote: { dispose(): Promise<void> }
  promptGit: { dispose?(): Promise<void>; activePids?(): number[] }
  schedules: { dispose(): Promise<void> }
  groups: { dispose(): void }
  health: { dispose(): void }
  history: { flush(): Promise<void> }
  workspaces: { flush(): Promise<void> }
  auxiliaryPids?: () => number[]
}

export function createCoreDisposer(deps: Deps): {
  dispose(reason?: 'quit' | 'update'): Promise<void>
  isShuttingDown(): boolean
  canForceQuit(): Promise<boolean>
} {
  let pending: Promise<void> | null = null
  let shuttingDown = false
  return {
    isShuttingDown: () => shuttingDown,
    canForceQuit: () =>
      deps.protection.run(async () => (await deps.getSettings()).protectedPorts.length === 0),
    dispose(reason = 'quit') {
      if (pending) return pending
      shuttingDown = true
      pending = (async () => {
        let runsStopped = false
        let promptGitClosed = false
        try {
          await deps.protection.run(async () => {
            for (const run of deps.runs.list()) {
              if (run.status !== 'exited') await deps.protection.check(run.pid, true)
            }
            for (const pid of deps.promptGit.activePids?.() ?? [])
              await deps.protection.check(pid, true)
            for (const pid of deps.auxiliaryPids?.() ?? []) await deps.protection.check(pid, true)
          })
          await deps.recovery.freeze(reason)
          await deps.runs.dispose()
          runsStopped = true
          await deps.promptGit.dispose?.()
          promptGitClosed = true
          await deps.remote.dispose()
          await deps.schedules.dispose()
          deps.groups.dispose()
          deps.health.dispose()
          await deps.history.flush()
          await deps.workspaces.flush()
        } catch (error) {
          if (runsStopped && !promptGitClosed) deps.runs.resumeAfterFailedDispose?.()
          await deps.recovery.thaw().catch(() => undefined)
          shuttingDown = false
          throw error
        }
      })().catch((error: unknown) => {
        pending = null
        throw error
      })
      return pending
    }
  }
}
