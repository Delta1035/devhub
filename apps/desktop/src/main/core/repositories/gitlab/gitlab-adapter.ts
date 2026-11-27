import type { PipelineStatus, WorkItemReason } from '@devhub/shared'
import {
  createProviderHttpClient,
  type ProviderHttpClient,
  type ProviderHttpResponse
} from '../http-client'
import { dateValue } from '../provider-utils'
import type {
  RemoteAccount,
  RemotePipeline,
  RemoteRepository,
  RemoteWorkItem,
  RepositoryAdapter
} from '../types'

interface GitlabUser {
  username: string
  name?: string | null
  avatar_url?: string
}

interface GitlabProject {
  id: number
  name: string
  path_with_namespace: string
  namespace: { full_path: string }
  web_url: string
  http_url_to_repo?: string
  ssh_url_to_repo?: string
  default_branch?: string | null
  visibility: string
  archived: boolean
  language?: string | null
  star_count: number
  forks_count: number
  created_at: string
  last_activity_at: string
}

interface GitlabWorkItem {
  id: number
  iid: number
  title: string
  web_url: string
  state: string
  author: { username: string }
  created_at: string
  updated_at: string
  references: { full: string }
}

interface GitlabPipeline {
  id: number
  status: string
  ref: string
  web_url: string
  created_at: string
  updated_at: string
}

const pipelineStatuses = new Set<PipelineStatus>([
  'created',
  'waiting_for_resource',
  'preparing',
  'pending',
  'running',
  'success',
  'failed',
  'canceled',
  'skipped',
  'manual'
])

export function createGitlabAdapter(apiUrl: string, fetchFn?: typeof fetch): RepositoryAdapter {
  const client = createProviderHttpClient({ apiUrl, fetchFn })
  return {
    provider: 'gitlab',
    capabilities: {
      repositories: true,
      issues: true,
      pullRequests: false,
      mergeRequests: true,
      pipelines: true,
      clone: true
    },
    authenticate: (token) => authenticate(client, token),
    listRepositories: (token) => listRepositories(client, token),
    listWorkItems: (token) => listWorkItems(client, token),
    listPipelines: (token, repositories) => listPipelines(client, token, repositories)
  }
}

async function authenticate(client: ProviderHttpClient, token: string): Promise<RemoteAccount> {
  const { data } = await client.get<GitlabUser>('/user', token)
  return { login: data.username, name: data.name ?? undefined, avatarUrl: data.avatar_url }
}

async function listRepositories(
  client: ProviderHttpClient,
  token: string
): Promise<RemoteRepository[]> {
  const projects = await getAll<GitlabProject>(
    client,
    token,
    '/projects?membership=true&simple=true&per_page=100&page=1&order_by=last_activity_at&sort=desc'
  )
  return projects.map((project) => ({
    remoteId: String(project.id),
    namespace: project.namespace.full_path,
    name: project.name,
    fullName: project.path_with_namespace,
    url: project.web_url,
    httpsCloneUrl: project.http_url_to_repo,
    sshCloneUrl: project.ssh_url_to_repo,
    defaultBranch: project.default_branch ?? undefined,
    private: project.visibility !== 'public',
    archived: project.archived,
    language: project.language ?? undefined,
    stars: project.star_count,
    forks: project.forks_count,
    createdAt: project.created_at,
    updatedAt: dateValue(project.last_activity_at, project.created_at),
    pushedAt: project.last_activity_at
  }))
}

async function listWorkItems(client: ProviderHttpClient, token: string): Promise<RemoteWorkItem[]> {
  const queries: { path: string; kind: 'issue' | 'merge_request'; reason: WorkItemReason }[] = [
    { path: '/issues?scope=assigned_to_me&state=opened', kind: 'issue', reason: 'assigned' },
    {
      path: '/merge_requests?scope=assigned_to_me&state=opened',
      kind: 'merge_request',
      reason: 'assigned'
    },
    {
      path: '/merge_requests?scope=created_by_me&state=opened',
      kind: 'merge_request',
      reason: 'authored'
    }
  ]
  const groups = await Promise.all(
    queries.map(async ({ path, kind, reason }) => {
      const items = await getAll<GitlabWorkItem>(client, token, `${path}&per_page=100&page=1`)
      return items.map((item) => mapWorkItem(item, kind, reason))
    })
  )
  return deduplicate(groups.flat())
}

function mapWorkItem(
  item: GitlabWorkItem,
  kind: 'issue' | 'merge_request',
  reason: WorkItemReason
): RemoteWorkItem {
  const repositoryFullName = item.references.full.split('#')[0] ?? ''
  return {
    remoteId: String(item.id),
    repositoryFullName,
    number: item.iid,
    kind,
    reason,
    state: item.state === 'merged' ? 'merged' : item.state === 'closed' ? 'closed' : 'open',
    title: item.title,
    url: item.web_url,
    author: item.author.username,
    createdAt: dateValue(item.created_at),
    updatedAt: dateValue(item.updated_at, item.created_at)
  }
}

async function listPipelines(
  client: ProviderHttpClient,
  token: string,
  repositories: RemoteRepository[]
): Promise<RemotePipeline[]> {
  const pipelines: RemotePipeline[] = []
  for (const repository of repositories) {
    const response = await client.get<GitlabPipeline[]>(
      `/projects/${encodeURIComponent(repository.remoteId)}/pipelines?per_page=5`,
      token
    )
    for (const pipeline of response.data) {
      pipelines.push({
        remoteId: String(pipeline.id),
        repositoryFullName: repository.fullName,
        status: pipelineStatuses.has(pipeline.status as PipelineStatus)
          ? (pipeline.status as PipelineStatus)
          : 'pending',
        ref: pipeline.ref,
        url: pipeline.web_url,
        createdAt: dateValue(pipeline.created_at),
        updatedAt: dateValue(pipeline.updated_at, pipeline.created_at)
      })
    }
  }
  return pipelines
}

function deduplicate(items: RemoteWorkItem[]): RemoteWorkItem[] {
  const priority: Record<WorkItemReason, number> = { assigned: 0, authored: 1, review_requested: 2 }
  const result = new Map<string, RemoteWorkItem>()
  for (const item of items) {
    const key = `${item.kind}:${item.repositoryFullName}:${item.number}`
    const current = result.get(key)
    if (!current || priority[item.reason] > priority[current.reason]) result.set(key, item)
  }
  return [...result.values()]
}

async function getAll<T>(
  client: ProviderHttpClient,
  token: string,
  firstPath: string
): Promise<T[]> {
  const items: T[] = []
  let path: string | null = firstPath
  while (path) {
    const response: ProviderHttpResponse<T[]> = await client.get<T[]>(path, token)
    if (!Array.isArray(response.data)) break
    items.push(...response.data)
    path = response.headers.get('x-next-page') || null
    if (path) path = `${firstPath.split('?')[0]}?per_page=100&page=${encodeURIComponent(path)}`
  }
  return items
}

export function gitlabApiUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/$/, '')}/api/v4`
}
