import { useState } from 'react'
import { RefreshCw, Search } from 'lucide-react'
import type { PortProcessSelection, PortProcessStopResult } from '@devhub/shared'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { toast } from '@renderer/lib/toast'
import { useSettings } from '@renderer/features/settings/use-settings'
import { filterListeningPorts, resolvePortSelection, togglePortSelection } from './port-model'
import { PortProcessDialog } from './port-process-dialog'
import { useListeningPorts, useStopPortProcesses } from './use-listening-ports'
import { ProtectedPortsPanel } from './protected-ports-panel'

export function PortWorkspace(): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [checked, setChecked] = useState<PortProcessSelection[]>([])
  const [pending, setPending] = useState<PortProcessSelection[] | null>(null)
  const [result, setResult] = useState<PortProcessStopResult | null>(null)
  const ports = useListeningPorts()
  const settings = useSettings()
  const stop = useStopPortProcesses()
  const visible = filterListeningPorts(ports.data ?? [], query)
  const protectedPorts = settings.data?.protectedPorts ?? []
  const selected = resolvePortSelection(ports.data ?? [], checked).filter(
    (item) => !protectedPorts.includes(item.port.port)
  )
  const confirmation = resolvePortSelection(ports.data ?? [], pending ?? []).filter(
    (item) => !protectedPorts.includes(item.port.port)
  )
  const busy =
    ports.isFetching ||
    stop.isPending ||
    settings.isPending ||
    settings.isError ||
    !Array.isArray(settings.data?.protectedPorts)

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border bg-card/60 px-4 py-3 md:px-6 md:py-3.5">
        <div>
          <h1 className="font-heading text-lg font-semibold tracking-tight">端口占用</h1>
          <p className="text-xs text-muted-foreground">
            只显示项目任务涉及的占用端口。可选择可识别的监听进程，结束进程会同时结束其进程树。
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => {
              setChecked([])
              void ports.refetch()
            }}
          >
            <RefreshCw data-icon="inline-start" />
            刷新
          </Button>
          <Button
            size="sm"
            variant="destructive"
            disabled={busy || selected.length === 0}
            onClick={() => setPending(selected.map(({ selection }) => selection))}
          >
            结束已选进程（{new Set(selected.map(({ owner }) => owner.pid)).size}）
          </Button>
        </div>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">
        <div className="mx-auto flex max-w-5xl flex-col gap-4">
          <ProtectedPortsPanel />
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute top-2 size-4 translate-x-2.5 text-muted-foreground" />
            <Input
              aria-label="搜索端口或进程"
              placeholder="搜索端口、项目、任务或进程"
              className="pl-8"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          {result && (
            <div
              role="status"
              className="space-y-1 rounded-lg border border-border bg-card p-3 text-sm"
            >
              <p className="font-semibold">处理结果</p>
              {result.processes.map((item) => (
                <p key={item.pid}>
                  PID {item.pid}：
                  {item.status === 'stopped'
                    ? '已结束'
                    : item.status === 'skipped'
                      ? '已跳过'
                      : '失败'}
                  {item.message ? `（${item.message}）` : ''}
                </p>
              ))}
              {result.ports.map((item) => (
                <p key={item.port}>
                  端口 {item.port}：
                  {item.state === 'free'
                    ? '已释放'
                    : item.state === 'occupied'
                      ? '仍被占用'
                      : '状态未知，请刷新'}
                </p>
              ))}
            </div>
          )}
          {ports.isPending ? (
            <p role="status" className="text-sm text-muted-foreground">
              正在读取端口...
            </p>
          ) : ports.isError ? (
            <div role="alert" className="space-y-3 text-sm">
              <p>读取端口失败：{ports.error.message}</p>
              <Button size="sm" variant="outline" onClick={() => void ports.refetch()}>
                重试
              </Button>
            </div>
          ) : visible.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {ports.data.length === 0
                ? '已登记的任务端口当前没有发现占用。未识别端口的任务请检查脚本配置。'
                : '没有匹配的端口。'}
            </p>
          ) : (
            <ul
              aria-label="TCP 监听端口"
              className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card"
            >
              {visible.map((port) => (
                <li key={port.port} className="space-y-2 px-4 py-3">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <strong className="font-mono text-sm">{port.port}</strong>
                    {protectedPorts.includes(port.port) && (
                      <span className="text-xs font-semibold text-primary">受保护</span>
                    )}
                    <span className="text-xs">
                      {port.tasks
                        .map((task) => `${task.projectName} / ${task.scriptName}`)
                        .join('、')}
                    </span>
                    <span className="break-all text-xs text-muted-foreground">
                      {port.addresses.join('、')}
                    </span>
                  </div>
                  {port.owners.length ? (
                    port.owners.map((owner) => {
                      const selection = { snapshot: port.snapshot, pid: owner.pid }
                      const isChecked = selected.some(
                        (item) =>
                          item.selection.snapshot === selection.snapshot &&
                          item.owner.pid === owner.pid
                      )
                      return (
                        <div key={owner.pid} className="flex flex-wrap items-center gap-2 text-xs">
                          <label className="flex min-w-0 flex-1 items-center gap-2">
                            <input
                              type="checkbox"
                              aria-label={`选择端口 ${port.port} 的进程 PID ${owner.pid}`}
                              checked={isChecked}
                              disabled={
                                busy || !owner.canStop || protectedPorts.includes(port.port)
                              }
                              onChange={(event) =>
                                setChecked(
                                  togglePortSelection(
                                    selected.map((item) => item.selection),
                                    selection,
                                    event.target.checked
                                  )
                                )
                              }
                            />
                            <span>
                              {owner.name ?? '未知进程'}（PID {owner.pid}）
                              {owner.managedTask
                                ? `；将停止任务 ${owner.managedTask.title}（PID ${owner.managedTask.pid}）`
                                : ''}
                              {!owner.canStop ? '；身份无法核验或属于受保护进程' : ''}
                            </span>
                          </label>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy || !owner.canStop || protectedPorts.includes(port.port)}
                            onClick={() => setPending([selection])}
                            aria-label={`结束进程 PID ${owner.pid}`}
                          >
                            结束进程
                          </Button>
                        </div>
                      )
                    })
                  ) : (
                    <p className="text-xs text-muted-foreground">占用进程未知，无法选择。</p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    系统可能隐藏部分占用者；只处理所选进程。
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
      {pending && (
        <PortProcessDialog
          items={confirmation}
          busy={stop.isPending}
          onClose={() => setPending(null)}
          onConfirm={() =>
            stop.mutate(pending, {
              onSuccess: (value) => {
                setPending(null)
                setChecked([])
                setResult(value)
              },
              onError: (error) => {
                setPending(null)
                setChecked([])
                toast.error(error.message)
              }
            })
          }
        />
      )}
    </div>
  )
}
