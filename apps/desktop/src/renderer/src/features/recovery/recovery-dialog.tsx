import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { SessionRecoveryState } from '@devhub/shared'
import { api } from '@renderer/api'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@renderer/components/ui/dialog'
import { notify } from '@renderer/lib/notifications'
import {
  defaultRecoverySelection,
  describeRecoveryReason,
  formatRestoreOutcome,
  recoveryItemSummary,
  toggleAllRecoveryItems,
  toggleRecoveryItem
} from './recovery-model'

const sessionRecoveryKey = ['session-recovery'] as const

export function RecoveryDialog(): React.JSX.Element | null {
  const prompt = useQuery({
    queryKey: sessionRecoveryKey,
    queryFn: () => api.getSessionRecovery(),
    staleTime: Infinity,
    refetchOnWindowFocus: false
  })

  if (!prompt.data) return null
  return <RecoveryDialogBody key={prompt.data.savedAt} state={prompt.data} />
}

function RecoveryDialogBody({ state }: { state: SessionRecoveryState }): React.JSX.Element {
  const queryClient = useQueryClient()
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() =>
    defaultRecoverySelection(state.items)
  )

  const clearPromptCache = (): void => {
    queryClient.setQueryData(sessionRecoveryKey, null)
  }

  const restore = useMutation({
    mutationFn: (itemIds: string[]) => api.restoreSessionRecovery({ itemIds }),
    onSuccess: (result) => {
      clearPromptCache()
      void queryClient.invalidateQueries({ queryKey: ['orphaned-runs'] })
      void queryClient.invalidateQueries({ queryKey: ['runs'] })
      void queryClient.invalidateQueries({ queryKey: ['group-states'] })
      const outcome = formatRestoreOutcome(result)
      notify[outcome.type](outcome.message, outcome.title)
    },
    onError: (error) => {
      notify.error(error.message, '恢复失败')
    }
  })

  const dismiss = useMutation({
    mutationFn: () => api.dismissSessionRecovery(),
    onSuccess: () => {
      clearPromptCache()
    }
  })

  const copy = describeRecoveryReason(state)
  const pending = restore.isPending || dismiss.isPending
  const allSelected =
    state.items.length > 0 && state.items.every((item) => selectedIds.has(item.id))

  return (
    <Dialog
      open={true}
      onOpenChange={(open) => {
        if (!open && !pending) dismiss.mutate()
      }}
    >
      <DialogContent className="sm:max-w-lg" showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              已选 {selectedIds.size} / {state.items.length} 项
            </span>
            <button
              type="button"
              disabled={pending}
              onClick={() => setSelectedIds(toggleAllRecoveryItems(state.items, selectedIds))}
              className="text-primary hover:underline disabled:opacity-50"
            >
              {allSelected ? '取消全选' : '全选'}
            </button>
          </div>

          <ul
            aria-label="可恢复的任务列表"
            className="max-h-64 space-y-1.5 overflow-y-auto rounded-lg border border-border/70 bg-muted/30 p-2"
          >
            {state.items.map((item) => {
              const summary = recoveryItemSummary(item)
              const checked = selectedIds.has(item.id)
              return (
                <li key={item.id}>
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 hover:bg-muted/60">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 accent-primary"
                      checked={checked}
                      disabled={pending}
                      onChange={() => setSelectedIds(toggleRecoveryItem(selectedIds, item.id))}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="shrink-0 text-[10px]">
                          {summary.badge}
                        </Badge>
                        <span className="truncate font-medium text-foreground">
                          {summary.title}
                        </span>
                      </div>
                      {summary.subtitle && (
                        <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                          {summary.subtitle}
                        </p>
                      )}
                    </div>
                  </label>
                </li>
              )
            })}
          </ul>

          {(restore.error || dismiss.error) && (
            <p className="text-xs text-destructive">{(restore.error ?? dismiss.error)?.message}</p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={() => dismiss.mutate()}>
            暂不恢复
          </Button>
          <Button
            disabled={pending || selectedIds.size === 0}
            onClick={() => restore.mutate([...selectedIds])}
          >
            {restore.isPending ? '正在恢复…' : '一键恢复'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
