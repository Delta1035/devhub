import { describe, expect, it } from 'vitest'
import type { Project, RepositoryConnection, RepositoryView, WorkItem } from '@devhub/shared'
import {
  bindableProjects,
  cloneDraft,
  collectionViewState,
  repositoryConnectionDraft,
  repositoryConnectionHint,
  repositoryDetailViewState,
  repositoryListViewState,
  repositoryOverview,
  repositoryQuery,
  selectRepositories
} from './repository-view-model'

const repository: RepositoryView = {
  id: 'repo-1',
  connectionId: 'connection-1',
  provider: 'github',
  remoteId: '1',
  namespace: 'Delta',
  name: 'devhub',
  fullName: 'Delta/devhub',
  description: 'Desktop project manager',
  language: 'TypeScript',
  url: 'https://github.com/Delta/devhub',
  httpsCloneUrl: 'https://github.com/Delta/devhub.git',
  sshCloneUrl: 'git@github.com:Delta/devhub.git',
  private: false,
  archived: false,
  updatedAt: '2026-11-20T00:00:00.000Z',
  binding: null,
  project: null
}

const archived: RepositoryView = {
  ...repository,
  id: 'repo-2',
  name: 'old',
  fullName: 'Delta/old',
  archived: true,
  updatedAt: '2026-11-01T00:00:00.000Z',
  binding: {
    id: 'binding-1',
    repositoryId: 'repo-2',
    projectId: 'project-2',
    localPath: '/old',
    createdAt: '2026-11-01T00:00:00.000Z'
  }
}

const project = (id: string): Project => ({ id, name: id, path: `/${id}`, addedAt: '' })

