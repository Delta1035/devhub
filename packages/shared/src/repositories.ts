import { z } from 'zod'

export const repositoryProviderSchema = z.enum(['github', 'gogs', 'gitee', 'gitea', 'gitlab'])
export type RepositoryProvider = z.infer<typeof repositoryProviderSchema>

export const repositoryCapabilitiesSchema = z.object({
  repositories: z.literal(true),
  issues: z.boolean(),
  pullRequests: z.boolean(),
  mergeRequests: z.boolean(),
  pipelines: z.boolean(),
  clone: z.boolean()
})
export type RepositoryCapabilities = z.infer<typeof repositoryCapabilitiesSchema>

export const repositoryConnectionSchema = z.object({
  id: z.string().min(1),
  provider: repositoryProviderSchema,
  baseUrl: z.string().min(1),
  accountLogin: z.string().min(1),
  accountName: z.string().optional(),
  avatarUrl: z.string().optional(),
  capabilities: repositoryCapabilitiesSchema,
  createdAt: z.iso.datetime(),
  lastSyncedAt: z.iso.datetime().optional(),
  lastError: z.string().optional()
})
export type RepositoryConnection = z.infer<typeof repositoryConnectionSchema>

export const repositorySchema = z.object({
  id: z.string().min(1),
  connectionId: z.string().min(1),
  provider: repositoryProviderSchema,
  remoteId: z.string().min(1),
  namespace: z.string(),
  name: z.string().min(1),
  fullName: z.string().min(1),
  description: z.string().optional(),
  url: z.string().min(1),
  httpsCloneUrl: z.string().min(1).optional(),
  sshCloneUrl: z.string().min(1).optional(),
  defaultBranch: z.string().optional(),
  private: z.boolean(),
  archived: z.boolean(),
  language: z.string().optional(),
  stars: z.number().int().nonnegative().optional(),
  forks: z.number().int().nonnegative().optional(),
  createdAt: z.iso.datetime().optional(),
  updatedAt: z.iso.datetime(),
  pushedAt: z.iso.datetime().optional()
})
export type Repository = z.infer<typeof repositorySchema>

export const repositoryBindingSchema = z.object({
  id: z.string().min(1),
  repositoryId: z.string().min(1),
  projectId: z.string().min(1),
  localPath: z.string().min(1),
  createdAt: z.iso.datetime()
})
export type RepositoryBinding = z.infer<typeof repositoryBindingSchema>

export type RepositoryView = Repository & {
  binding: RepositoryBinding | null
  project: { id: string; name: string; path: string } | null
}

export const workItemKindSchema = z.enum(['issue', 'pull_request', 'merge_request'])
export type WorkItemKind = z.infer<typeof workItemKindSchema>

export const workItemReasonSchema = z.enum(['assigned', 'authored', 'review_requested'])
export type WorkItemReason = z.infer<typeof workItemReasonSchema>

export const workItemStateSchema = z.enum(['open', 'closed', 'merged'])
export type WorkItemState = z.infer<typeof workItemStateSchema>

export const workItemSchema = z.object({
  id: z.string().min(1),
  connectionId: z.string().min(1),
  repositoryId: z.string().min(1).nullable(),
  repositoryFullName: z.string().min(1),
  remoteId: z.string().min(1),
  number: z.number().int().positive(),
  kind: workItemKindSchema,
  reason: workItemReasonSchema,
  state: workItemStateSchema,
  title: z.string().min(1),
  url: z.string().min(1),
  author: z.string().min(1),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
})
export type WorkItem = z.infer<typeof workItemSchema>

