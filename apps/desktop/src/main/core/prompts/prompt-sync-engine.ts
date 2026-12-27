export type PromptSyncPhase =
  'recover' | 'commit' | 'stage' | 'fetch' | 'merge' | 'validate' | 'publish' | 'push'
export type PromptSyncResult =
  { status: 'synced' } | { status: 'conflict' } | { status: 'error'; phase: PromptSyncPhase }
export type PromptSyncEngineState =
  { status: 'idle' } | { status: 'syncing'; phase: PromptSyncPhase } | PromptSyncResult

export interface PromptSyncOperations {
  recover(): Promise<void | 'conflict'>
  commitLocal(): Promise<void>
  stage(): Promise<void>
  fetch(): Promise<void>
  merge(): Promise<'clean' | 'conflict'>
  validate(): Promise<void>
  publish(): Promise<void>
  push(): Promise<void>
}

export interface PromptSyncEngine {
  sync(): Promise<PromptSyncResult>
  state(): PromptSyncEngineState
  subscribe(listener: (state: PromptSyncEngineState) => void): () => void
}

export function createPromptSyncEngine(operations: PromptSyncOperations): PromptSyncEngine {
  let current: PromptSyncEngineState = { status: 'idle' }
  let running = false
  const listeners = new Set<(state: PromptSyncEngineState) => void>()
  const update = (state: PromptSyncEngineState): void => {
    current = state
    listeners.forEach((listener) => listener(state))
  }
  return {
    state: () => current,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async sync() {
      if (running) throw new Error('Prompt synchronization is already running')
      running = true
      let phase: PromptSyncPhase = 'recover'
      const step = async (next: PromptSyncPhase, action: () => Promise<void>): Promise<void> => {
        phase = next
        update({ status: 'syncing', phase })
        await action()
      }
      try {
        update({ status: 'syncing', phase })
        if ((await operations.recover()) === 'conflict') {
          const result: PromptSyncResult = { status: 'conflict' }
          update(result)
          return result
        }
        await step('commit', operations.commitLocal)
        await step('stage', operations.stage)
        await step('fetch', operations.fetch)
        phase = 'merge'
        update({ status: 'syncing', phase })
        if ((await operations.merge()) === 'conflict') {
          const result: PromptSyncResult = { status: 'conflict' }
          update(result)
          return result
        }
        await step('validate', operations.validate)
        await step('publish', operations.publish)
        await step('push', operations.push)
        const result: PromptSyncResult = { status: 'synced' }
        update(result)
        return result
      } catch {
        const result: PromptSyncResult = { status: 'error', phase }
        update(result)
        return result
      } finally {
        running = false
      }
    }
  }
}
