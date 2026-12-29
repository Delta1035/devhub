import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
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

  it('reports an unavailable credential store without exposing its error details', async () => {
    root = await mkdtemp(join(tmpdir(), 'devhub-prompt-api-'))
    const repositories = { list: async () => [] } as unknown as RepositoryService
    const api = createPromptApi(root, repositories, () => undefined, {
      get: async () => {
        throw new DevhubError('REPOSITORY_CREDENTIAL_UNAVAILABLE', 'sensitive-token')
      },
      set: async () => undefined,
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
    expect(result).toEqual({
      ok: false,
      error: {
        code: 'REPOSITORY_CREDENTIAL_UNAVAILABLE',
        message: '系统安全凭据存储不可用，请先配置系统钥匙串或密钥环'
      }
    })
  })

  it('imports and applies a rendered prompt through the public API without losing the original', async () => {
    root = await mkdtemp(join(tmpdir(), 'devhub-prompt-api-'))
    const home = join(root, 'home')
    const file = join(home, '.codex', 'AGENTS.md')
    await mkdir(join(home, '.codex'), { recursive: true })
    await writeFile(file, 'existing instruction')
    const repositories = { list: async () => [] } as unknown as RepositoryService
    const api = createPromptApi(
      join(root, 'data'),
      repositories,
      () => undefined,
      undefined,
      undefined,
      home
    )
    const imported = await api.importClientPrompt('codex')
    expect(imported.body).toBe('existing instruction')
    const document = {
      ...imported,
      title: 'Rendered',
      body: 'Hello {{name}}',
      variables: [{ name: 'name', required: true }]
    }
    await api.savePrompt(document, imported)
    await expect(api.activateClientPrompt('codex', document.id, {})).rejects.toThrow()
    expect(await readFile(file, 'utf8')).toBe('existing instruction')
    await api.activateClientPrompt('codex', document.id, { name: 'Ada' })
    expect(await readFile(file, 'utf8')).toBe('Hello Ada')
    expect((await api.listPromptClients())[1]).toMatchObject({
      activeId: document.id,
      status: 'active'
    })
    await api.deactivateClientPrompt('codex')
    expect(await readFile(file, 'utf8')).toBe('existing instruction')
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
