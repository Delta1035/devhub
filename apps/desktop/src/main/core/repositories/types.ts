import type {
  RepositoryCapabilities,
  RepositoryProvider,
  WorkItemKind,
  WorkItemReason,
  WorkItemState,
  PipelineStatus
} from '@devhub/shared'

export interface CredentialVault {
  set(key: string, value: string): Promise<void>
  get(key: string): Promise<string | null>
  delete(key: string): Promise<void>
}

export interface RemoteAccount {
  login: string
  name?: string
  avatarUrl?: string
}

export interface RemoteRepository {
  remoteId: string
  namespace: string
  name: string
  fullName: string
  description?: string
  url: string
  httpsCloneUrl?: string
  sshCloneUrl?: string
  defaultBranch?: string
  private: boolean
  archived: boolean
  language?: string
  stars?: number
  forks?: number
  createdAt?: string
  updatedAt: string
  pushedAt?: string
}

export interface RemoteWorkItem {
  remoteId: string
  repositoryFullName: string
  number: number
  kind: WorkItemKind
  reason: WorkItemReason
  state: WorkItemState
  title: string
  url: string
  author: string
  createdAt: string
  updatedAt: string
}

export interface RemotePipeline {
  remoteId: string
  repositoryFullName: string
  status: PipelineStatus
  ref: string
  url: string
  createdAt: string
  updatedAt: string
}

export interface RepositoryAdapter {
  provider: RepositoryProvider
  capabilities: RepositoryCapabilities
  authenticate(token: string): Promise<RemoteAccount>
  listRepositories(token: string): Promise<RemoteRepository[]>
  listWorkItems(token: string): Promise<RemoteWorkItem[]>
  listPipelines?(token: string, repositories: RemoteRepository[]): Promise<RemotePipeline[]>
}

export type RepositoryAdapterFactory = (
  provider: RepositoryProvider,
  baseUrl: string
) => RepositoryAdapter
