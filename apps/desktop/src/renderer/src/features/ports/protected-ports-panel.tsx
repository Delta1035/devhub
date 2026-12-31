import { useState } from 'react'
import { ShieldCheck, X } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { useSettings, useUpdateSettings } from '@renderer/features/settings/use-settings'
import { toast } from '@renderer/lib/toast'
import { parseProtectedPort } from './protected-ports-model'

export function ProtectedPortsPanel(): React.JSX.Element {
  const [value, setValue] = useState('')
  const settings = useSettings()
  const update = useUpdateSettings()
  const ports = settings.data?.protectedPorts ?? []
  const add = (): void => {
    const port = parseProtectedPort(value)
    if (port === null) {
      toast.error('请输入 1 到 65535 之间的端口号')
      return
    }
    if (ports.includes(port)) {
      toast.info(`端口 ${port} 已受保护`)
      return
    }
    update.mutate(
      { protectedPorts: [...ports, port].sort((a, b) => a - b) },
      {
        onSuccess: () => {
          setValue('')
          toast.success(`端口 ${port} 已受保护`)
        },
        onError: (error) => toast.error(error.message)
      }
    )
  }
  return (
    <section
      aria-label="受保护端口"
      className="space-y-3 rounded-lg border border-border bg-card p-4"
    >
      <div className="flex items-center gap-2 text-sm font-semibold">
        <ShieldCheck className="size-4 text-primary" />
        受保护端口
      </div>
      <p className="text-xs text-muted-foreground">
        保护后，DevHub 不会主动结束占用该 TCP 或 UDP
        端口的进程及其所属进程树。停止受保护任务、退出或更新前需先取消保护。
      </p>
      {settings.isPending ? (
        <p role="status" className="text-xs text-muted-foreground">
          正在读取保护设置...
        </p>
      ) : settings.isError ? (
        <div role="alert" className="text-xs">
          读取保护设置失败：{settings.error.message}{' '}
          <Button size="sm" variant="outline" onClick={() => void settings.refetch()}>
            重试
          </Button>
        </div>
      ) : !Array.isArray(settings.data.protectedPorts) ? (
        <p role="alert" className="text-xs text-destructive">
          当前主进程尚未加载端口保护，请在任务安全停止后重启 DevHub。
        </p>
      ) : (
        <>
          <form
            className="flex max-w-xs gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              add()
            }}
          >
            <Input
              aria-label="要保护的端口"
              inputMode="numeric"
              placeholder="端口号，例如 5432"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              disabled={settings.isPending || update.isPending}
            />
            <Button size="sm" type="submit" disabled={settings.isPending || update.isPending}>
              添加保护
            </Button>
          </form>
          {ports.length === 0 ? (
            <p className="text-xs text-muted-foreground">尚未设置受保护端口。</p>
          ) : (
            <ul aria-label="受保护端口列表" className="flex flex-wrap gap-2">
              {ports.map((port) => (
                <li
                  key={port}
                  className="flex items-center gap-1 rounded-md border border-border bg-secondary/40 px-2 py-1 text-xs"
                >
                  <span className="font-mono">{port}</span>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    disabled={update.isPending}
                    aria-label={`取消保护端口 ${port}`}
                    onClick={() =>
                      update.mutate(
                        { protectedPorts: ports.filter((item) => item !== port) },
                        {
                          onSuccess: () => toast.success(`已取消保护端口 ${port}`),
                          onError: (error) => toast.error(error.message)
                        }
                      )
                    }
                  >
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
