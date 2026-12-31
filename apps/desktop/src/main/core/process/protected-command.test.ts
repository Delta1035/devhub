import { expect, it, vi } from 'vitest'
import { DevhubError } from '@devhub/shared'
import { createProtectedCommandRunner } from './protected-command'

it('collects output from a real successful command', async () => {
  const killer = { forceKill: vi.fn(async () => undefined) }
  const runner = createProtectedCommandRunner(killer, 5000)
  await expect(
    runner.run(process.execPath, ['-e', 'process.stdout.write("ready")'], {})
  ).resolves.toEqual({ stdout: 'ready' })
  expect(killer.forceKill).not.toHaveBeenCalled()
  expect(runner.activePids()).toEqual([])
})

it.runIf(process.platform === 'linux')(
  'retains a real command when its protected timeout cannot terminate it',
  async () => {
    const killer = {
      forceKill: vi.fn(async () => {
        throw new DevhubError('PORT_RELEASE_FAILED', '受保护端口 8080')
      })
    }
    const runner = createProtectedCommandRunner(killer, 100)
    try {
      await expect(
        runner.run(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {})
      ).rejects.toThrow('受保护端口 8080')
      const [pid] = runner.activePids()
      expect(pid).toBeDefined()
      expect(() => process.kill(pid!, 0)).not.toThrow()
    } finally {
      for (const pid of runner.activePids()) {
        try {
          process.kill(-pid, 'SIGKILL')
        } catch (error) {
          expect((error as NodeJS.ErrnoException).code).toBe('ESRCH')
        }
      }
      await vi.waitFor(() => expect(runner.activePids()).toEqual([]))
    }
  }
)
