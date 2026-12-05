import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RepositoryProvider } from '@devhub/shared'
import { createRepositoryAdapter } from './adapters'

const json = (data: unknown): Response => new Response(JSON.stringify(data), { status: 200 })

afterEach(() => vi.unstubAllGlobals())

const repositoryPayload = (id: number, fullName: string) => ({
  id,
  name: fullName.split('/')[1],
  full_name: fullName,
  owner: { login: fullName.split('/')[0] },
  html_url: `https://example.com/${fullName}`,
  clone_url: `https://example.com/${fullName}.git`,
  private: false,
  archived: false,
  updated_at: '2026-11-01T00:00:00Z'
})

describe('repository adapter registry', () => {
  const cases: {
    provider: RepositoryProvider
    baseUrl: string
    apiPath: string
    pageParameter: string
  }[] = [
    {
      provider: 'github',
      baseUrl: 'https://github.com',
      apiPath: 'https://api.github.com/',
      pageParameter: 'per_page'
    },
    {
      provider: 'gogs',
      baseUrl: 'https://gogs.example.com',
      apiPath: 'https://gogs.example.com/api/v1/',
      pageParameter: 'limit'
    },
    {
      provider: 'gitee',
      baseUrl: 'https://gitee.com',
      apiPath: 'https://gitee.com/api/v5/',
      pageParameter: 'per_page'
    },
    {
      provider: 'gitea',
      baseUrl: 'https://gitea.example.com',
      apiPath: 'https://gitea.example.com/api/v1/',
      pageParameter: 'limit'
    },
    {
      provider: 'gitlab',
      baseUrl: 'https://gitlab.example.com',
      apiPath: 'https://gitlab.example.com/api/v4/',
      pageParameter: 'per_page'
    }
  ]

  it.each(cases)('routes $provider to its API and pagination convention', async (testCase) => {
    const requests: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input)
        requests.push(url)
        if (url.endsWith('/user')) {
          return json(
            testCase.provider === 'gitlab'
              ? { username: 'delta', name: 'Delta' }
              : { login: 'delta', name: 'Delta' }
          )
        }
        if (url.includes('/user/repos')) return json([repositoryPayload(1, 'delta/devhub')])
        if (url.includes('/projects')) {
          return json([
            {
              id: 1,
              name: 'devhub',
              path_with_namespace: 'delta/devhub',
              namespace: { full_path: 'delta' },
              web_url: 'https://gitlab.example.com/delta/devhub',
              visibility: 'public',
              archived: false,
              star_count: 0,
              forks_count: 0,
              created_at: '2026-11-01T00:00:00Z',
              last_activity_at: '2026-11-01T00:00:00Z'
            }
          ])
        }
        throw new Error(`Unexpected URL: ${url}`)
      })
    )

    const adapter = createRepositoryAdapter(testCase.provider, testCase.baseUrl)
    await expect(adapter.authenticate('token')).resolves.toMatchObject({ login: 'delta' })
    await expect(adapter.listRepositories('token')).resolves.toEqual([
      expect.objectContaining({ fullName: 'delta/devhub' })
    ])
    expect(requests[0]).toBe(`${testCase.apiPath}user`)
    expect(requests[1]).toContain(testCase.apiPath)
    expect(requests[1]).toContain(`${testCase.pageParameter}=`)
  })
})
