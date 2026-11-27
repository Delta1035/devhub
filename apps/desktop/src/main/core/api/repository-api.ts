import type { DevhubApi } from '@devhub/shared'
import type { RepositoryService } from '../repositories/repository-service'

export function createRepositoryApi(
  repositories: RepositoryService
): Pick<
  DevhubApi,
  | 'listRepositoryConnections'
  | 'connectRepositoryAccount'
  | 'disconnectRepositoryAccount'
  | 'syncRepositoryAccount'
  | 'listRepositories'
  | 'getRepositoryDetail'
  | 'listRepositoryWorkItems'
  | 'cloneRepository'
  | 'bindRepository'
  | 'unbindRepository'
> {
  return {
    listRepositoryConnections: () => repositories.listConnections(),
    connectRepositoryAccount: (input) => repositories.connect(input),
    disconnectRepositoryAccount: (connectionId) => repositories.disconnect(connectionId),
    syncRepositoryAccount: (connectionId) => repositories.sync(connectionId),
    listRepositories: (query) => repositories.list(query),
    getRepositoryDetail: (repositoryId) => repositories.detail(repositoryId),
    listRepositoryWorkItems: (connectionId) => repositories.listWorkItems(connectionId),
    cloneRepository: (input) => repositories.clone(input),
    bindRepository: (input) => repositories.bind(input),
    unbindRepository: (repositoryId) => repositories.unbind(repositoryId)
  }
}
