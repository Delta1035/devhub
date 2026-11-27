import type { RepositoryProvider, WorkItemKind, WorkItemReason } from '@devhub/shared'
import { createProviderHttpClient, type ProviderHttpClient } from './http-client'
import { dateValue } from './provider-utils'
import type { RemoteAccount, RemoteRepository, RemoteWorkItem, RepositoryAdapter } from './types'

interface ForgeUser {
  login: string
  name?: string | null
  avatar_url?: string
}

interface ForgeRepository {
  id: number
  name: string
  full_name: string
  owner: { login: string }
  description?: string | null
  html_url: string
  clone_url?: string
  ssh_url?: string
  default_branch?: string
  private: boolean
  archived: boolean
  language?: string | null
  stargazers_count?: number
  forks_count?: number
  created_at?: string
  updated_at: string
  pushed_at?: string | null
}

interface ForgeIssue {
  number: number
  title: string
  html_url: string
  state: string
  user: { login: string }
  assignee?: { login: string } | null
  created_at: string
  updated_at: string
  repository: { full_name: string }
  pull_request?: unknown
}

interface ForgePullRequest {
  number: number
  title: string
  html_url: string
  state: string
  merged_at?: string | null
  user: { login: string }
  created_at: string
  updated_at: string
  base: { repo: { full_name: string } }
}

interface ForgeAdapterOptions {
  provider: RepositoryProvider
  apiUrl: string
  pageSizeParameter: 'limit' | 'per_page'
  fetchFn?: typeof fetch
}

export function createForgeAdapter({
  provider,
  apiUrl,
  pageSizeParameter,
  fetchFn
}: ForgeAdapterOptions): RepositoryAdapter {
  const client = createProviderHttpClient({ apiUrl, fetchFn })
  const pageSize = pageSizeParameter === 'limit' ? 50 : 100

  return {
    provider,
    capabilities: {
      repositories: true,
      issues: true,
      pullRequests: true,
      mergeRequests: false,
      pipelines: false,
      clone: true
    },
    authenticate: (token) => authenticate(client, token),
    listRepositories: (token) => listRepositories(client, token, pageSizeParameter, pageSize),
    listWorkItems: (token) => listWorkItems(client, token, pageSizeParameter, pageSize)
  }
}

async function authenticate(client: ProviderHttpClient, token: string): Promise<RemoteAccount> {
  const { data } = await client.get<ForgeUser>('/user', token)
  return { login: data.login, name: data.name ?? undefined, avatarUrl: data.avatar_url }
}

async function listRepositories(
  client: ProviderHttpClient,
  token: string,
  pageSizeParameter: 'limit' | 'per_page',
  pageSize: number
): Promise<RemoteRepository[]> {
  const repos = await getAll<ForgeRepository>(
    client,
    token,
    `/user/repos?${pageSizeParameter}=${pageSize}&page=1&sort=updated`
  )
  return repos.map((repo) => ({
    remoteId: String(repo.id),
    namespace: repo.owner.login,
    name: repo.name,
    fullName: repo.full_name,
    description: repo.description ?? undefined,
    url: repo.html_url,
    httpsCloneUrl: repo.clone_url,
    sshCloneUrl: repo.ssh_url,
    defaultBranch: repo.default_branch,
    private: repo.private,
    archived: repo.archived,
    language: repo.language ?? undefined,
    stars: repo.stargazers_count,
    forks: repo.forks_count,
    createdAt: repo.created_at,
    updatedAt: dateValue(repo.updated_at, repo.created_at),
    pushedAt: repo.pushed_at ?? undefined
  }))
}

