import { describe, expect, it } from 'vitest'
import { readRegistryKey, runInLoginShell } from './env-readers'
import { parseRegistryValues } from './windows-env'
import { parseShellEnv, shellEnvCommand } from './shell-env'

describe('env readers on the real system', () => {
  it.runIf(process.platform === 'win32')('reads the machine key even without a PATH', async () => {
    const output = await readRegistryKey(
      'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment',
      { SystemRoot: process.env.SystemRoot ?? 'C:\\Windows' }
    )
    const names = parseRegistryValues(output).map(({ name }) => name.toLowerCase())
    expect(names).toContain('path')
  })

  it.runIf(process.platform !== 'win32')('captures the environment of a login shell', async () => {
    const marker = '__DEVHUB_ENV_test__'
    const stdout = await runInLoginShell(
      '/bin/sh',
      `echo noise; ${shellEnvCommand(marker)}`,
      { PATH: '/usr/bin:/bin', HOME: '/tmp', DEVHUB_PROBE: 'yes' },
      10_000
    )
    expect(parseShellEnv(stdout, marker)).toMatchObject({ DEVHUB_PROBE: 'yes' })
  })

  it.runIf(process.platform !== 'win32')('gives up on a shell that does not finish', async () => {
    await expect(
      runInLoginShell('/bin/sh', 'sleep 30', { PATH: '/usr/bin:/bin', HOME: '/tmp' }, 200)
    ).rejects.toThrow('did not finish within 200 ms')
  })

  it.runIf(process.platform !== 'win32')(
    'does not kill a shell when the termination guard rejects',
    async () => {
      let childPid: number | undefined
      try {
        await expect(
          runInLoginShell(
            '/bin/sh',
            'sleep 30',
            { PATH: '/usr/bin:/bin', HOME: '/tmp' },
            100,
            async (pid) => {
              childPid = pid
              throw new Error('受保护端口')
            }
          )
        ).rejects.toThrow('受保护端口')
        expect(childPid).toBeDefined()
        expect(() => process.kill(childPid!, 0)).not.toThrow()
      } finally {
        if (childPid) {
          try {
            process.kill(-childPid, 'SIGKILL')
          } catch (error) {
            expect((error as NodeJS.ErrnoException).code).toBe('ESRCH')
          }
        }
      }
    }
  )
})
