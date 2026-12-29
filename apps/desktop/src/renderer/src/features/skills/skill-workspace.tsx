import { useEffect, useSyncExternalStore } from 'react'
import { api } from '@renderer/api'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { createSkillController } from './skill-controller'

const controller = createSkillController(api)
export function SkillWorkspace(): React.JSX.Element {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  )
  useEffect(() => {
    void controller.load()
  }, [])
  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-auto" aria-label="Skill 管理">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card/60 px-6 py-4">
        <div>
          <h1 className="text-lg font-semibold">Skills</h1>
          <p className="text-xs text-muted-foreground">集中管理 Claude Code 和 Codex 的本机技能</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={state.busy}
            onClick={() => void controller.import('claude')}
          >
            从 Claude 导入
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={state.busy}
            onClick={() => void controller.import('codex')}
          >
            从 Codex 导入
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={state.busy}
            onClick={() => void controller.load()}
          >
            刷新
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
          <p role="status" className="break-all text-sm text-muted-foreground">
            {state.message}
          </p>
        )}
        <div className="space-y-3 rounded-lg border border-border bg-card p-4">
          <h2 className="font-semibold">从仓库安装</h2>
          <p className="text-xs text-muted-foreground">
            填写 HTTPS Git 仓库和含 SKILL.md 的目录；安装后可分别启用到客户端。
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="space-y-1 text-xs">
              Skill 名称
              <Input
                aria-label="Skill 名称"
                value={state.draft.name}
                onChange={(event) => controller.patch({ name: event.target.value })}
              />
            </label>
            <label className="space-y-1 text-xs">
              仓库地址
              <Input
                aria-label="Skill 仓库地址"
                placeholder="https://github.com/owner/repo"
                value={state.draft.url}
                onChange={(event) => controller.patch({ url: event.target.value })}
              />
            </label>
            <label className="space-y-1 text-xs">
              分支
              <Input
                aria-label="Skill 仓库分支"
                value={state.draft.branch}
                onChange={(event) => controller.patch({ branch: event.target.value })}
              />
            </label>
            <label className="space-y-1 text-xs">
              仓库内路径（根目录留空）
              <Input
                aria-label="Skill 仓库路径"
                value={state.draft.path}
                onChange={(event) => controller.patch({ path: event.target.value })}
              />
            </label>
          </div>
          <Button size="sm" disabled={state.busy} onClick={() => void controller.install()}>
            安装 Skill
          </Button>
        </div>
        <Input
          aria-label="搜索 Skill"
          placeholder="搜索名称或仓库"
          value={state.query}
          onChange={(event) => controller.setQuery(event.target.value)}
        />
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full min-w-[650px] text-left text-sm">
            <thead className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="p-3">技能与来源</th>
                <th className="p-3">Claude Code</th>
                <th className="p-3">Codex</th>
                <th className="p-3">操作</th>
              </tr>
            </thead>
            <tbody>
              {controller.visible().map((row) => (
                <tr key={row.name} className="border-b border-border last:border-0">
                  <td className="p-3">
                    <p className="font-medium">{row.name}</p>
                    <p className="max-w-72 truncate text-xs text-muted-foreground">
                      {row.source?.url ?? '本机导入'}
                    </p>
                  </td>
                  {(['claude', 'codex'] as const).map((client) => (
                    <td key={client} className="p-3">
                      <input
                        type="checkbox"
                        aria-label={`${row.name} ${client === 'claude' ? 'Claude Code' : 'Codex'}`}
                        checked={row.enabled[client]}
                        disabled={state.busy || Boolean(row.attention)}
                        onChange={(event) =>
                          void controller.toggle(row.name, client, event.target.checked)
                        }
                      />
                      {row.attention === client && (
                        <span className="ml-2 text-xs text-destructive">待处理</span>
                      )}
                      {(row.enabled[client] || row.attention === client) && (
                        <button
                          type="button"
                          className="ml-2 text-xs text-muted-foreground underline"
                          disabled={state.busy}
                          onClick={() => {
                            if (window.confirm('解除管理？客户端文件会保持不变。'))
                              void controller.release(row.name, client)
                          }}
                        >
                          解除管理
                        </button>
                      )}
                    </td>
                  ))}
                  <td className="p-3">
                    <div className="flex gap-2">
                      {row.source && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={
                            state.busy ||
                            Boolean(row.attention) ||
                            row.enabled.claude ||
                            row.enabled.codex
                          }
                          onClick={() => {
                            if (window.confirm('从仓库更新并备份当前版本？'))
                              void controller.update(row.name)
                          }}
                        >
                          更新
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={
                          state.busy ||
                          Boolean(row.attention) ||
                          row.enabled.claude ||
                          row.enabled.codex
                        }
                        onClick={() => {
                          if (window.confirm('卸载并保留备份？'))
                            void controller.uninstall(row.name)
                        }}
                      >
                        卸载
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {controller.visible().length === 0 && (
            <p className="p-6 text-sm text-muted-foreground">
              没有匹配的 Skill，可导入本机技能或从仓库安装。
            </p>
          )}
        </div>
        {state.backups.length > 0 && (
          <div className="space-y-2 rounded-lg border border-border bg-card p-4">
            <h2 className="font-semibold">备份</h2>
            {state.backups.map((backup) => (
              <div
                key={backup.id}
                className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-sm"
              >
                <span>
                  {backup.name}{' '}
                  <span className="text-xs text-muted-foreground">
                    {backup.reason === 'update' ? '更新前' : '卸载前'} ·{' '}
                    {new Date(backup.createdAt).toLocaleString()}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={state.busy}
                  onClick={() => void controller.restore(backup.id)}
                >
                  恢复备份
                </Button>
              </div>
            ))}
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          导入不会修改原文件；停用会备份客户端副本。更新和卸载前请先在所有客户端停用。
        </p>
      </div>
    </section>
  )
}
