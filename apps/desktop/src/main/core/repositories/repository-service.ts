import { randomUUID } from 'crypto'
import { z } from 'zod'
import {
  DevhubError,
  filterAndSortRepositories,
  repositoryBindInputSchema,
  repositoryCloneInputSchema,
  repositoryConnectionInputSchema,
  repositoryQuerySchema,
  type Repository,
  type RepositoryBinding,
  type RepositoryConnection,
  type RepositoryConnectionInput,
  type RepositoryDetail,
  type RepositoryQuery,
  type RepositoryView,
  type WorkItem
} from '@devhub/shared'
import type { ProjectService } from '../projects/project-service'
import { createRepositoryAdapter } from './adapters'
import { cloneRepositoryProject } from './clone-project'
import { normalizeRepositoryBaseUrl, repositoryCredentialKey } from './provider-utils'
import type { RepositoryStateStore } from './repository-store'
import type { CredentialVault, RemoteRepository, RepositoryAdapterFactory } from './types'

const repositoryIdSchema = z.string().min(1)

export interface RepositoryServiceDeps {
  store: RepositoryStateStore
  projects: ProjectService
  dataDir: string
  credentialVault?: CredentialVault
  adapterFactory?: RepositoryAdapterFactory
  emit: () => void
  now?: () => Date
  newId?: () => string
}

export interface RepositoryService {
  listConnections(): Promise<RepositoryConnection[]>
  connect(input: RepositoryConnectionInput): Promise<RepositoryConnection>
  disconnect(connectionId: string): Promise<void>
  sync(connectionId: string): Promise<RepositoryConnection>
  list(query?: RepositoryQuery): Promise<RepositoryView[]>
  detail(repositoryId: string): Promise<RepositoryDetail>
  listWorkItems(connectionId?: string): Promise<WorkItem[]>
  clone(input: unknown): Promise<RepositoryView>
  bind(input: unknown): Promise<RepositoryView>
  unbind(repositoryId: string): Promise<void>
}

