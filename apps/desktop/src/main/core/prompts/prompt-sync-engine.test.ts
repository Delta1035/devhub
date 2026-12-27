import { describe, expect, it, vi } from 'vitest'
import { createPromptSyncEngine, type PromptSyncOperations } from './prompt-sync-engine'

function fixture(merge: 'clean' | 'conflict' = 'clean') {
  const calls: string[] = []
  const step =
    (name: string): (() => Promise<void>) =>
    async () => {
      calls.push(name)
    }
  const operations: PromptSyncOperations = {
    recover: step('recover'),
    commitLocal: step('commit'),
    stage: step('stage'),
    fetch: step('fetch'),
    merge: async () => {
      calls.push('merge')
      return merge
    },
    validate: step('validate'),
    publish: step('publish'),
    push: step('push')
  }
  return { calls, operations, engine: createPromptSyncEngine(operations) }
}

describe('prompt sync engine', () => {
  it('commits locally before fetching and publishes validated content before push', async () => {
    const { calls, engine } = fixture()
    expect(await engine.sync()).toEqual({ status: 'synced' })
    expect(calls).toEqual([
      'recover',
      'commit',
      'stage',
      'fetch',
      'merge',
      'validate',
      'publish',
      'push'
    ])
  })

  it('stops before validation, publish and push on a conflict', async () => {
    const { calls, engine } = fixture('conflict')
    expect(await engine.sync()).toEqual({ status: 'conflict' })
    expect(calls).toEqual(['recover', 'commit', 'stage', 'fetch', 'merge'])
  })

  it('does not expose errors and reports push failures after publishing', async () => {
    const { calls, operations } = fixture()
    operations.push = vi.fn(async () => {
      calls.push('push')
      throw new Error('secret-token')
    })
    const engine = createPromptSyncEngine(operations)
    expect(await engine.sync()).toEqual({ status: 'error', phase: 'push' })
    expect(calls).toContain('publish')
  })

  it('does not run a second sync concurrently', async () => {
    const { operations } = fixture()
    let finish: (() => void) | undefined
    operations.recover = () =>
      new Promise<void>((resolve) => {
        finish = resolve
      })
    const engine = createPromptSyncEngine(operations)
    const first = engine.sync()
    await expect(engine.sync()).rejects.toThrow(/already/i)
    finish?.()
    await first
  })
})
