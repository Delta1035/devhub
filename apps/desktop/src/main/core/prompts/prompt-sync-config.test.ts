import { describe, expect, it } from 'vitest'
import { promptSyncConfigSchema } from './prompt-sync-config'

describe('prompt sync configuration', () => {
  it.each([
    ['https://github.com/user/private.git', 'https'],
    ['ssh://git@example.com:2222/team/private.git', 'ssh'],
    ['git@example.com:team/private.git', 'ssh']
  ])('accepts a safe remote %s', (remoteUrl, auth) => {
    expect(promptSyncConfigSchema.parse({ remoteUrl, branch: 'main', auth }).remoteUrl).toBe(
      remoteUrl
    )
  })

  it.each([
    'https://user:token@example.com/a/b',
    'https://example.com/a/b?token=secret',
    'file:///tmp/a',
    'ext::sh -c bad',
    '-malicious',
    'ssh://git@example.com/a/../b'
  ])('rejects an unsafe remote %s', (remoteUrl) => {
    expect(() => promptSyncConfigSchema.parse({ remoteUrl, branch: 'main', auth: 'ssh' })).toThrow()
  })

  it.each(['-main', 'a..b', 'a b', 'main.lock', 'a@{b'])('rejects unsafe branch %s', (branch) => {
    expect(() =>
      promptSyncConfigSchema.parse({ remoteUrl: 'https://example.com/a/b', branch, auth: 'https' })
    ).toThrow()
  })
})
