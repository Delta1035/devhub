import { describe, expect, it } from 'vitest'
import { createForgeAdapter } from './forge-adapter'

const json = (data: unknown): Response => new Response(JSON.stringify(data), { status: 200 })

describe('Gogs/Gitea family adapter', () => {
  it('maps repositories and per-repository assigned work items', async () => {
    const fetchFn = (async (input: string | URL | Request) => {
      const url = String(input)
      if (url.endsWith('/user')) return json({ login: 'delta', name: 'Delta' })
      if (url.includes('/user/repos')) {
        return json([
          {
            id: 1,
            name: 'devhub',
            full_name: 'delta/devhub',
            owner: { login: 'delta' },
            html_url: 'https://gogs.example.com/delta/devhub',
            clone_url: 'https://gogs.example.com/delta/devhub.git',
            private: false,
            archived: false,
            updated_at: '2026-11-01T00:00:00Z'
          }
        ])
      }
      if (url.includes('/issues')) {
        return json([
          {
            number: 7,
            title: 'Assigned issue',
            html_url: 'https://gogs.example.com/delta/devhub/issues/7',
            state: 'open',
            user: { login: 'other' },
            assignee: { login: 'delta' },
            created_at: '2026-11-01T00:00:00Z',
            updated_at: '2026-11-02T00:00:00Z',
            repository: { full_name: 'delta/devhub' }
          }
        ])
      }
      if (url.includes('/pulls')) return json([])
      throw new Error(`Unexpected URL: ${url}`)
    }) as typeof fetch

    const adapter = createForgeAdapter({
      provider: 'gogs',
      apiUrl: 'https://gogs.example.com/api/v1',
      pageSizeParameter: 'limit',
      fetchFn
    })
    await expect(adapter.authenticate('token')).resolves.toMatchObject({ login: 'delta' })
    await expect(adapter.listRepositories('token')).resolves.toEqual([
      expect.objectContaining({ remoteId: '1', fullName: 'delta/devhub' })
    ])
    await expect(adapter.listWorkItems('token')).resolves.toEqual([
      expect.objectContaining({ kind: 'issue', reason: 'assigned', number: 7 })
    ])
  })

  it('follows page-number pagination for forge repositories', async () => {
    const calls: string[] = []
    const fetchFn = (async (input: string | URL | Request) => {
      const url = String(input)
      calls.push(url)
      if (url.includes('page=2')) {
        return json([
          {
            id: 51,
            name: 'last',
            full_name: 'delta/last',
            owner: { login: 'delta' },
            html_url: 'https://gogs.example.com/delta/last',
            private: false,
            archived: false,
            updated_at: '2026-11-01T00:00:00Z'
          }
        ])
      }
      return json(
        Array.from({ length: 50 }, (_, index) => ({
          id: index + 1,
          name: `repo-${index + 1}`,
          full_name: `delta/repo-${index + 1}`,
          owner: { login: 'delta' },
          html_url: `https://gogs.example.com/delta/repo-${index + 1}`,
          private: false,
          archived: false,
          updated_at: '2026-11-01T00:00:00Z'
        }))
      )
    }) as typeof fetch

    const adapter = createForgeAdapter({
      provider: 'gogs',
      apiUrl: 'https://gogs.example.com/api/v1',
      pageSizeParameter: 'limit',
      fetchFn
    })
    const repositories = await adapter.listRepositories('token')
    expect(repositories).toHaveLength(51)
    expect(calls.some((url) => url.includes('page=2'))).toBe(true)
  })
})