describe('repository view model', () => {
  it('derives collection states without showing empty content while loading or failed', () => {
    expect(collectionViewState(0, true, false)).toBe('loading')
    expect(collectionViewState(0, false, true)).toBe('error')
    expect(collectionViewState(0, false, false)).toBe('empty')
    expect(collectionViewState(1, true, true)).toBe('ready')
  })

  it('distinguishes repository empty states from loading and errors', () => {
    const state = (patch: Partial<Parameters<typeof repositoryListViewState>[0]> = {}) =>
      repositoryListViewState({
        visibleRepositoryCount: 0,
        totalRepositoryCount: 0,
        connectionCount: 0,
        pending: false,
        error: false,
        ...patch
      })

    expect(state({ pending: true })).toBe('loading')
    expect(state({ error: true })).toBe('error')
    expect(state()).toBe('empty-connections')
    expect(state({ connectionCount: 1 })).toBe('empty-repositories')
    expect(state({ connectionCount: 1, totalRepositoryCount: 2 })).toBe('empty-filter')
    expect(state({ visibleRepositoryCount: 1 })).toBe('ready')
  })

  it('does not treat a disabled detail query as loading when no repository is selected', () => {
    expect(
      repositoryDetailViewState({
        repositorySelected: false,
        repositoriesPending: false,
        detailAvailable: false,
        detailError: false
      })
    ).toBe('empty')
    expect(
      repositoryDetailViewState({
        repositorySelected: false,
        repositoriesPending: true,
        detailAvailable: false,
        detailError: false
      })
    ).toBe('loading')
    expect(
      repositoryDetailViewState({
        repositorySelected: true,
        repositoriesPending: false,
        detailAvailable: false,
        detailError: false
      })
    ).toBe('loading')
    expect(
      repositoryDetailViewState({
        repositorySelected: true,
        repositoriesPending: false,
        detailAvailable: false,
        detailError: true
      })
    ).toBe('error')
    expect(
      repositoryDetailViewState({
        repositorySelected: true,
        repositoriesPending: false,
        detailAvailable: true,
        detailError: true
      })
    ).toBe('ready')
  })

  it('builds normalized queries and filters, searches and sorts without mutating input', () => {
    const source = [repository, archived]
    expect(repositoryQuery('  TS  ', 'connection-1', 'bound', 'name')).toEqual({
      search: 'TS',
      connectionId: 'connection-1',
      filter: 'bound',
      sort: 'name'
    })
    expect(selectRepositories(source, repositoryQuery('old', '', 'archived', 'updated'))).toEqual([
      archived
    ])
    expect(selectRepositories(source, repositoryQuery('', '', 'bound', 'name'))).toEqual([archived])
    expect(selectRepositories(source, repositoryQuery('', '', 'unbound', 'updated'))).toEqual([
      repository
    ])
    expect(source).toEqual([repository, archived])
  })

  it('summarizes only open work items as pending', () => {
    const item: WorkItem = {
      id: 'work-1',
      connectionId: 'connection-1',
      repositoryId: repository.id,
      repositoryFullName: repository.fullName,
      remoteId: '1',
      number: 1,
      kind: 'issue',
      reason: 'assigned',
      state: 'open',
      title: 'Fix',
      url: 'https://example.com/1',
      author: 'delta',
      createdAt: '',
      updatedAt: ''
    }
    expect(
      repositoryOverview(
        [{} as RepositoryConnection],
        [repository, archived],
        [item, { ...item, state: 'closed' }]
      )
    ).toEqual({ connectionCount: 1, repositoryCount: 2, pendingCount: 1 })
  })

  it('excludes projects already bound to another repository', () => {
    expect(
      bindableProjects(
        [project('project-1'), project('project-2')],
        [repository, archived],
        repository.id
      )
    ).toEqual([project('project-1')])
  })

  it('validates connection and clone drafts', () => {
    expect(repositoryConnectionDraft('gitea', 'https://git.example.com/', ' secret ')).toEqual({
      input: { provider: 'gitea', baseUrl: 'https://git.example.com', token: 'secret' }
    })
    expect(repositoryConnectionDraft('gogs', '', 'secret')).toEqual({ error: '请输入自建实例地址' })
    expect(repositoryConnectionDraft('github', 'file:///tmp', 'secret')).toEqual({
      error: '实例地址必须是有效的 HTTP(S) 地址'
    })
    expect(cloneDraft(repository, '', 'https')).toEqual({ error: '请选择克隆目录' })
    expect(cloneDraft({ ...repository, sshCloneUrl: undefined }, '/tmp', 'ssh')).toEqual({
      error: '该仓库未提供 SSH 克隆地址'
    })
    expect(cloneDraft(repository, '/tmp', 'https')).toEqual({
      parentDirectory: '/tmp',
      protocol: 'https'
    })
  })

  it('gives every provider actionable connection guidance', () => {
    const providers = ['github', 'gogs', 'gitee', 'gitea', 'gitlab'] as const
    for (const provider of providers) {
      const hint = repositoryConnectionHint(provider)
      expect(hint.guideUrl).toBe(
        `https://delta1035.github.io/devhub/guide/repositories#${provider}`
      )
      expect(hint.scopes.length).toBeGreaterThan(0)
      expect(hint.instanceRule.length).toBeGreaterThan(0)
      expect(hint.steps.length).toBeGreaterThan(0)
    }
    expect(repositoryConnectionHint('gogs').tokenUrl).toBe('')
    expect(repositoryConnectionHint('gitea').tokenUrl).toBe('')
    expect(repositoryConnectionHint('github').tokenUrl).toBe(
      'https://github.com/settings/personal-access-tokens/new'
    )
  })

  it('derives token pages from self-hosted instance URLs', () => {
    expect(repositoryConnectionHint('gitea', 'https://git.example.com/').tokenUrl).toBe(
      'https://git.example.com/user/settings/applications'
    )
    expect(repositoryConnectionHint('gogs', 'https://gogs.example.com').tokenUrl).toBe(
      'https://gogs.example.com/user/settings/applications'
    )
    expect(repositoryConnectionHint('gitlab', 'https://gitlab.example.com/').tokenUrl).toBe(
      'https://gitlab.example.com/-/user_settings/personal_access_tokens'
    )
    expect(repositoryConnectionHint('gitea', 'file:///tmp').tokenUrl).toBe('')
    expect(repositoryConnectionHint('gitea', 'not a url').tokenUrl).toBe('')
  })
})
