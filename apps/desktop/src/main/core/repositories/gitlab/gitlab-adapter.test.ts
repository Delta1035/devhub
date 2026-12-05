import { describe, expect, it } from 'vitest'
import { createGitlabAdapter } from './gitlab-adapter'

const json = (data: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(data), { status: 200, headers })

describe('GitLab adapter', () => {
  it('maps namespaced projects, merge requests and latest pipelines', async () => {
    const fetchFn = (async (input: string | URL | Request) => {
      const url = String(input)
      if (url.endsWith('/user')) return json({ username: 'delta', name: 'Delta' })
      if (url.includes('/projects?')) {
        return json([
          {
            id: 42,
            name: 'DevHub',
            path_with_namespace: 'team/tools/devhub',
            namespace: { full_path: 'team/tools' },
            web_url: 'https://gitlab.com/team/tools/devhub',
            http_url_to_repo: 'https://gitlab.com/team/tools/devhub.git',
            visibility: 'private',
            archived: false,
            star_count: 5,
            forks_count: 1,
            created_at: '2026-11-01T00:00:00Z',
            last_activity_at: '2026-11-02T00:00:00Z'
          }
        ])
      }
      if (url.includes('/merge_requests')) {
        return json([
          {
            id: 100,
            iid: 9,
            title: 'Improve pipeline',
            web_url: 'https://gitlab.com/team/tools/devhub/-/merge_requests/9',
            state: 'opened',
            author: { username: 'delta' },
            created_at: '2026-11-01T00:00:00Z',
            updated_at: '2026-11-02T00:00:00Z',
            references: { full: 'team/tools/devhub#9' }
          }
        ])
      }
      if (url.includes('/issues')) return json([])
      if (url.includes('/pipelines')) {
        return json([
          {
            id: 500,
            status: 'success',
            ref: 'main',
            web_url: 'https://gitlab.com/team/tools/devhub/-/pipelines/500',
            created_at: '2026-11-01T00:00:00Z',
            updated_at: '2026-11-02T00:00:00Z'
          }
        ])
      }
      throw new Error(`Unexpected URL: ${url}`)
    }) as typeof fetch

    const adapter = createGitlabAdapter('https://gitlab.com/api/v4', fetchFn)
    const repositories = await adapter.listRepositories('token')
    expect(repositories[0]).toMatchObject({ fullName: 'team/tools/devhub', private: true })
    await expect(adapter.listWorkItems('token')).resolves.toEqual([
      expect.objectContaining({ kind: 'merge_request', number: 9 })
    ])
    await expect(adapter.listPipelines?.('token', repositories)).resolves.toEqual([
      expect.objectContaining({ remoteId: '500', status: 'success' })
    ])
  })
})
