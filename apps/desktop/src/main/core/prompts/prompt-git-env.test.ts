import { describe, expect, it } from 'vitest'
import { promptGitEnvironment, redactGitError } from './prompt-git-env'

describe('prompt Git environment', () => {
  it.each(['win32', 'linux'] as const)('isolates inherited Git settings on %s', (platform) => {
    const env = promptGitEnvironment(
      {
        PATH: 'tools',
        GIT_SSH_COMMAND: 'unsafe',
        git_askpass: 'unsafe',
        GIT_CONFIG_COUNT: '1',
        SSH_AUTH_SOCK: 'agent'
      },
      {
        platform,
        hooksDir: 'controlled-hooks',
        askpass: 'controlled-askpass',
        token: 'secret-token'
      }
    )
    expect(env.PATH).toBe('tools')
    expect(env.SSH_AUTH_SOCK).toBe('agent')
    expect(env.GIT_SSH_COMMAND).toBeUndefined()
    expect(env.git_askpass).toBeUndefined()
    expect(env.GIT_ASKPASS).toBe('controlled-askpass')
    expect(env.GIT_TERMINAL_PROMPT).toBe('0')
    expect(env.SSH_ASKPASS_REQUIRE).toBe('never')
    expect(env.GIT_CONFIG_GLOBAL).toBe(platform === 'win32' ? 'NUL' : '/dev/null')
    expect(Object.values(env)).toContain('core.hooksPath')
    expect(Object.values(env)).toContain('controlled-hooks')
  })

  it('redacts credentials before reporting Git failures', () => {
    expect(redactGitError('failure: secret-token', 'secret-token')).toBe('failure: [redacted]')
  })
})
