import type {
  DevhubApi,
  Project,
  RepositoryConnection,
  RepositoryView,
  WorkItem
} from '@devhub/shared'
import { mockProjects } from './mock-data'
import { mockEvents } from './mock-events'

const createdAt = '2026-11-01T08:00:00.000Z'
const updatedAt = '2026-11-27T08:00:00.000Z'

const connection: RepositoryConnection = {
  id: 'repo-connection-github',
  provider: 'github',
  baseUrl: 'https://github.com',
  accountLogin: 'delta1035',
  accountName: 'Delta',
  capabilities: {
    repositories: true,
    issues: true,
    pullRequests: true,
    mergeRequests: false,
    pipelines: false,
    clone: true
  },
  createdAt,
  lastSyncedAt: updatedAt
}

const repositories: RepositoryView[] = [
  {
    id: 'repo-devhub',
    connectionId: connection.id,
    provider: 'github',
    remoteId: '1001',
    namespace: 'Delta1035',
    name: 'devhub',
    fullName: 'Delta1035/devhub',
    description: '本地项目脚本与进程管理器',
    url: 'https://github.com/Delta1035/devhub',
    httpsCloneUrl: 'https://github.com/Delta1035/devhub.git',
    sshCloneUrl: 'git@github.com:Delta1035/devhub.git',
    defaultBranch: 'main',
    private: false,
    archived: false,
    language: 'TypeScript',
    stars: 42,
    forks: 3,
    createdAt,
    updatedAt,
    binding: {
      id: 'binding-devhub',
      repositoryId: 'repo-devhub',
      projectId: 'proj-shop-web',
      localPath: 'D:\\projects\\devhub',
      createdAt
    },
    project: { id: 'proj-shop-web', name: 'devhub', path: 'D:\\projects\\devhub' }
  },
  {
    id: 'repo-electron-template',
    connectionId: connection.id,
    provider: 'github',
    remoteId: '1002',
    namespace: 'Delta1035',
    name: 'electron-desktop-template',
    fullName: 'Delta1035/electron-desktop-template',
    description: 'Electron 桌面应用模板',
    url: 'https://github.com/Delta1035/electron-desktop-template',
    httpsCloneUrl: 'https://github.com/Delta1035/electron-desktop-template.git',
    sshCloneUrl: 'git@github.com:Delta1035/electron-desktop-template.git',
    defaultBranch: 'main',
    private: false,
    archived: false,
    language: 'TypeScript',
    stars: 8,
    forks: 0,
    createdAt,
    updatedAt: '2026-11-20T08:00:00.000Z',
    binding: null,
    project: null
  }
]

const workItems: WorkItem[] = [
  {
    id: 'work-1',
    connectionId: connection.id,
    repositoryId: 'repo-devhub',
    repositoryFullName: 'Delta1035/devhub',
    remoteId: '2001',
    number: 150,
    kind: 'pull_request',
    reason: 'review_requested',
    state: 'open',
    title: 'feat(repositories): 多平台仓库管理器',
    url: 'https://github.com/Delta1035/devhub/pull/150',
    author: 'delta1035',
    createdAt,
    updatedAt
  },
  {
    id: 'work-2',
    connectionId: connection.id,
    repositoryId: 'repo-electron-template',
    repositoryFullName: 'Delta1035/electron-desktop-template',
    remoteId: '2002',
    number: 18,
    kind: 'issue',
    reason: 'assigned',
    state: 'open',
    title: '补齐 Windows 安装包签名验证',
    url: 'https://github.com/Delta1035/electron-desktop-template/issues/18',
    author: 'delta1035',
    createdAt,
    updatedAt
  }
]

export function createMockRepositoryApi(): Pick<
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
    listRepositoryConnections: async () => [connection],
    connectRepositoryAccount: async () => {
      mockEvents.emit({ type: 'repositories-updated' })
      return connection
    },
    disconnectRepositoryAccount: async () => {
      mockEvents.emit({ type: 'repositories-updated' })
    },
    syncRepositoryAccount: async () => {
      mockEvents.emit({ type: 'repositories-updated' })
      return connection
    },
    listRepositories: async () => repositories.map((repository) => ({ ...repository })),
    getRepositoryDetail: async (repositoryId) => {
      const repository = requireRepository(repositoryId)
      return {
        repository,
        binding: repository.binding,
        project: repository.project,
        workItems: workItems.filter((item) => item.repositoryId === repository.id),
        pipelines: []
      }
    },
    listRepositoryWorkItems: async () => workItems.map((item) => ({ ...item })),
    cloneRepository: async (input) => {
      const repository = requireRepository(input.repositoryId)
      const project = requireProject()
      repository.binding = {
        id: `binding-${repository.id}`,
        repositoryId: repository.id,
        projectId: project.id,
        localPath: project.path,
        createdAt: new Date().toISOString()
      }
      repository.project = { id: project.id, name: project.name, path: project.path }
      mockEvents.emit({ type: 'repositories-updated' })
      return repository
    },
    bindRepository: async (input) => {
      const repository = requireRepository(input.repositoryId)
      const project = requireProject(input.projectId)
      repository.binding = {
        id: `binding-${repository.id}`,
        repositoryId: repository.id,
        projectId: project.id,
        localPath: project.path,
        createdAt: new Date().toISOString()
      }
      repository.project = { id: project.id, name: project.name, path: project.path }
      mockEvents.emit({ type: 'repositories-updated' })
      return repository
    },
    unbindRepository: async (repositoryId) => {
      const repository = repositories.find((item) => item.id === repositoryId)
      if (repository) {
        repository.binding = null
        repository.project = null
      }
      mockEvents.emit({ type: 'repositories-updated' })
    }
  }
}

function requireRepository(repositoryId?: string): RepositoryView {
  const repository = repositories.find((item) => item.id === repositoryId) ?? repositories[0]
  if (!repository) throw new Error('Mock repository data is empty')
  return repository
}

function requireProject(projectId?: string): Project {
  const project = mockProjects.find((item) => item.id === projectId) ?? mockProjects[0]
  if (!project) throw new Error('Mock project data is empty')
  return project
}
