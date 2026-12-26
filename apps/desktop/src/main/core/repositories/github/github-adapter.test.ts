import { describe, expect, it } from 'vitest'
import { createGithubAdapter } from './github-adapter'

const json = (data: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(data), { status: 200, headers })

describe('GitHub adapter', () => {
  it('authenticates and maps repositories across Link pagination', async () => {
    const calls: string[] = []
    const fetchFn = (async (input: string | URL | Request) => {
      const url = String(input)
      calls.push(url)
      if (url.endsWith('/user')) {
        return json({ login: 'delta', name: 'Delta', avatar_url: 'https://example.com/avatar' })
      }
      if (url.includes('page=2')) {
        return json([
          {
            id: 2,
            name: 'template',
            full_name: 'delta/template',
            owner: { login: 'delta' },
            html_url: 'https://github.com/delta/template',
            private: false,
            archived: false,
            updated_at: '2026-11-02T00:00:00Z'
          }
        ])
      }
      return json(
        [
          {
            id: 1,
            name: 'devhub',
            full_name: 'delta/devhub',
            owner: { login: 'delta' },
            html_url: 'https://github.com/delta/devhub',
            clone_url: 'https://github.com/delta/devhub.git',
            private: true,
            archived: false,
            language: 'TypeScript',
            updated_at: '2026-11-01T00:00:00Z'
          }
        ],
        { link: '<https://api.github.com/user/repos?page=2>; rel="next"' }
      )
    }) as typeof fetch

    const adapter = createGithubAdapter('https://api.github.com', fetchFn)
    await expect(adapter.authenticate('token')).resolves.toEqual({
      login: 'delta',
      name: 'Delta',
      avatarUrl: 'https://example.com/avatar'
    })
    const repositories = await adapter.listRepositories('token')
    expect(repositories.map((item) => item.remoteId)).toEqual(['1', '2'])
    expect(repositories[0]).toMatchObject({ fullName: 'delta/devhub', private: true })
    expect(calls.some((url) => url.includes('page=2'))).toBe(true)
  })

  it('maps assigned issues, authored PRs and review requests', async () => {
    const fetchFn = (async (input: string | URL | Request) => {
      const url = String(input)
      if (url.includes('assignee')) return json({ items: [issue()] })
      if (url.includes('author')) return json({ items: [pull()] })
      return json({ items: [] })
    }) as typeof fetch
    const adapter = createGithubAdapter('https://api.github.com', fetchFn)
    const items = await adapter.listWorkItems('token')
    expect(items).toEqual([
      expect.objectContaining({ kind: 'issue', reason: 'assigned', number: 4 }),
      expect.objectContaining({ kind: 'pull_request', reason: 'authored', number: 5 })
    ])
  })
})

function issue() {
  return {
    id: 10,
    number: 4,
    title: 'Bug',
    html_url: 'https://github.com/delta/devhub/issues/4',
    state: 'open',
    user: { login: 'delta' },
    created_at: '2026-11-01T00:00:00Z',
    updated_at: '2026-11-02T00:00:00Z',
    repository_url: 'https://api.github.com/repos/delta/devhub'
  }
}

function pull() {
  return {
    ...issue(),
    id: 11,
    number: 5,
    title: 'Feature',
    html_url: 'https://github.com/delta/devhub/pull/5',
    pull_request: { url: 'https://api.github.com/repos/delta/devhub/pulls/5' }
  }
}
