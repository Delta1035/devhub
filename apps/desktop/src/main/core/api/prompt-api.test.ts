import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DevhubError } from '@devhub/shared'
import { toIpcResult } from '../api-result'
import type { RepositoryService } from '../repositories/repository-service'
import { createPromptApi } from './prompt-api'

describe('prompt API errors', () => {
  let root = ''
  afterEach(async () => {
    vi.restoreAllMocks()
    if (root) await rm(root, { recursive: true, force: true })
  })

  it.each(['unexpected', 'known'] as const)(
    'does not log or return credentials from %s failures',
    async (kind) => {
      root = await mkdtemp(join(tmpdir(), 'devhub-prompt-api-'))
      const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
      const repositories = { list: async () => [] } as unknown as RepositoryService
      const api = createPromptApi(root, repositories, () => undefined, {
        get: async () => null,
        set: async (_key, value) => {
          if (kind === 'known')
            throw new DevhubError('REPOSITORY_AUTH_FAILED', `failure with ${value}`)
          throw new Error(`failure with ${value}`)
        },
        delete: async () => undefined
      })
      const result = await toIpcResult('configurePromptSync', () =>
        api.configurePromptSync({
          remoteUrl: 'https://example.com/team/private',
          branch: 'main',
          auth: 'https',
          token: 'sensitive-token'
        })
      )
      expect(result.ok).toBe(false)
      expect(JSON.stringify(result)).not.toContain('sensitive-token')
      expect(log).not.toHaveBeenCalled()
    }
  )
})
