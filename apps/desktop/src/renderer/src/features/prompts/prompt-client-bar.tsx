import { useEffect, useSyncExternalStore } from 'react'
import type { PromptDocument } from '@devhub/shared'
import { api } from '@renderer/api'
import { Button } from '@renderer/components/ui/button'
import { createPromptClientController } from './prompt-client-controller'

const controller = createPromptClientController(api)

export function PromptClientBar({
  selected,
  documents,
  values
}: {
  selected?: PromptDocument
  documents: PromptDocument[]
  values: Record<string, string>
}): React.JSX.Element {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  )
  useEffect(() => {
    void controller.load()
  }, [])
  return (
    <section className="border-b border-border px-4 py-3" aria-label="客户端指令">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold">客户端指令</p>
          <p className="text-xs text-muted-foreground">
            应用已保存的全局提示词；停用时恢复原有内容
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          disabled={state.busy}
          onClick={() => void controller.load()}
        >
          刷新状态
        </Button>
      </div>
      <div className="mt-3 grid gap-2 lg:grid-cols-2">
        {state.clients.map((entry) => (
          <div key={entry.client} className="rounded-md border border-border bg-card/50 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">
                {entry.client === 'claude' ? 'Claude Code' : 'Codex'}
              </span>
              <span className="text-xs text-muted-foreground">
                {entry.status === 'changed'
                  ? '文件已被外部修改'
                  : entry.status === 'active'
                    ? `已启用：${documents.find((item) => item.id === entry.activeId)?.title ?? '提示词已删除'}`
                    : '未管理'}
              </span>
            </div>
            <p className="mt-1 truncate text-xs text-muted-foreground" title={entry.path}>
              {entry.path}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={state.busy || !entry.exists}
                onClick={() => {
                  if (
                    window.confirm(
                      '将当前客户端指令导入提示词库？请确认其中不含不希望同步的敏感内容。'
                    )
                  )
                    void controller.import(entry.client)
                }}
              >
                导入现有指令
              </Button>
              <Button
                size="sm"
                disabled={
                  state.busy ||
                  !selected ||
                  selected.scope.kind !== 'global' ||
                  entry.status === 'changed'
                }
                onClick={() => {
                  if (
                    selected &&
                    window.confirm('应用已保存的提示词到该客户端？原有指令会保留以便停用时恢复。')
                  )
                    void controller.activate(entry.client, selected, values)
                }}
              >
                {entry.activeId === selected?.id && entry.status === 'active'
                  ? '重新应用'
                  : '应用所选提示词'}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={state.busy || entry.status !== 'active'}
                onClick={() => {
                  if (window.confirm('停用并恢复启用前的客户端指令？'))
                    void controller.deactivate(entry.client)
                }}
              >
                停用并恢复
              </Button>
              {entry.status === 'changed' && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={state.busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        '保留外部修改并解除管理？启用前的原有指令会归档到 DevHub 数据目录。'
                      )
                    )
                      void controller.release(entry.client)
                  }}
                >
                  保留外部修改
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
      {state.error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.message && (
        <p role="status" className="mt-2 text-sm text-muted-foreground">
          {state.message}
        </p>
      )}
    </section>
  )
}