export function createRepositoryService({
  store,
  projects,
  dataDir,
  credentialVault,
  adapterFactory = createRepositoryAdapter,
  emit,
  now = () => new Date(),
  newId = randomUUID
}: RepositoryServiceDeps): RepositoryService {
  const requireVault = (): CredentialVault => {
    if (!credentialVault) {
      throw new DevhubError(
        'REPOSITORY_CREDENTIAL_UNAVAILABLE',
        '当前系统没有可用的安全凭据存储，无法保存仓库访问令牌'
      )
    }
    return credentialVault
  }

  const findConnection = async (connectionId: string): Promise<RepositoryConnection> => {
    const parsedId = repositoryIdSchema.parse(connectionId)
    const state = await store.read()
    const connection = state.connections.find((item) => item.id === parsedId)
    if (!connection) {
      throw new DevhubError('REPOSITORY_CONNECTION_NOT_FOUND', '仓库连接不存在或已断开')
    }
    return connection
  }

  const findRepository = async (repositoryId: string): Promise<Repository> => {
    const parsedId = repositoryIdSchema.parse(repositoryId)
    const state = await store.read()
    const repository = state.repositories.find((item) => item.id === parsedId)
    if (!repository) throw new DevhubError('REPOSITORY_NOT_FOUND', '仓库不存在或尚未同步')
    return repository
  }

  const view = async (repository: Repository): Promise<RepositoryView> => {
    const state = await store.read()
    const binding = state.bindings.find((item) => item.repositoryId === repository.id) ?? null
    const project = binding
      ? ((await projects.list()).find((item) => item.id === binding.projectId) ?? null)
      : null
    return {
      ...repository,
      binding,
      project: project ? { id: project.id, name: project.name, path: project.path } : null
    }
  }

  const syncConnection = async (
    connection: RepositoryConnection,
    token: string
  ): Promise<RepositoryConnection> => {
    const adapter = adapterFactory(connection.provider, connection.baseUrl)
    try {
      const remoteRepositories = await adapter.listRepositories(token)
      const remoteWorkItems = await adapter.listWorkItems(token)
      const remotePipelines = adapter.listPipelines
        ? await adapter.listPipelines(token, remoteRepositories)
        : []
      const syncedAt = now().toISOString()
      await store.mutate((state) => {
        const current = state.connections.find((item) => item.id === connection.id)
        if (!current) throw new DevhubError('REPOSITORY_CONNECTION_NOT_FOUND', '仓库连接已断开')
        const ids = new Map(
          state.repositories
            .filter((item) => item.connectionId === connection.id)
            .map((item) => [item.remoteId, item.id])
        )
        const repositories = remoteRepositories.map((remote) =>
          mapRepository(remote, connection, ids, newId)
        )
        const byFullName = new Map(
          repositories.map((repository) => [repository.fullName.toLocaleLowerCase(), repository.id])
        )
        state.repositories = [
          ...state.repositories.filter((item) => item.connectionId !== connection.id),
          ...repositories
        ]
        state.workItems = [
          ...state.workItems.filter((item) => item.connectionId !== connection.id),
          ...remoteWorkItems.map((item) => ({
            ...item,
            id: newId(),
            connectionId: connection.id,
            repositoryId: byFullName.get(item.repositoryFullName.toLocaleLowerCase()) ?? null
          }))
        ]
        state.pipelines = [
          ...state.pipelines.filter((item) => item.connectionId !== connection.id),
          ...remotePipelines.map((item) => ({
            ...item,
            id: newId(),
            connectionId: connection.id,
            repositoryId: byFullName.get(item.repositoryFullName.toLocaleLowerCase()) ?? null
          }))
        ]
        current.lastSyncedAt = syncedAt
        delete current.lastError
      })
      emit()
      return findConnection(connection.id)
    } catch (error) {
      const message = error instanceof Error ? error.message : '同步失败'
      await store.mutate((state) => {
        const current = state.connections.find((item) => item.id === connection.id)
        if (current) current.lastError = message
      })
      emit()
      throw error
    }
  }

  const bindProject = async (
    repositoryId: string,
    projectId: string,
    localPath: string
  ): Promise<void> => {
    const parsed = repositoryBindInputSchema.parse({ repositoryId, projectId })
    await projects.get(parsed.projectId)
    await store.mutate((state) => {
      const repository = state.repositories.find((item) => item.id === parsed.repositoryId)
      if (!repository) throw new DevhubError('REPOSITORY_NOT_FOUND', '仓库不存在或尚未同步')
      const existing = state.bindings.find((item) => item.repositoryId === parsed.repositoryId)
      const binding: RepositoryBinding = {
        id: existing?.id ?? newId(),
        repositoryId: parsed.repositoryId,
        projectId: parsed.projectId,
        localPath,
        createdAt: existing?.createdAt ?? now().toISOString()
      }
      if (existing) Object.assign(existing, binding)
      else state.bindings.push(binding)
    })
  }

  return {
    listConnections: async () => (await store.read()).connections,
    async connect(input) {
      const parsed = repositoryConnectionInputSchema.parse(input)
      const baseUrl = normalizeRepositoryBaseUrl(parsed.provider, parsed.baseUrl)
      const adapter = adapterFactory(parsed.provider, baseUrl)
      const account = await adapter.authenticate(parsed.token)
      const connection: RepositoryConnection = {
        id: newId(),
        provider: parsed.provider,
        baseUrl,
        accountLogin: account.login,
        accountName: account.name,
        avatarUrl: account.avatarUrl,
        capabilities: adapter.capabilities,
        createdAt: now().toISOString()
      }
      const vault = requireVault()
      await vault.set(repositoryCredentialKey(connection.id), parsed.token)
      try {
        await store.mutate((state) => state.connections.push(connection))
      } catch (error) {
        await vault.delete(repositoryCredentialKey(connection.id)).catch(() => undefined)
        throw error
      }
      emit()
      return syncConnection(connection, parsed.token)
    },
    async disconnect(connectionId) {
      await findConnection(connectionId)
      await store.mutate((state) => {
        const repositoryIds = new Set(
          state.repositories
            .filter((item) => item.connectionId === connectionId)
            .map((item) => item.id)
        )
        state.connections = state.connections.filter((item) => item.id !== connectionId)
        state.repositories = state.repositories.filter((item) => item.connectionId !== connectionId)
        state.workItems = state.workItems.filter((item) => item.connectionId !== connectionId)
        state.pipelines = state.pipelines.filter((item) => item.connectionId !== connectionId)
        state.bindings = state.bindings.filter((item) => !repositoryIds.has(item.repositoryId))
      })
      await credentialVault?.delete(repositoryCredentialKey(connectionId))
      emit()
    },
    sync: async (connectionId) => {
      const connection = await findConnection(connectionId)
      const token = await requireVault().get(repositoryCredentialKey(connectionId))
      if (!token) {
        throw new DevhubError('REPOSITORY_AUTH_FAILED', '仓库访问令牌已丢失，请重新连接账号')
      }
      return syncConnection(connection, token)
    },
    async list(query) {
      const parsed = repositoryQuerySchema.parse(query ?? {})
      const state = await store.read()
      const all = await Promise.all(state.repositories.map((repository) => view(repository)))
      return filterAndSortRepositories(all, parsed)
    },
    async detail(repositoryId) {
      const repository = await findRepository(repositoryId)
      const state = await store.read()
      const repositoryView = await view(repository)
      return {
        repository,
        binding: repositoryView.binding,
        project: repositoryView.project,
        workItems: state.workItems.filter(
          (item) =>
            item.repositoryId === repository.id ||
            (!item.repositoryId &&
              item.repositoryFullName.toLocaleLowerCase() ===
                repository.fullName.toLocaleLowerCase())
        ),
        pipelines: state.pipelines.filter((item) => item.repositoryId === repository.id)
      }
    },
    listWorkItems: async (connectionId) => {
      const parsedId = connectionId ? repositoryIdSchema.parse(connectionId) : undefined
      const state = await store.read()
      return parsedId
        ? state.workItems.filter((item) => item.connectionId === parsedId)
        : state.workItems
    },
    async clone(input) {
      const parsed = repositoryCloneInputSchema.parse(input)
      const repository = await findRepository(parsed.repositoryId)
      await findConnection(repository.connectionId)
      const token =
        parsed.protocol === 'https'
          ? ((await requireVault().get(repositoryCredentialKey(repository.connectionId))) ??
            undefined)
          : undefined
      if (parsed.protocol === 'https' && !token)
        throw new DevhubError('REPOSITORY_AUTH_FAILED', '仓库访问令牌已丢失，请重新连接账号')
      await cloneRepositoryProject({
        input: parsed,
        token,
        cloneUrl: repository.httpsCloneUrl ?? repository.url,
        sshCloneUrl: repository.sshCloneUrl,
        targetName: repository.name,
        projects,
        dataDir,
        bind: (projectId, localPath) => bindProject(repository.id, projectId, localPath)
      })
      emit()
      return view(repository)
    },
    async bind(input) {
      const parsed = repositoryBindInputSchema.parse(input)
      const project = await projects.get(parsed.projectId)
      await bindProject(parsed.repositoryId, parsed.projectId, project.path)
      emit()
      return view(await findRepository(parsed.repositoryId))
    },
    async unbind(repositoryId) {
      const parsedId = repositoryIdSchema.parse(repositoryId)
      await store.mutate((state) => {
        state.bindings = state.bindings.filter((item) => item.repositoryId !== parsedId)
      })
      emit()
    }
  }
}

function mapRepository(
  remote: RemoteRepository,
  connection: RepositoryConnection,
  ids: Map<string, string>,
  newId: () => string
): Repository {
  return {
    ...remote,
    id: ids.get(remote.remoteId) ?? newId(),
    connectionId: connection.id,
    provider: connection.provider
  }
}
