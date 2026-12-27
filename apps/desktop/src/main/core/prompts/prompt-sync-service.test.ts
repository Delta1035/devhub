import { describe, expect, it, vi } from 'vitest'
import type { PromptSyncConfig } from './prompt-sync-config'
import type { PromptSyncOperations } from './prompt-sync-engine'
import { createPromptSyncService } from './prompt-sync-service'

function fixture() {
  let config: PromptSyncConfig | null = null
  let credential: string | null = null
  const operations: PromptSyncOperations = {
    recover: async () => undefined,
    commitLocal: async () => undefined,
    stage: async () => undefined,
    fetch: async () => undefined,
    merge: async () => 'clean',
    validate: async () => undefined,
    publish: async () => undefined,
    push: async () => undefined
  }
  const factory = vi.fn(() => operations)
  const service = createPromptSyncService({
    store: {
      read: async () => config,
      write: async (value) => {
        config = value
      }
    },
    vault: {
      get: async () => credential,
      set: async (_key, value) => {
        credential = value
      },
      delete: async () => {
        credential = null
      }
    },
    exclusive: async (action) => action(),
    pendingConflict: async () => false,
    archiveConflict: async () => 'archive',
    listConflicts: async () => ({ files: [], duplicates: [] }),
    resolveConflicts: async () => ({ status: 'synced' }),
    operations: factory,
    emit: () => undefined
  })
  return { service, factory, stored: () => ({ config, credential }) }
}

describe('prompt sync service', () => {
  it('stores credentials only in the vault and does not return them', async () => {
    const { service, stored } = fixture()
    expect(await service.state()).toEqual({ status: 'unconfigured' })
    const state = await service.configure({
      remoteUrl: 'https://example.com/a/b',
      branch: 'main',
      auth: 'https',
      token: 'private-token'
    })
    expect(JSON.stringify(state)).not.toContain('private-token')
    expect(JSON.stringify(stored().config)).not.toContain('private-token')
    expect(stored().credential).toBe('private-token')
  })

  it('does not reuse an existing token for a different remote', async () => {
    const { service } = fixture()
    await service.configure({
      remoteUrl: 'https://one.example/a/b',
      branch: 'main',
      auth: 'https',
      token: 'private-token'
    })
    await expect(
      service.configure({
        remoteUrl: 'https://two.example/a/b',
        branch: 'main',
        auth: 'https',
        replaceExisting: true
      })
    ).rejects.toThrow()
  })

  it('runs synchronization under the shared library lock', async () => {
    const { service, factory } = fixture()
    await service.configure({
      remoteUrl: 'https://example.com/a/b',
      branch: 'main',
      auth: 'https',
      token: 'private-token'
    })
    expect((await service.sync()).status).toBe('synced')
    expect(factory).toHaveBeenCalledOnce()
    service.markDirty()
    expect((await service.state()).status).toBe('local-changes')
  })

  it('configures SSH without requiring an available credential vault', async () => {
    let value: PromptSyncConfig | null = null
    const service = createPromptSyncService({
      store: {
        read: async () => value,
        write: async (next) => {
          value = next
        }
      },
      vault: {
        get: async () => {
          throw new Error('unavailable')
        },
        set: async () => undefined,
        delete: async () => undefined
      },
      exclusive: async (action) => action(),
      pendingConflict: async () => false,
      archiveConflict: async () => 'archive',
      listConflicts: async () => ({ files: [], duplicates: [] }),
      resolveConflicts: async () => ({ status: 'synced' }),
      operations: () => {
        throw new Error('not used')
      },
      emit: () => undefined
    })
    expect(
      (
        await service.configure({
          remoteUrl: 'git@example.com:team/private.git',
          branch: 'main',
          auth: 'ssh'
        })
      ).status
    ).toBe('local-changes')
  })

  it('allows local work during network fetch and retains dirty status', async () => {
    let tail: Promise<unknown> = Promise.resolve()
    const exclusive = <T>(action: () => Promise<T>): Promise<T> => {
      const next = tail.then(action, action)
      tail = next.catch(() => undefined)
      return next
    }
    let notifyStarted: () => void = () => undefined
    let finishFetch: () => void = () => undefined
    const started = new Promise<void>((resolve) => {
      notifyStarted = resolve
    })
    const waiting = new Promise<void>((resolve) => {
      finishFetch = resolve
    })
    const ops: PromptSyncOperations = {
      recover: async () => undefined,
      commitLocal: async () => undefined,
      stage: async () => undefined,
      fetch: async () => {
        notifyStarted()
        await waiting
      },
      merge: async () => 'clean',
      validate: async () => undefined,
      publish: async () => undefined,
      push: async () => undefined
    }
    const service = createPromptSyncService({
      store: {
        read: async () => ({
          remoteUrl: 'git@example.com:team/vault.git',
          branch: 'main',
          auth: 'ssh'
        }),
        write: async () => undefined
      },
      exclusive,
      pendingConflict: async () => false,
      archiveConflict: async () => 'archive',
      listConflicts: async () => ({ files: [], duplicates: [] }),
      resolveConflicts: async () => ({ status: 'synced' }),
      operations: () => ops,
      emit: () => undefined
    })
    const sync = service.sync()
    await started
    const local = exclusive(async () => {
      service.markDirty()
      return 'available'
    })
    const result = await Promise.race([
      local,
      new Promise<string>((resolve) => setTimeout(() => resolve('blocked'), 100))
    ])
    finishFetch()
    expect(result).toBe('available')
    expect((await sync).status).toBe('local-changes')
  })
})
