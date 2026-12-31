import { expect, it, vi } from 'vitest'
import {
  createPortProtectionCoordinator,
  protectProcessKiller
} from './port-protection-coordinator'
import type { ProcessKiller } from '../process/process-killer'
import type { PtyProcess } from '../process/pty'

it('serializes protection changes with a stop and refuses subsequent stops', async () => {
  let enabled = false
  let release = (): void => undefined
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  const check = vi.fn(async () => {
    if (enabled) throw new Error('protected')
  })
  const coordinator = createPortProtectionCoordinator(check)
  const stop = vi.fn(async () => {
    await pending
  })
  const killer: ProcessKiller = { interrupt: stop, hangup: stop, forceKill: stop, sweep: stop }
  const protectedKiller = protectProcessKiller(killer, coordinator)
  const pty = { pid: 42 } as PtyProcess
  const stopping = protectedKiller.interrupt(pty)
  await vi.waitFor(() => expect(stop).toHaveBeenCalledOnce())
  let updated = false
  const update = coordinator.run(async () => {
    enabled = true
    updated = true
  })
  await Promise.resolve()
  expect(updated).toBe(false)
  release()
  await stopping
  await update
  await expect(protectedKiller.interrupt(pty)).rejects.toThrow('protected')
  expect(stop).toHaveBeenCalledOnce()
})