async function listWorkItems(
  client: ProviderHttpClient,
  token: string,
  pageSizeParameter: 'limit' | 'per_page',
  pageSize: number
): Promise<RemoteWorkItem[]> {
  const account = await authenticate(client, token)
  const repositories = await listRepositories(client, token, pageSizeParameter, pageSize)
  const batches: RemoteWorkItem[][] = []
  for (let index = 0; index < repositories.length; index += 4) {
    const batch = repositories.slice(index, index + 4)
    const results = await Promise.all(
      batch.map(async (repo) => {
        const [issues, pulls] = await Promise.all([
          listRepositoryIssues(client, token, repo.fullName, pageSizeParameter, pageSize),
          listRepositoryPulls(client, token, repo.fullName, pageSizeParameter, pageSize)
        ])
        return [
          ...issues
            .filter((issue) => issue.assignee?.login === account.login && !issue.pull_request)
            .map((issue) => mapIssue(issue, 'assigned')),
          ...pulls.filter((pull) => pull.user.login === account.login).map((pull) => mapPull(pull))
        ]
      })
    )
    batches.push(...results)
  }
  return deduplicate(batches.flat())
}

async function listRepositoryIssues(
  client: ProviderHttpClient,
  token: string,
  fullName: string,
  pageSizeParameter: 'limit' | 'per_page',
  pageSize: number
): Promise<ForgeIssue[]> {
  const path = repositoryApiPath(fullName, 'issues')
  return getAll<ForgeIssue>(
    client,
    token,
    `${path}?state=open&${pageSizeParameter}=${pageSize}&page=1`
  )
}

async function listRepositoryPulls(
  client: ProviderHttpClient,
  token: string,
  fullName: string,
  pageSizeParameter: 'limit' | 'per_page',
  pageSize: number
): Promise<ForgePullRequest[]> {
  const path = repositoryApiPath(fullName, 'pulls')
  return getAll<ForgePullRequest>(
    client,
    token,
    `${path}?state=open&${pageSizeParameter}=${pageSize}&page=1`
  )
}

function repositoryApiPath(fullName: string, resource: 'issues' | 'pulls'): string {
  const [owner = '', name = ''] = fullName.split('/')
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/${resource}`
}

function mapIssue(issue: ForgeIssue, reason: WorkItemReason): RemoteWorkItem {
  return {
    remoteId: `${issue.repository.full_name}#${issue.number}`,
    repositoryFullName: issue.repository.full_name,
    number: issue.number,
    kind: 'issue' satisfies WorkItemKind,
    reason,
    state: 'open',
    title: issue.title,
    url: issue.html_url,
    author: issue.user.login,
    createdAt: dateValue(issue.created_at),
    updatedAt: dateValue(issue.updated_at, issue.created_at)
  }
}

function mapPull(pull: ForgePullRequest): RemoteWorkItem {
  return {
    remoteId: `${pull.base.repo.full_name}#${pull.number}`,
    repositoryFullName: pull.base.repo.full_name,
    number: pull.number,
    kind: 'pull_request',
    reason: 'authored',
    state: pull.merged_at ? 'merged' : pull.state === 'closed' ? 'closed' : 'open',
    title: pull.title,
    url: pull.html_url,
    author: pull.user.login,
    createdAt: dateValue(pull.created_at),
    updatedAt: dateValue(pull.updated_at, pull.created_at)
  }
}

function deduplicate(items: RemoteWorkItem[]): RemoteWorkItem[] {
  const result = new Map<string, RemoteWorkItem>()
  for (const item of items)
    result.set(`${item.kind}:${item.repositoryFullName}:${item.number}`, item)
  return [...result.values()]
}

async function getAll<T>(
  client: ProviderHttpClient,
  token: string,
  firstPath: string
): Promise<T[]> {
  const items: T[] = []
  let page = 1
  while (true) {
    const url = new URL(firstPath, 'https://placeholder.invalid')
    url.searchParams.set('page', String(page))
    const response = await client.get<T[]>(`${url.pathname}${url.search}`, token)
    if (!Array.isArray(response.data) || response.data.length === 0) break
    items.push(...response.data)
    const pageSize = Number(url.searchParams.get('limit') ?? url.searchParams.get('per_page'))
    if (response.data.length < pageSize) break
    page += 1
  }
  return items
}
