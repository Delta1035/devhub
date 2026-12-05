import { describe, expect, it } from 'vitest'
import {
  filterAndSortRepositories,
  repositoryCloneInputSchema,
  repositoryConnectionInputSchema,
  repositoryIdentity,
  type RepositoryView
} from './repositories'

const repository = (
  id: string,
  fullName: string,
  overrides: Partial<RepositoryView> = {}
): RepositoryView => ({
  id,
  connectionId: 'connection-1',
  provider: 'github',
  remoteId: id,
  namespace: 'delta',
  name: fullName.split('/')[1] ?? id,
  fullName,
  url: `https://github.com/${fullName}`,
  private: false,
  archived: false,
  updatedAt: '2026-11-01T00:00:00.000Z',
  binding: null,
  project: null,
  ...overrides
})

describe('repository schemas', () => {
  it('accepts a token as input without exposing it in connection data', () => {
    const input = repositoryConnectionInputSchema.parse({
      provider: 'github',
      token: 'ghp_example'
    })
    expect(input).toEqual({ provider: 'github', token: 'ghp_example' })
    expect(JSON.stringify(input)).not.toContain('credentialConfigured')
  })

  it('defaults clone protocol to https', () => {
    expect(
      repositoryCloneInputSchema.parse({ repositoryId: 'repo-1', parentDirectory: '/tmp/repos' })
    ).toEqual({ repositoryId: 'repo-1', parentDirectory: '/tmp/repos', protocol: 'https' })
  })

  it('builds provider-scoped identities', () => {
    expect(repositoryIdentity('github', '1001')).toBe('github:1001')
    expect(repositoryIdentity('gogs', '1001')).toBe('gogs:1001')
  })
})

describe('filterAndSortRepositories', () => {
  const bound = repository('1', 'delta/alpha', {
    binding: {
      id: 'binding-1',
      repositoryId: '1',
      projectId: 'project-1',
      localPath: '/repos/alpha',
      createdAt: '2026-11-01T00:00:00.000Z'
    },
    project: { id: 'project-1', name: 'alpha', path: '/repos/alpha' }
  })
  const archived = repository('2', 'delta/old', {
    archived: true,
    updatedAt: '2026-11-20T00:00:00.000Z'
  })
  const recent = repository('3', 'delta/recent', {
    description: 'React dashboard',
    updatedAt: '2026-11-27T00:00:00.000Z'
  })

  it('filters by binding and archived state', () => {
    expect(
      filterAndSortRepositories([bound, archived, recent], { filter: 'bound', sort: 'updated' })
    ).toEqual([bound])
    expect(
      filterAndSortRepositories([bound, archived, recent], { filter: 'archived', sort: 'updated' })
    ).toEqual([archived])
  })

  it('searches name, description and language case-insensitively', () => {
    expect(
      filterAndSortRepositories([bound, archived, recent], {
        search: 'DASHBOARD',
        filter: 'all',
        sort: 'updated'
      })
    ).toEqual([recent])
  })

  it('sorts by most recently updated without mutating the input', () => {
    const input = [bound, archived, recent]
    const sorted = filterAndSortRepositories(input, { filter: 'all', sort: 'updated' })
    expect(sorted.map((item) => item.id)).toEqual(['3', '2', '1'])
    expect(input.map((item) => item.id)).toEqual(['1', '2', '3'])
  })
})
