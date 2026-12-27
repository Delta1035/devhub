import { describe, expect, it, vi } from 'vitest'
import type { PromptDocument, RepositoryView } from '@devhub/shared'
import { createPromptService } from './prompt-service'

const prompt: PromptDocument = {
  schemaVersion: 1,
  id: '018f4f31-0cb2-7e8d-a2bb-5fc441834f71',
  title: 'Review React',
  description: 'Components',
  type: 'review',
  tags: ['frontend'],
  scope: { kind: 'repository', repositoryKey: 'github.com/team/repo' },
  variables: [],
  favorite: true,
  createdAt: '2026-12-26T10:00:00.000Z',
  updatedAt: '2026-12-26T10:00:00.000Z',
  body: 'Find problems'
}

function fixture(beforeWrite?: () => Promise<void>) {
  let documents = [prompt]
  let local: Record<string, string> = {}
  const emit = vi.fn()
  const repository = (id: string): RepositoryView => ({
    id,
    connectionId: id,
    provider: 'github',
    remoteId: id,
    namespace: 'team',
    name: 'repo',
    fullName: 'team/repo',
    url: 'https://github.com/Team/Repo',
    private: true,
    archived: false,
    stars: 0,
    forks: 0,
    updatedAt: prompt.updatedAt,
    binding: { id, repositoryId: id, projectId: id, localPath: id, createdAt: prompt.createdAt },
    project: { id, name: id, path: id }
  })
  const service = createPromptService({
    store: {
      list: async () => documents,
      save: async (item) => {
        documents = [item]
      },
      delete: async () => {
        documents = []
      }
    },
    local: {
      read: async () => local,
      write: async (value) => {
        local = value
      }
    },
    repositories: async () => [repository('one'), repository('two')],
    beforeWrite,
    emit,
    now: () => new Date('2026-12-27T00:00:00Z')
  })
  return { service, emit, local: () => local }
}

describe('prompt service', () => {
  it('searches document contents and reports all local project matches', async () => {
    const { service } = fixture()
    const results = await service.list({ search: 'PROBLEMS', tag: 'FRONTEND', favorite: true })
    expect(results).toHaveLength(1)
    expect(results[0]?.projects.map((project) => project.id)).toEqual(['one', 'two'])
    expect(await service.list({ type: 'debug' })).toEqual([])
  })

  it('stores usage only in local state and emits after writes', async () => {
    const { service, emit, local } = fixture()
    await service.recordUse(prompt.id)
    expect(local()[prompt.id]).toBe('2026-12-27T00:00:00.000Z')
    expect((await service.list())[0]?.lastUsedAt).toBe(local()[prompt.id])
    await service.save({ ...prompt, title: 'New title' })
    expect(emit).toHaveBeenCalledTimes(2)
    await service.delete(prompt.id)
    expect(local()).toEqual({})
  })

  it('validates input and rejects usage of a missing prompt', async () => {
    const { service } = fixture()
    await expect(service.list({ favorite: 'yes' } as never)).rejects.toThrow()
    await expect(service.recordUse('not-a-uuid')).rejects.toThrow()
    await expect(service.recordUse('018f4f31-0cb2-7e8d-a2bb-5fc441834f72')).rejects.toThrow()
  })

  it('blocks changes while a retained sync conflict is pending', async () => {
    const { service } = fixture(async () => {
      throw new Error('Conflict is pending')
    })
    await expect(service.save({ ...prompt, title: 'changed' })).rejects.toThrow(/conflict/i)
    await expect(service.delete(prompt.id)).rejects.toThrow(/conflict/i)
    expect((await service.list())[0]?.document.title).toBe('Review React')
  })

  it('rejects stale edits instead of overwriting a newer prompt', async () => {
    const { service } = fixture()
    await service.save({ ...prompt, title: 'Remote change' })
    await expect(service.save({ ...prompt, title: 'Old draft' }, prompt)).rejects.toThrow(
      /changed/i
    )
    await expect(service.delete(prompt.id, prompt)).rejects.toThrow(/changed/i)
    expect((await service.list())[0]?.document.title).toBe('Remote change')
  })
})
