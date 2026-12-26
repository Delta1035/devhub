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

export type CollectionViewState = 'loading' | 'error' | 'empty' | 'ready'

export type RepositoryListViewState =
  'loading' | 'error' | 'empty-connections' | 'empty-repositories' | 'empty-filter' | 'ready'

export type RepositoryDetailViewState = 'loading' | 'error' | 'empty' | 'ready'

export const emptyRepositoryQuery: RepositoryQuery = {
  search: '',
  filter: 'all',
  sort: 'updated'
}

export function collectionViewState(
  itemCount: number,
  pending: boolean,
  error: boolean
): CollectionViewState {
  if (itemCount > 0) return 'ready'
  if (error) return 'error'
  if (pending) return 'loading'
  return 'empty'
}

export function repositoryListViewState(input: {
  visibleRepositoryCount: number
  totalRepositoryCount: number
  connectionCount: number
  pending: boolean
  error: boolean
}): RepositoryListViewState {
  if (input.visibleRepositoryCount > 0) return 'ready'
  if (input.error) return 'error'
  if (input.pending) return 'loading'
  if (input.connectionCount === 0) return 'empty-connections'
  if (input.totalRepositoryCount > 0) return 'empty-filter'
  return 'empty-repositories'
}

export function repositoryDetailViewState(input: {
  repositorySelected: boolean
  repositoriesPending: boolean
  detailAvailable: boolean
  detailError: boolean
}): RepositoryDetailViewState {
  if (input.repositoriesPending) return 'loading'
  // A disabled TanStack Query is pending in v5, so selection must gate detail loading.
  if (!input.repositorySelected) return 'empty'
  if (input.detailAvailable) return 'ready'
  if (input.detailError) return 'error'
  return 'loading'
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

export const repositoryGuideUrl = 'https://delta1035.github.io/devhub/guide/repositories'

export interface RepositoryConnectionHint {
  scopes: string
  tokenUrl: string
  tokenUrlLabel: string
  instanceRule: string
  steps: string[]
  guideUrl: string
}

const providerTokenUrls: Record<RepositoryProvider, string> = {
  github: 'https://github.com/settings/personal-access-tokens/new',
  gogs: '',
  gitee: 'https://gitee.com/profile/personal_access_tokens',
  gitea: '',
  gitlab: 'https://gitlab.com/-/user_settings/personal_access_tokens'
}

const selfHostedTokenPaths: Record<RepositoryProvider, string> = {
  github: '/settings/personal-access-tokens/new',
  gogs: '/user/settings/applications',
  gitee: '/_/settings/private_token/new',
  gitea: '/user/settings/applications',
  gitlab: '/-/user_settings/personal_access_tokens'
}

const providerScopes: Record<RepositoryProvider, string> = {
  github:
    '细粒度 PAT：Contents / Issues / Pull requests 选 Read（Metadata 自动附带）；私有仓库还要在 Only select repositories 中勾选。',
  gogs: '标版 Gogs 没有 scope，令牌等同账号全部权限；建议单独建一个只读用途的账号，并定期轮换。',
  gitee: '勾选 projects、issues、pull_requests；若界面提供只读子选项，优先选 Read。',
  gitea:
    '勾选 read:repository、read:issue、read:user；老版本没有 scope 时按 Gogs 的专用只读账号方式处理。',
  gitlab:
    '勾选 read_api 与 read_repository；不要勾 api。read_api 覆盖 Issue / MR，但不能按仓库收窄。'
}

const providerInstanceRules: Record<RepositoryProvider, string> = {
  github: '默认 https://github.com；GitHub Enterprise 填实例根地址，DevHub 自动追加 /api/v3。',
  gogs: 'Gogs 没有默认地址，必须填完整实例根地址（如 https://git.example.com）；非本机地址必须使用 HTTPS。',
  gitee: '默认 https://gitee.com；企业版填实例根地址，并保留 HTTPS。',
  gitea: 'Gitea 没有默认地址，必须填完整实例根地址；非本机地址必须使用 HTTPS。',
  gitlab: '默认 https://gitlab.com；自建实例填实例根地址，DevHub 自动追加 /api/v4。'
}

const hintSteps = [
  '在平台网页创建令牌并复制（通常只显示一次）',
  '选择服务商、填入实例地址并粘贴令牌，然后点「连接」',
  '连接成功后在账号卡片点「同步」拉取仓库与待办'
]

/** Derives the token-creation page, falling back to the provider's public page. */
function repositoryTokenUrl(provider: RepositoryProvider, baseUrl: string): string {
  const fallback = providerTokenUrls[provider]
  const trimmed = baseUrl.trim().replace(/\/+$/, '')
  if (!trimmed) return fallback
  try {
    const url = new URL(trimmed)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return fallback
    const defaultUrl = repositoryDefaultBaseUrls[provider]
    if (!defaultUrl || url.origin !== new URL(defaultUrl).origin) {
      return `${url.origin}${selfHostedTokenPaths[provider]}`
    }
  } catch {
    return fallback
  }
  return fallback
}

/** Platform-neutral connection guidance; no Electron, no side effects. */
export function repositoryConnectionHint(
  provider: RepositoryProvider,
  baseUrl = repositoryDefaultBaseUrls[provider]
): RepositoryConnectionHint {
  return {
    scopes: providerScopes[provider],
    tokenUrl: repositoryTokenUrl(provider, baseUrl),
    tokenUrlLabel: '创建令牌',
    instanceRule: providerInstanceRules[provider],
    steps: hintSteps,
    guideUrl: `${repositoryGuideUrl}#${provider}`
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
