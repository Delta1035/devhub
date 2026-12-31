import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@renderer/components/ui/dialog'
import type { SelectedPortProcess } from './port-model'

export function PortProcessDialog({
  items,
  busy,
  onClose,
  onConfirm
}: {
  items: SelectedPortProcess[]
  busy: boolean
  onClose: () => void
  onConfirm: () => void
}): React.JSX.Element {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent className="sm:max-w-lg" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>确认结束所选进程？</DialogTitle>
          <DialogDescription>
            将结束以下进程及其进程树，可能影响其他端口和任务。属于当前实例的受管任务会按正常流程停止；其他实例的状态可能不会同步。
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-56 space-y-1 overflow-y-auto rounded-md border border-border p-3 text-sm">
          {items.map(({ port, owner }) => (
            <li key={`${port.snapshot}:${owner.pid}`}>
              端口 {port.port}：{owner.name ?? '未知进程'}（PID {owner.pid}）
              {owner.managedTask
                ? `，停止任务 ${owner.managedTask.title}（PID ${owner.managedTask.pid}）`
                : ''}
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            取消
          </Button>
          <Button variant="destructive" disabled={busy || items.length === 0} onClick={onConfirm}>
            {busy ? '正在结束...' : '确认结束'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
