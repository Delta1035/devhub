import { useEffect, useState, useSyncExternalStore } from 'react'
import { api } from '@renderer/api'
import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@renderer/components/ui/dialog'
import { createPromptConflictController } from './prompt-conflict-controller'

interface PromptConflictDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function PromptConflictDialog({
  open,
  onOpenChange
}: PromptConflictDialogProps): React.JSX.Element {
  const [controller] = useState(() => createPromptConflictController(api))
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  )
  useEffect(() => {
    if (open) void controller.load()
  }, [open, controller])
  const count = state.conflicts.files.length + state.conflicts.duplicates.length
  const selectClass = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm'
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90dvh] max-w-5xl flex-col">
        <DialogHeader>
          <DialogTitle>处理提示词同步冲突</DialogTitle>
          <DialogDescription>
            选择每个冲突的版本；原始副本会保留在本机。手动合并需包含完整 Front Matter 和正文。
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-5 overflow-auto pr-1">
          {state.loading && <p className="text-sm text-muted-foreground">正在读取冲突…</p>}
          {!state.loading && !count && (
            <p className="text-sm text-muted-foreground">
              没有可自动处理的文件冲突。可关闭窗口并使用「取消并保留副本」保存现场。
            </p>
          )}
          {state.error && (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {state.error}
            </p>
          )}
          {state.done && (
            <p role="status" className="text-sm">
              {state.result?.status === 'error'
                ? '合并已保存，但推送失败；可稍后重新同步。'
                : '冲突已处理并同步。'}
            </p>
          )}
          {state.conflicts.files.map((conflict) => {
            const decision = state.files[conflict.path]
            return (
              <section
                key={conflict.path}
                className="space-y-3 rounded-md border border-border p-3"
              >
                <h3 className="break-all text-sm font-semibold">{conflict.path}</h3>
                <div className="grid gap-2 md:grid-cols-3">
                  {(
                    [
                      ['基线', conflict.base],
                      ['本机', conflict.local],
                      ['远端', conflict.remote]
                    ] as const
                  ).map(([label, content]) => (
                    <div key={label} className="min-w-0">
                      <p className="mb-1 text-xs font-medium">{label}</p>
                      <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2 text-xs">
                        {content ?? '（已删除）'}
                      </pre>
                    </div>
                  ))}
                </div>
                <select
                  aria-label={`处理 ${conflict.path}`}
                  className={selectClass}
                  value={decision?.choice ?? ''}
                  onChange={(event) => {
                    const value = event.target.value
                    if (value === 'local' || value === 'remote' || value === 'manual')
                      controller.setFileChoice(conflict.path, value)
                  }}
                >
                  <option value="">选择处理方式</option>
                  <option value="local">保留本机</option>
                  <option value="remote">保留远端</option>
                  <option value="manual">手动合并</option>
                </select>
                {decision?.choice === 'manual' && (
                  <textarea
                    aria-label={`手动合并 ${conflict.path}`}
                    className="min-h-48 w-full rounded-md border border-input bg-background p-2 font-mono text-xs"
                    value={decision.content ?? ''}
                    onChange={(event) =>
                      controller.setFileContent(conflict.path, event.target.value)
                    }
                  />
                )}
              </section>
            )
          })}
          {state.conflicts.duplicates.map((conflict) => {
            const decision = state.duplicates[conflict.id]
            return (
              <section key={conflict.id} className="space-y-3 rounded-md border border-border p-3">
                <h3 className="break-all text-sm font-semibold">重复 ID：{conflict.id}</h3>
                <div className="grid gap-2 md:grid-cols-2">
                  {conflict.versions.map((version, index) => (
                    <div key={`${version.source}-${version.path}-${index}`} className="min-w-0">
                      <p className="mb-1 break-all text-xs font-medium">
                        {version.source === 'base'
                          ? '基线'
                          : version.source === 'local'
                            ? '本机'
                            : version.source === 'remote'
                              ? '远端'
                              : '候选'}
                        ：{version.path}
                      </p>
                      <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2 text-xs">
                        {version.content}
                      </pre>
                    </div>
                  ))}
                </div>
                <select
                  aria-label={`处理重复 ID ${conflict.id}`}
                  className={selectClass}
                  value={
                    decision?.choice === 'manual'
                      ? 'manual'
                      : decision?.choice && decision.path
                        ? `${decision.choice}|${decision.path}`
                        : ''
                  }
                  onChange={(event) => {
                    const value = event.target.value
                    if (value === 'manual') controller.setDuplicateChoice(conflict.id, 'manual')
                    else {
                      const split = value.indexOf('|')
                      const choice = value.slice(0, split)
                      if (split > 0 && (choice === 'local' || choice === 'remote')) {
                        controller.setDuplicateChoice(conflict.id, choice)
                        controller.setDuplicatePath(conflict.id, value.slice(split + 1))
                      }
                    }
                  }}
                >
                  <option value="">选择处理方式</option>
                  {conflict.versions
                    .filter((version) => version.source === 'local' || version.source === 'remote')
                    .map((version, index) => (
                      <option
                        key={`${version.source}-${version.path}-${index}`}
                        value={`${version.source}|${version.path}`}
                      >
                        {version.source === 'local' ? '保留本机' : '保留远端'}：{version.path}
                      </option>
                    ))}
                  <option value="manual">手动合并</option>
                </select>
                {decision?.choice === 'manual' && (
                  <>
                    <select
                      aria-label={`合并文件路径 ${conflict.id}`}
                      className={selectClass}
                      value={decision.path ?? ''}
                      onChange={(event) =>
                        controller.setDuplicatePath(conflict.id, event.target.value)
                      }
                    >
                      {conflict.paths.map((path) => (
                        <option key={path} value={path}>
                          {path}
                        </option>
                      ))}
                    </select>
                    <textarea
                      aria-label={`手动合并重复 ID ${conflict.id}`}
                      className="min-h-48 w-full rounded-md border border-input bg-background p-2 font-mono text-xs"
                      value={decision.content ?? ''}
                      onChange={(event) =>
                        controller.setDuplicateContent(conflict.id, event.target.value)
                      }
                    />
                  </>
                )}
              </section>
            )
          })}
          {count > 0 && (
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={state.allowLikelySecrets}
                onChange={(event) => controller.setAllowLikelySecrets(event.target.checked)}
              />
              已检查内容，允许同步可能包含凭据的文本
            </label>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {state.done ? '完成' : '稍后处理'}
          </Button>
          {!state.done && (
            <Button
              disabled={state.loading || state.busy || count === 0}
              onClick={() => void controller.submit()}
            >
              应用选择并同步
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
