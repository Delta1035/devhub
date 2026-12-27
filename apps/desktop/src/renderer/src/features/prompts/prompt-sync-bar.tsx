import { useEffect, useState, useSyncExternalStore } from 'react'
import { RefreshCw, Settings2 } from 'lucide-react'
import { api, events } from '@renderer/api'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { createPromptSyncController } from './prompt-sync-controller'
import { PromptConflictDialog } from './prompt-conflict-dialog'

export function PromptSyncBar(): React.JSX.Element {
  const [controller] = useState(() => createPromptSyncController(api))
  const [conflictOpen, setConflictOpen] = useState(false)
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  )
  useEffect(() => {
    void controller.load()
    return events.subscribe((event) => {
      if (event.type === 'prompts-updated') void controller.load()
    })
  }, [controller])
  const labels = {
    unconfigured: '尚未配置同步',
    'local-changes': '可能有本地修改',
    syncing: '正在同步',
    synced: '已同步',
    conflict: '存在冲突，等待处理',
    error: '同步失败或离线'
  }
  return (
    <div className="border-b border-border bg-card/60 px-4 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span role="status" className="min-w-0 flex-1 text-xs text-muted-foreground">
          {labels[state.remote.status]}
          {state.remote.status === 'error' && `（${state.remote.phase}）`}
        </span>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => controller.patch({ open: !state.open, token: '' })}
        >
          <Settings2 className="size-3.5" />
          同步设置
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={
            state.busy ||
            state.remote.status === 'unconfigured' ||
            state.remote.status === 'conflict'
          }
          onClick={() => void controller.sync()}
        >
          <RefreshCw className="size-3.5" />
          立即同步
        </Button>
      </div>
      {state.error && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {state.error}
        </p>
      )}
      {state.remote.status === 'conflict' && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>本机库未被覆盖；可以保留冲突副本并取消本次同步。</span>
          <Button size="sm" variant="outline" onClick={() => setConflictOpen(true)}>
            处理冲突
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={state.busy}
            onClick={() => {
              if (window.confirm('取消本次同步并将冲突副本保留在本机？'))
                void controller.archiveConflict()
            }}
          >
            取消并保留副本
          </Button>
        </div>
      )}
      <PromptConflictDialog open={conflictOpen} onOpenChange={setConflictOpen} />
      {state.archivedPath && (
        <p className="mt-2 break-all text-xs text-muted-foreground">
          冲突副本已保留：{state.archivedPath}
        </p>
      )}
      {state.remote.status === 'error' && (
        <p className="mt-2 text-xs text-muted-foreground">
          请检查 Git、网络、凭据与库内容；本机提示词仍然保留。
        </p>
      )}
      {state.open && (
        <div className="mt-3 grid gap-3 rounded-md border border-border p-3 md:grid-cols-2">
          <p className="text-xs text-muted-foreground md:col-span-2">
            使用你自己的私有 Git 仓库。保存会更新此设备的同步配置；凭据存入系统安全存储。
          </p>
          <label className="space-y-1 text-xs">
            远端地址
            <Input
              aria-label="提示词 Git 远端地址"
              value={state.remoteUrl}
              onChange={(event) => controller.patch({ remoteUrl: event.target.value })}
              placeholder="https://github.com/user/private.git"
            />
          </label>
          <label className="space-y-1 text-xs">
            分支
            <Input
              aria-label="提示词 Git 分支"
              value={state.branch}
              onChange={(event) => controller.patch({ branch: event.target.value })}
            />
          </label>
          <label className="space-y-1 text-xs">
            认证方式
            <select
              aria-label="提示词 Git 认证方式"
              className="h-9 w-full rounded-md border border-input bg-background px-2"
              value={state.auth}
              onChange={(event) =>
                controller.patch({
                  auth: event.target.value === 'ssh' ? 'ssh' : 'https',
                  token: ''
                })
              }
            >
              <option value="https">HTTPS 令牌</option>
              <option value="ssh">SSH</option>
            </select>
          </label>
          {state.auth === 'https' && (
            <label className="space-y-1 text-xs">
              访问令牌（已有凭据可留空）
              <Input
                type="password"
                autoComplete="off"
                aria-label="提示词 Git 令牌"
                value={state.token}
                onChange={(event) => controller.patch({ token: event.target.value })}
              />
            </label>
          )}
          <label className="flex items-center gap-2 text-xs md:col-span-2">
            <input
              type="checkbox"
              checked={state.allowCreateBranch}
              onChange={(event) => controller.patch({ allowCreateBranch: event.target.checked })}
            />
            允许在远端不存在时创建所选分支
          </label>
          <label className="flex items-center gap-2 text-xs md:col-span-2">
            <input
              type="checkbox"
              checked={state.allowLikelySecrets}
              onChange={(event) => controller.patch({ allowLikelySecrets: event.target.checked })}
            />
            已检查内容，允许同步可能包含凭据的文本
          </label>
          <div className="md:col-span-2">
            <Button size="sm" disabled={state.busy} onClick={() => void controller.configure()}>
              保存同步设置
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
