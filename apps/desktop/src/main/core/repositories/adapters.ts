import type { RepositoryProvider } from '@devhub/shared'
import { createForgeAdapter } from './forge-adapter'
import { createGithubAdapter, githubApiUrl } from './github/github-adapter'
import { createGitlabAdapter, gitlabApiUrl } from './gitlab/gitlab-adapter'
import type { RepositoryAdapter } from './types'

export const repositoryAdapterFactories: Record<
  RepositoryProvider,
  (baseUrl: string) => RepositoryAdapter
> = {
  github: (baseUrl) => createGithubAdapter(githubApiUrl(baseUrl)),
  gogs: (baseUrl) =>
    createForgeAdapter({
      provider: 'gogs',
      apiUrl: `${baseUrl}/api/v1`,
      pageSizeParameter: 'limit'
    }),
  gitee: (baseUrl) =>
    createForgeAdapter({
      provider: 'gitee',
      apiUrl: `${baseUrl}/api/v5`,
      pageSizeParameter: 'per_page'
    }),
  gitea: (baseUrl) =>
    createForgeAdapter({
      provider: 'gitea',
      apiUrl: `${baseUrl}/api/v1`,
      pageSizeParameter: 'limit'
    }),
  gitlab: (baseUrl) => createGitlabAdapter(gitlabApiUrl(baseUrl))
}

export function createRepositoryAdapter(
  provider: RepositoryProvider,
  baseUrl: string
): RepositoryAdapter {
  return repositoryAdapterFactories[provider](baseUrl)
}
