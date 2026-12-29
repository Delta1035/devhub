import { useEffect, useSyncExternalStore } from 'react'
import { api } from '@renderer/api'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { createMcpController } from './mcp-controller'

const controller = createMcpController(api)
const field = 'w-full rounded-md border border-input bg-background px-3 py-2 text-sm'

export function McpWorkspace(): React.JSX.Element {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  )
  useEffect(() => {
    void controller.load()
  }, [])
  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-auto" aria-label="MCP 管理">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card/60 px-6 py-4">
        <div>
          <h1 className="text-lg font-semibold">MCP 服务</h1>
          <p className="text-xs text-muted-foreground">
            集中管理服务，分别启用到 Claude Code 和 Codex
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="ghost"
            disabled={state.busy}
            onClick={() => void controller.load()}
          >
            刷新 MCP
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={state.busy}
            onClick={() => {
              if (window.confirm('从 Claude 导入用户级 MCP？环境变量和请求头会保存在本机。'))
                void controller.import('claude')
            }}
          >
            从 Claude 导入
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={state.busy}
            onClick={() => {
              if (window.confirm('从 Codex 导入用户级 MCP？环境变量和请求头会保存在本机。'))
                void controller.import('codex')
            }}
          >
            从 Codex 导入
          </Button>
          <Button
            size="sm"
            disabled={state.busy || Boolean(state.draft)}
            onClick={controller.create}
          >
            添加 MCP
          </Button>
        </div>
      </header>
      <div className="mx-auto w-full max-w-6xl space-y-4 p-4 md:p-6">
        {state.error && (
          <p
            role="alert"
            className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
          >
            {state.error}
          </p>
        )}
        {state.message && (
          <p role="status" className="text-sm text-muted-foreground">
            {state.message}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          环境变量和请求头可能包含凭据，会保存在本机配置中；请只导入可信内容。
        </p>
        {state.draft && (
          <div
            className="space-y-3 rounded-lg border border-border bg-card p-4"
            aria-label="MCP 服务编辑"
          >
            <h2 className="font-semibold">{state.editingName ? '编辑 MCP' : '添加 MCP'}</h2>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="space-y-1 text-xs">
                名称
                <Input
                  aria-label="MCP 名称"
                  value={state.draft.name}
                  disabled={Boolean(state.editingName) || state.busy}
                  onChange={(event) => controller.patch({ name: event.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs">
                连接方式
                <select
                  aria-label="MCP 连接方式"
                  className={field}
                  value={state.draft.transport}
                  onChange={(event) =>
                    controller.patch({ transport: event.target.value as 'stdio' | 'http' | 'sse' })
                  }
                >
                  <option value="stdio">本地命令 (stdio)</option>
                  <option value="http">HTTP</option>
                  <option value="sse">SSE（仅 Claude）</option>
                </select>
              </label>
            </div>
            {state.draft.transport === 'stdio' ? (
              <div className="space-y-3">
                <label className="block space-y-1 text-xs">
                  命令
                  <Input
                    aria-label="MCP 命令"
                    value={state.draft.command}
                    onChange={(event) => controller.patch({ command: event.target.value })}
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  参数（每行一项）
                  <textarea
                    aria-label="MCP 参数"
                    className={field}
                    rows={3}
                    value={state.draft.args}
                    onChange={(event) => controller.patch({ args: event.target.value })}
                  />
                </label>
              </div>
            ) : (
              <label className="block space-y-1 text-xs">
                服务地址
                <Input
                  aria-label="MCP 服务地址"
                  value={state.draft.url}
                  onChange={(event) => controller.patch({ url: event.target.value })}
                />
              </label>
            )}
            <label className="block space-y-1 text-xs">
              {state.draft.transport === 'stdio' ? '环境变量' : '请求头'}（JSON 对象）
              <textarea
                aria-label="MCP 环境变量或请求头"
                className={field}
                rows={3}
                value={state.draft.variables}
                onChange={(event) => controller.patch({ variables: event.target.value })}
              />
            </label>
            <div className="flex gap-2">
              <Button size="sm" disabled={state.busy} onClick={() => void controller.save()}>
                保存 MCP
              </Button>
              <Button size="sm" variant="outline" disabled={state.busy} onClick={controller.cancel}>
                取消
              </Button>
            </div>
          </div>
        )}
        <Input
          aria-label="搜索 MCP"
          placeholder="搜索名称、命令或地址"
          value={state.query}
          onChange={(event) => controller.setQuery(event.target.value)}
        />
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full min-w-[600px] text-left text-sm">
            <thead className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="p-3">服务</th>
                <th className="p-3">Claude Code</th>
                <th className="p-3">Codex</th>
                <th className="p-3">操作</th>
              </tr>
            </thead>
            <tbody>
              {controller.visible().map(({ server, enabled, attention }) => (
                <tr key={server.name} className="border-b border-border last:border-0">
                  <td className="p-3">
                    <p className="font-medium">{server.name}</p>
                    <p className="max-w-80 truncate text-xs text-muted-foreground">
                      {server.transport === 'stdio' ? server.command : server.url}
                    </p>
                  </td>
                  {(['claude', 'codex'] as const).map((client) => (
                    <td key={client} className="p-3">
                      <input
                        type="checkbox"
                        aria-label={`${server.name} ${client === 'claude' ? 'Claude Code' : 'Codex'}`}
                        checked={enabled[client]}
                        disabled={
                          state.busy ||
                          Boolean(attention) ||
                          (client === 'codex' && server.transport === 'sse')
                        }
                        onChange={(event) =>
                          void controller.toggle(server.name, client, event.target.checked)
                        }
                      />
                      {attention === client && (
                        <span className="ml-2 text-xs text-destructive">待处理</span>
                      )}
                      {(enabled[client] || attention === client) && (
                        <button
                          type="button"
                          className="ml-2 text-xs text-muted-foreground underline"
                          disabled={state.busy}
                          onClick={() => {
                            if (window.confirm('解除此客户端的管理？客户端中的配置会保持不变。'))
                              void controller.release(server.name, client)
                          }}
                        >
                          解除管理
                        </button>
                      )}
                    </td>
                  ))}
                  <td className="p-3">
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={
                          state.busy ||
                          Boolean(state.draft) ||
                          Boolean(attention) ||
                          enabled.claude ||
                          enabled.codex
                        }
                        onClick={() => controller.edit(server)}
                      >
                        编辑
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={
                          state.busy || Boolean(attention) || enabled.claude || enabled.codex
                        }
                        onClick={() => {
                          if (window.confirm(`删除 MCP 服务 ${server.name}？`))
                            void controller.remove(server.name)
                        }}
                      >
                        删除
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {state.rows.length === 0 && (
            <p className="p-6 text-sm text-muted-foreground">
              还没有 MCP 服务，可从客户端导入或添加。
            </p>
          )}
          {state.rows.length > 0 && controller.visible().length === 0 && (
            <p className="p-6 text-sm text-muted-foreground">没有匹配的 MCP 服务。</p>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          编辑或删除前请先在所有客户端停用；Codex 需要可用的官方 CLI，SSE 只支持 Claude Code。
        </p>
      </div>
    </section>
  )
}
