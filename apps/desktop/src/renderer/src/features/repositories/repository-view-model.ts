import {
  filterAndSortRepositories,
  repositoryDefaultBaseUrls,
  type Project,
  type RepositoryConnection,
  type RepositoryConnectionInput,
  type RepositoryDetail,
  type RepositoryProvider,
  type RepositoryQuery,
  type RepositoryView,
  type WorkItem
} from '@devhub/shared'

export interface RepositoryOverview {
  connectionCount: number
  repositoryCount: number
  pendingCount: number
}

export const emptyRepositoryQuery: RepositoryQuery = {
  search: '',
  filter: 'all',
  sort: 'updated'
}

export function repositoryOverview(
  connections: RepositoryConnection[],
  repositories: RepositoryView[],
  workItems: WorkItem[]
): RepositoryOverview {
  return {
    connectionCount: connections.length,
    repositoryCount: repositories.length,
    pendingCount: workItems.filter((item) => item.state === 'open').length
  }
}

export function repositoryQuery(
  search: string,
  connectionId: string,
  filter: RepositoryQuery['filter'],
  sort: RepositoryQuery['sort']
): RepositoryQuery {
  return {
    search: search.trim(),
    ...(connectionId ? { connectionId } : {}),
    filter,
    sort
  }
}

/** Immediate client-side filtering keeps the controls responsive while the query refetches. */
export function selectRepositories(
  repositories: RepositoryView[],
  query: RepositoryQuery
): RepositoryView[] {
  return filterAndSortRepositories([...repositories], query)
}

export function bindableProjects(
  projects: Project[],
  repositories: RepositoryView[],
  repositoryId: string
): Project[] {
  const boundProjectIds = new Set(
    repositories
      .filter((repository) => repository.id !== repositoryId)
      .map((repository) => repository.binding?.projectId)
      .filter((projectId): projectId is string => Boolean(projectId))
  )
  return projects.filter((project) => !boundProjectIds.has(project.id))
}

export function repositoryConnectionDraft(
  provider: RepositoryProvider,
  baseUrl: string,
  token: string
): { input: RepositoryConnectionInput } | { error: string } {
  const normalizedUrl = baseUrl.trim().replace(/\/+$/, '')
  if (!token.trim()) return { error: '请输入个人访问令牌（PAT）' }
  if (!normalizedUrl) return { error: '请输入自建实例地址' }
  try {
    const url = new URL(normalizedUrl)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('protocol')
    if (url.username || url.password || url.search || url.hash) throw new Error('credentials')
  } catch {
    return { error: '实例地址必须是有效的 HTTP(S) 地址' }
  }
  return {
    input: {
      provider,
      baseUrl: normalizedUrl || repositoryDefaultBaseUrls[provider],
      token: token.trim()
    }
  }
}

export function cloneDraft(
  repository: RepositoryView,
  parentDirectory: string,
  protocol: 'https' | 'ssh'
): { parentDirectory: string; protocol: 'https' | 'ssh' } | { error: string } {
  if (!parentDirectory.trim()) return { error: '请选择克隆目录' }
  if (protocol === 'https' ? !repository.httpsCloneUrl : !repository.sshCloneUrl) {
    return { error: `该仓库未提供 ${protocol.toUpperCase()} 克隆地址` }
  }
  return { parentDirectory: parentDirectory.trim(), protocol }
}

export function repositoryCounts(detail: RepositoryDetail): {
  workItems: number
  pipelines: number
} {
  return { workItems: detail.workItems.length, pipelines: detail.pipelines.length }
}

export function formatRepositoryDate(iso: string | undefined): string {
  if (!iso) return '未知'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '未知'
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  }).format(date)
}

export function pipelineVariant(
  status: RepositoryDetail['pipelines'][number]['status']
): 'default' | 'secondary' | 'destructive' {
  if (status === 'success') return 'default'
  if (status === 'failed') return 'destructive'
  return 'secondary'
}

export function workItemLabel(kind: WorkItem['kind']): string {
  if (kind === 'pull_request') return 'PR'
  if (kind === 'merge_request') return 'MR'
  return 'Issue'
}
