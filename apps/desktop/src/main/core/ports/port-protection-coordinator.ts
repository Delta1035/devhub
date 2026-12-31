import type { ProcessKiller } from '../process/process-killer'

export interface PortProtectionCoordinator {
  run<T>(action: () => Promise<T>): Promise<T>
  check(pid: number, session: boolean): Promise<void>
  execute<T>(pid: number, session: boolean, action: () => Promise<T> | T): Promise<T>
}

export function createPortProtectionCoordinator(
  check: (pid: number, session: boolean) => Promise<void>
): PortProtectionCoordinator {
  let tail: Promise<unknown> = Promise.resolve()
  const run = <T>(action: () => Promise<T>): Promise<T> => {
    const result = tail.then(action)
    tail = result.catch(() => undefined)
    return result
  }
  return {
    run,
    check,
    execute: (pid, session, action) =>
      run(async () => {
        await check(pid, session)
        return action()
      })
  }
}

export function protectProcessKiller(
  killer: ProcessKiller,
  protection: PortProtectionCoordinator
): ProcessKiller {
  return {
    interrupt: (pty) => protection.execute(pty.pid, true, () => killer.interrupt(pty)),
    hangup: (pty) => protection.execute(pty.pid, true, () => killer.hangup(pty)),
    forceKill: (pid) => protection.execute(pid, true, () => killer.forceKill(pid)),
    sweep: (pid) => protection.execute(pid, true, () => killer.sweep(pid))
  }
}
