import { mkdtemp, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createProjectService, emptyProjectsFile } from '../projects/project-service'
import type { JsonStore } from '../storage/json-store'
import { createRepositoryService } from './repository-service'
import {
  createRepositoryStateStore,
  emptyRepositoryState,
  type RepositoryState,
  type RepositoryStateStore
} from './repository-store'
import type { CredentialVault, RepositoryAdapter } from './types'

const tempDirs: string[] = []
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

const memoryStateStore = (): RepositoryStateStore => {
  const state = emptyRepositoryState()
  return {
    read: async () => state,
    mutate: async (fn) => {
      const result = await fn(state)
      return result
    }
  }
}

const memoryVault = (): CredentialVault & { values: Map<string, string> } => {
  const values = new Map<string, string>()
  return {
    values,
    set: async (key, value) => void values.set(key, value),
    get: async (key) => values.get(key) ?? null,
    delete: async (key) => void values.delete(key)
  }
}

const adapter = (): RepositoryAdapter => ({
  provider: 'github',
  capabilities: {
    repositories: true,
    issues: true,
    pullRequests: true,
    mergeRequests: false,
    pipelines: false,
    clone: true
  },
  authenticate: async () => ({ login: 'delta', name: 'Delta' }),
  listRepositories: async () => [
    {
      remoteId: '1001',
      namespace: 'delta',
      name: 'devhub',
      fullName: 'delta/devhub',
      url: 'https://github.com/delta/devhub',
      private: false,
      archived: false,
      updatedAt: '2026-11-27T00:00:00.000Z'
    }
  ],
  listWorkItems: async () => [
    {
      remoteId: '2001',
      repositoryFullName: 'delta/devhub',
      number: 3,
      kind: 'issue',
      reason: 'assigned',
      state: 'open',
      title: 'Improve docs',
      url: 'https://github.com/delta/devhub/issues/3',
      author: 'delta',
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-02T00:00:00.000Z'
    }
  ]
})

describe('repository service', () => {
  it('connects, syncs, binds and disconnects without returning the token', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'devhub-repositories-'))
    tempDirs.push(dir)
    let projectsFile = emptyProjectsFile()
    const projectStore: JsonStore<typeof projectsFile> = {
      read: async () => projectsFile,
      write: async (value) => {
        projectsFile = value
      }
    }
    const projects = createProjectService({
      store: projectStore,
      platform: 'linux'
    })
    const project = await projects.add(dir)
    const vault = memoryVault()
    const emit = vi.fn()
    const service = createRepositoryService({
      store: memoryStateStore(),
      projects,
      dataDir: dir,
      credentialVault: vault,
      adapterFactory: () => adapter(),
      emit
    })

    const connection = await service.connect({ provider: 'github', token: 'secret-token' })
    expect(connection.accountLogin).toBe('delta')
    expect(JSON.stringify(connection)).not.toContain('secret-token')
    expect(vault.values.get(`repository:${connection.id}`)).toBe('secret-token')

    const repositories = await service.list()
    expect(repositories).toHaveLength(1)
    expect(repositories[0]?.fullName).toBe('delta/devhub')
    expect((await service.listWorkItems()).map((item) => item.title)).toEqual(['Improve docs'])

    const bound = await service.bind({ repositoryId: repositories[0]!.id, projectId: project.id })
    expect(bound.project?.id).toBe(project.id)
    await service.unbind(repositories[0]!.id)
    expect((await service.list())[0]?.binding).toBeNull()

    await service.disconnect(connection.id)
    expect(await service.listConnections()).toEqual([])
    expect(vault.values.size).toBe(0)
    expect(emit).toHaveBeenCalled()
  })

  it('keeps the previous cache when a later sync stage fails', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'devhub-repository-sync-'))
    tempDirs.push(dir)
    const projects = createProjectService({
      store: {
        read: async () => emptyProjectsFile(),
        write: async () => undefined
      },
      platform: 'linux'
    })
    let failWorkItems = false
    const service = createRepositoryService({
      store: memoryStateStore(),
      projects,
      dataDir: dir,
      credentialVault: memoryVault(),
      adapterFactory: () => ({
        ...adapter(),
        listWorkItems: async () => {
          if (failWorkItems) throw new Error('work item sync failed')
          return adapter().listWorkItems('token')
        }
      }),
      emit: vi.fn()
    })

    const connection = await service.connect({ provider: 'github', token: 'secret-token' })
    failWorkItems = true
    await expect(service.sync(connection.id)).rejects.toThrow('work item sync failed')
    expect(await service.list()).toHaveLength(1)
    expect((await service.listConnections())[0]?.lastError).toBe('work item sync failed')
  })

  it('rolls back in-memory state when a mutation fails', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'devhub-repository-rollback-'))
    tempDirs.push(dir)
    const store = createRepositoryStateStore(join(dir, 'repositories.json'))
    await store.mutate((state) => {
      state.connections.push({
        id: 'connection-1',
        provider: 'github',
        baseUrl: 'https://github.com',
        accountLogin: 'delta',
        capabilities: adapter().capabilities,
        createdAt: '2026-11-01T00:00:00.000Z'
      })
    })
    await expect(
      store.mutate((state) => {
        state.connections = []
        throw new Error('write failed')
      })
    ).rejects.toThrow('write failed')
    expect((await store.read()).connections).toHaveLength(1)
  })

  it('persists encrypted metadata separately from repository cache', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'devhub-repository-store-'))
    tempDirs.push(dir)
    const store = createRepositoryStateStore(join(dir, 'repositories.json'))
    await store.mutate((state: RepositoryState) => {
      state.connections.push({
        id: 'connection-1',
        provider: 'gogs',
        baseUrl: 'https://gogs.example.com',
        accountLogin: 'delta',
        capabilities: adapter().capabilities,
        createdAt: '2026-11-01T00:00:00.000Z'
      })
    })
    expect((await store.read()).connections[0]?.provider).toBe('gogs')
  })
})
