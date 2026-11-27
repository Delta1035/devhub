import { describe, expect, it } from 'vitest'
import { DevhubError } from '@devhub/shared'
import { normalizeRepositoryBaseUrl } from './provider-utils'

describe('normalizeRepositoryBaseUrl', () => {
  it('uses provider defaults and removes trailing slashes', () => {
    expect(normalizeRepositoryBaseUrl('github')).toBe('https://github.com')
    expect(normalizeRepositoryBaseUrl('gitee', 'https://gitee.com/')).toBe('https://gitee.com')
  })

  it('requires a URL for self-hosted providers', () => {
    expect(() => normalizeRepositoryBaseUrl('gogs')).toThrow(DevhubError)
    expect(() => normalizeRepositoryBaseUrl('gitea')).toThrow(DevhubError)
  })

  it('rejects credentials and query strings', () => {
    expect(() =>
      normalizeRepositoryBaseUrl('gogs', 'https://user:token@gogs.example.com')
    ).toThrow()
    expect(() =>
      normalizeRepositoryBaseUrl('gogs', 'https://gogs.example.com?token=secret')
    ).toThrow()
  })

  it('allows loopback HTTP but rejects remote plaintext HTTP', () => {
    expect(normalizeRepositoryBaseUrl('gogs', 'http://localhost:3000')).toBe(
      'http://localhost:3000'
    )
    expect(() => normalizeRepositoryBaseUrl('gogs', 'http://gogs.example.com')).toThrow(
      '必须使用 HTTPS'
    )
  })
})