export const pipelineStatusSchema = z.enum([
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
export type PipelineStatus = z.infer<typeof pipelineStatusSchema>

export const pipelineSchema = z.object({
  id: z.string().min(1),
  connectionId: z.string().min(1),
  repositoryId: z.string().min(1).nullable(),
  repositoryFullName: z.string().min(1),
  remoteId: z.string().min(1),
  status: pipelineStatusSchema,
  ref: z.string().min(1),
  url: z.string().min(1),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
})
export type Pipeline = z.infer<typeof pipelineSchema>

export const repositoryDetailSchema = z.object({
  repository: repositorySchema,
  binding: repositoryBindingSchema.nullable(),
  project: z.object({ id: z.string(), name: z.string(), path: z.string() }).nullable(),
  workItems: z.array(workItemSchema),
  pipelines: z.array(pipelineSchema)
})
export type RepositoryDetail = z.infer<typeof repositoryDetailSchema>

export const repositoryConnectionInputSchema = z
  .object({
    provider: repositoryProviderSchema,
    baseUrl: z.string().trim().optional(),
    token: z.string().trim().min(1).max(8192)
  })
  .strict()
export type RepositoryConnectionInput = z.infer<typeof repositoryConnectionInputSchema>

export const repositoryCloneInputSchema = z
  .object({
    repositoryId: z.string().min(1),
    parentDirectory: z.string().trim().min(1),
    protocol: z.enum(['https', 'ssh']).default('https')
  })
  .strict()
export type RepositoryCloneInput = z.infer<typeof repositoryCloneInputSchema>

export const repositoryBindInputSchema = z
  .object({
    repositoryId: z.string().min(1),
    projectId: z.string().min(1)
  })
  .strict()
export type RepositoryBindInput = z.infer<typeof repositoryBindInputSchema>

export const repositoryFilterSchema = z.enum(['all', 'bound', 'unbound', 'archived'])
export type RepositoryFilter = z.infer<typeof repositoryFilterSchema>

export const repositorySortSchema = z.enum(['updated', 'name', 'created'])
export type RepositorySort = z.infer<typeof repositorySortSchema>

export const repositoryQuerySchema = z
  .object({
    connectionId: z.string().min(1).optional(),
    search: z.string().trim().max(200).optional(),
    filter: repositoryFilterSchema.default('all'),
    sort: repositorySortSchema.default('updated')
  })
  .strict()
export type RepositoryQuery = z.infer<typeof repositoryQuerySchema>

export const repositoryProviderLabels: Record<RepositoryProvider, string> = {
  github: 'GitHub',
  gogs: 'Gogs',
  gitee: 'Gitee',
  gitea: 'Gitea',
  gitlab: 'GitLab'
}

export const repositoryDefaultBaseUrls: Record<RepositoryProvider, string> = {
  github: 'https://github.com',
  gogs: '',
  gitee: 'https://gitee.com',
  gitea: '',
  gitlab: 'https://gitlab.com'
}

export function repositoryIdentity(provider: RepositoryProvider, remoteId: string): string {
  return `${provider}:${remoteId}`
}

export function repositoryFullName(namespace: string, name: string): string {
  return namespace ? `${namespace}/${name}` : name
}

export function filterAndSortRepositories(
  repositories: RepositoryView[],
  query: RepositoryQuery
): RepositoryView[] {
  const search = query.search?.toLocaleLowerCase() ?? ''
  const filtered = repositories.filter((repository) => {
    if (query.connectionId && repository.connectionId !== query.connectionId) return false
    if (query.filter === 'bound' && !repository.binding) return false
    if (query.filter === 'unbound' && repository.binding) return false
    if (query.filter === 'archived' && !repository.archived) return false
    if (!search) return true
    return `${repository.fullName} ${repository.description ?? ''} ${repository.language ?? ''}`
      .toLocaleLowerCase()
      .includes(search)
  })
  return filtered.sort((left, right) => {
    if (query.sort === 'name') return left.fullName.localeCompare(right.fullName)
    if (query.sort === 'created') {
      return (right.createdAt ?? '').localeCompare(left.createdAt ?? '')
    }
    return right.updatedAt.localeCompare(left.updatedAt)
  })
}
