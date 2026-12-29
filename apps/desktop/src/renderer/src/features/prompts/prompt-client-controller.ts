import {
  renderPromptTemplate,
  type ClientPromptStatus,
  type DevhubApi,
  type PromptClient,
  type PromptDocument
} from '@devhub/shared'

type ClientApi = Pick<
  DevhubApi,
  | 'listPromptClients'
  | 'importClientPrompt'
  | 'activateClientPrompt'
  | 'deactivateClientPrompt'
  | 'releaseClientPrompt'
>
interface ClientState {
  clients: ClientPromptStatus[]
  busy: boolean
  error: string | null
  message: string | null
}

export function createPromptClientController(api: ClientApi): {
  subscribe(listener: () => void): () => void
  getSnapshot(): ClientState
  load(): Promise<void>
  import(client: PromptClient): Promise<void>
  activate(
    client: PromptClient,
    prompt: PromptDocument,
    values: Record<string, string>
  ): Promise<void>
  deactivate(client: PromptClient): Promise<void>
  release(client: PromptClient): Promise<void>
} {
  let state: ClientState = { clients: [], busy: false, error: null, message: null }
  const listeners = new Set<() => void>()
  const update = (patch: Partial<ClientState>): void => {
    state = { ...state, ...patch }
    listeners.forEach((listener) => listener())
  }
  async function load(): Promise<void> {
    try {
      update({ clients: await api.listPromptClients(), error: null })
    } catch (error) {
      update({ error: error instanceof Error ? error.message : String(error) })
    }
  }
  async function action(operation: () => Promise<unknown>, message: string): Promise<void> {
    if (state.busy) return
    update({ busy: true, error: null, message: null })
    try {
      await operation()
      const clients = await api.listPromptClients()
      update({ clients, message })
    } catch (error) {
      update({ error: error instanceof Error ? error.message : String(error) })
    } finally {
      update({ busy: false })
    }
  }
  return {
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getSnapshot: () => state,
    load,
    import: (client) => action(() => api.importClientPrompt(client), '已导入客户端原有指令'),
    activate: (client, prompt, values) =>
      action(async () => {
        renderPromptTemplate(prompt.body, prompt.variables, values)
        await api.activateClientPrompt(client, prompt.id, values)
      }, '已应用到客户端'),
    deactivate: (client) => action(() => api.deactivateClientPrompt(client), '已恢复原有指令'),
    release: (client) =>
      action(() => api.releaseClientPrompt(client), '已保留外部修改并归档原有指令')
  }
}
