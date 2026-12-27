import { useState, useSyncExternalStore } from 'react'
import { Download, Upload } from 'lucide-react'
import { api, shell } from '@renderer/api'
import { Button } from '@renderer/components/ui/button'
import { createPromptTransferController } from './prompt-transfer-controller'

export function PromptTransferActions(): React.JSX.Element {
  const [controller] = useState(() =>
    createPromptTransferController(api, () => shell?.pickDirectory() ?? Promise.resolve(null))
  )
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  )
  return (
    <div className="border-b border-border px-4 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 text-xs text-muted-foreground">标准目录导入与导出</span>
        <Button
          variant="ghost"
          size="sm"
          disabled={state.busy}
          onClick={() => void controller.chooseImport()}
        >
          <Download className="size-3.5" />
          导入目录
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={state.busy}
          onClick={() => void controller.chooseExport()}
        >
          <Upload className="size-3.5" />
          导出目录
        </Button>
      </div>
      {state.error && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {state.error}
        </p>
      )}
      {state.notice && (
        <p role="status" className="mt-2 break-all text-xs text-muted-foreground">
          {state.notice}
        </p>
      )}
      {state.warning && (
        <div
          role="alert"
          className="mt-2 rounded-md border border-amber-500 bg-amber-500/10 p-3 text-xs"
        >
          <p>待导入的 {state.warning.count} 条提示词中可能包含凭据，请先检查内容。</p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="outline" onClick={controller.cancelImport}>
              取消
            </Button>
            <Button size="sm" disabled={state.busy} onClick={() => void controller.confirmImport()}>
              仍然导入
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
