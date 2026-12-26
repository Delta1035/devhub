import type { RemoteAccount, RemoteRepository, RemoteWorkItem } from '../types'
import { dateValue } from '../provider-utils'
import type { RepositoryAdapter } from '../types'
import { createProviderHttpClient, nextLink, type ProviderHttpClient } from '../http-client'

interface GithubUser {
  login: string
  name?: string | null
  avatar_url?: string
}

interface GithubRepository {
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

interface GithubSearchItem {
  id: number
  number: number
  title: string
  html_url: string
  state: string
  user: { login: string }
  created_at: string
  updated_at: string
  repository_url: string
  pull_request?: { url: string }
  draft?: boolean
}

interface GithubSearchResponse {
  items: GithubSearchItem[]
}

export function createGithubAdapter(apiUrl: string, fetchFn?: typeof fetch): RepositoryAdapter {
  const client = createProviderHttpClient({ apiUrl, fetchFn })

  return {
    provider: 'github',
    capabilities: {
      repositories: true,
      issues: true,
      pullRequests: true,
      mergeRequests: false,
      pipelines: false,
      clone: true
    },
    authenticate: (token) => authenticate(client, token),
    listRepositories: (token) => listRepositories(client, token),
    listWorkItems: (token) => listWorkItems(client, token)
  }
}

async function authenticate(client: ProviderHttpClient, token: string): Promise<RemoteAccount> {
  const { data } = await client.get<GithubUser>('/user', token)
  return {
    login: data.login,
    name: data.name ?? undefined,
    avatarUrl: data.avatar_url
  }
}

async function listRepositories(
  client: ProviderHttpClient,
  token: string
): Promise<RemoteRepository[]> {
  const items = await getAll<GithubRepository>(
    client,
    token,
    '/user/repos?per_page=100&affiliation=owner,collaborator,organization_member&sort=updated'
  )
  return items.map(mapRepository)
}

function mapRepository(repo: GithubRepository): RemoteRepository {
  return {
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
  }
}

async function listWorkItems(client: ProviderHttpClient, token: string): Promise<RemoteWorkItem[]> {
  const queries: {
    query: string
    kind: 'issue' | 'pull_request'
    reason: RemoteWorkItem['reason']
  }[] = [
    { query: 'is:issue is:open assignee:@me', kind: 'issue', reason: 'assigned' },
    { query: 'is:pr is:open author:@me', kind: 'pull_request', reason: 'authored' },
    {
      query: 'is:pr is:open review-requested:@me',
      kind: 'pull_request',
      reason: 'review_requested'
    }
  ]
  const groups = await Promise.all(
    queries.map(async ({ query, kind, reason }) => {
      const items = await search(client, token, query)
      return items.map((item) => mapWorkItem(item, kind, reason))
    })
  )
  return deduplicateWorkItems(groups.flat())
}

function mapWorkItem(
  item: GithubSearchItem,
  kind: RemoteWorkItem['kind'],
  reason: RemoteWorkItem['reason']
): RemoteWorkItem {
  const parts = item.repository_url.split('/')
  const repositoryFullName = parts.slice(-2).join('/')
  return {
    remoteId: String(item.id),
    repositoryFullName,
    number: item.number,
    kind,
    reason,
    state: 'open',
    title: item.title,
    url: item.html_url,
    author: item.user.login,
    createdAt: dateValue(item.created_at),
    updatedAt: dateValue(item.updated_at, item.created_at)
  }
}

function deduplicateWorkItems(items: RemoteWorkItem[]): RemoteWorkItem[] {
  const priority: Record<RemoteWorkItem['reason'], number> = {
    assigned: 0,
    authored: 1,
    review_requested: 2
  }
  const result = new Map<string, RemoteWorkItem>()
  for (const item of items) {
    const key = `${item.kind}:${item.repositoryFullName}:${item.number}`
    const current = result.get(key)
    if (!current || priority[item.reason] > priority[current.reason]) result.set(key, item)
  }
  return [...result.values()]
}

async function search(
  client: ProviderHttpClient,
  token: string,
  query: string
): Promise<GithubSearchItem[]> {
  const items: GithubSearchItem[] = []
  let path: string | null =
    `/search/issues?q=${encodeURIComponent(query)}&per_page=100&sort=updated`
  while (path) {
    const response = await client.get<GithubSearchResponse>(path, token)
    items.push(...response.data.items)
    path = nextLink(response.headers)
  }
  return items
}

async function getAll<T>(
  client: ProviderHttpClient,
  token: string,
  firstPath: string
): Promise<T[]> {
  const items: T[] = []
  let path: string | null = firstPath
  while (path) {
    const response = await client.get<T[]>(path, token)
    if (!Array.isArray(response.data)) break
    items.push(...response.data)
    path = nextLink(response.headers)
  }
  return items
}

export function githubApiUrl(baseUrl: string): string {
  return baseUrl === 'https://github.com'
    ? 'https://api.github.com'
    : `${baseUrl.replace(/\/$/, '')}/api/v3`
}
