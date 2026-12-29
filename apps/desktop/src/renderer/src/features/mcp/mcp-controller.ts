import {
  mcpServerSchema,
  type DevhubApi,
  type McpClient,
  type McpServer,
  type McpServerView
} from '@devhub/shared'

type McpApi = Pick<
  DevhubApi,
  | 'listMcpServers'
  | 'saveMcpServer'
  | 'deleteMcpServer'
  | 'importMcpServers'
  | 'setMcpServerEnabled'
  | 'releaseMcpServer'
>
export interface McpDraft {
  name: string
  transport: 'stdio' | 'http' | 'sse'
  command: string
  args: string
  url: string
  variables: string
}
interface State {
  rows: McpServerView[]
  query: string
  draft: McpDraft | null
  editingName: string | null
  original: McpServer | null
  busy: boolean
  error: string | null
  message: string | null
}
const empty = (): McpDraft => ({
  name: '',
  transport: 'stdio',
  command: '',
  args: '',
  url: '',
  variables: '{}'
})

interface McpController {
  subscribe(listener: () => void): () => void
  getSnapshot(): State
  load(): Promise<void>
  setQuery(query: string): void
  visible(): McpServerView[]
  create(): void
  edit(server: McpServer): void
  cancel(): void
  patch(patch: Partial<McpDraft>): void
  save(): Promise<void>
  remove(name: string): Promise<void>
  toggle(name: string, client: McpClient, enabled: boolean): Promise<void>
  release(name: string, client: McpClient): Promise<void>
  import(client: McpClient): Promise<void>
}

export function parseMcpDraft(draft: McpDraft): McpServer {
  let variables: unknown
  try {
    variables = JSON.parse(draft.variables || '{}')
  } catch {
    throw new Error('环境变量或请求头必须是 JSON 对象')
  }
  const result = mcpServerSchema.safeParse(
    draft.transport === 'stdio'
      ? {
          name: draft.name,
          transport: 'stdio',
          command: draft.command,
          args: draft.args.split('\n').filter((arg) => arg.length > 0),
          env: variables
        }
      : { name: draft.name, transport: draft.transport, url: draft.url, headers: variables }
  )
  if (!result.success)
    throw new Error('请检查名称、连接配置和 JSON 值；名称仅允许字母、数字、下划线和连字符')
  return result.data
}

export function createMcpController(api: McpApi): McpController {
  let state: State = {
    rows: [],
    query: '',
    draft: null,
    editingName: null,
    original: null,
    busy: false,
    error: null,
    message: null
  }
  const listeners = new Set<() => void>()
  const update = (patch: Partial<State>): void => {
    state = { ...state, ...patch }
    listeners.forEach((listener) => listener())
  }
  async function load(): Promise<void> {
    try {
      update({ rows: await api.listMcpServers(), error: null })
    } catch (error) {
      update({ error: error instanceof Error ? error.message : String(error) })
    }
  }
  async function action(operation: () => Promise<string>): Promise<void> {
    if (state.busy) return
    update({ busy: true, error: null, message: null })
    try {
      const message = await operation()
      const rows = await api.listMcpServers()
      update({ rows, message })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const rows = await api.listMcpServers().catch(() => state.rows)
      update({ rows, error: message })
    } finally {
      update({ busy: false })
    }
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getSnapshot: () => state,
    load,
    setQuery(query: string) {
      update({ query })
    },
    visible() {
      const query = state.query.trim().toLowerCase()
      return state.rows.filter(({ server }) =>
        [server.name, server.transport === 'stdio' ? server.command : server.url].some((value) =>
          value.toLowerCase().includes(query)
        )
      )
    },
    create() {
      update({ draft: empty(), editingName: null, original: null, error: null, message: null })
    },
    edit(server: McpServer) {
      update({
        draft: {
          name: server.name,
          transport: server.transport,
          command: server.transport === 'stdio' ? server.command : '',
          args: server.transport === 'stdio' ? server.args.join('\n') : '',
          url: server.transport === 'stdio' ? '' : server.url,
          variables: JSON.stringify(
            server.transport === 'stdio' ? server.env : server.headers,
            null,
            2
          )
        },
        editingName: server.name,
        original: structuredClone(server),
        error: null
      })
    },
    cancel() {
      update({ draft: null, editingName: null, original: null, error: null })
    },
    patch(patch: Partial<McpDraft>) {
      if (state.draft) update({ draft: { ...state.draft, ...patch } })
    },
    save() {
      return action(async () => {
        if (!state.draft) throw new Error('没有可保存的配置')
        await api.saveMcpServer(parseMcpDraft(state.draft), state.original)
        update({ draft: null, original: null })
        return 'MCP 服务已保存'
      })
    },
    remove(name: string) {
      return action(async () => {
        await api.deleteMcpServer(name)
        return 'MCP 服务已删除'
      })
    },
    toggle(name: string, client: McpClient, enabled: boolean) {
      return action(async () => {
        await api.setMcpServerEnabled(name, client, enabled)
        return enabled ? '已启用' : '已停用'
      })
    },
    release(name: string, client: McpClient) {
      return action(async () => {
        await api.releaseMcpServer(name, client)
        return '已解除管理，客户端配置保持不变'
      })
    },
    import(client: McpClient) {
      return action(async () => {
        const result = await api.importMcpServers(client)
        return `已导入 ${result.imported} 项，跳过 ${result.skipped} 项`
      })
    }
  }
}
