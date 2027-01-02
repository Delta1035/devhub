import { useState } from 'react'
import { Copy, Eye, EyeOff, QrCode, Settings2, Smartphone, Wifi } from 'lucide-react'
import { remoteConnectUrl, type Project, type RemoteState } from '@devhub/shared'
import { access, shell } from '@renderer/api'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { QrCode as QrCodeImage } from '@renderer/features/settings/qr-code'
import { loopback } from '@renderer/features/settings/remote-display'
import { useRemoteState } from '@renderer/features/settings/use-remote'
import { toast } from '@renderer/lib/toast'

interface ProjectSettingsRemoteProps {
  project: Project
  /** Opens the global settings page, where remote access is configured. */
  onOpenSettings?: () => void
}

const remoteGuideUrl = 'https://delta1035.github.io/devhub/guide/remote'

const copy = async (text: string, done: string): Promise<void> => {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(done)
  } catch {
    toast.info(text)
  }
}

function statusText(state: RemoteState): string {
  if (!state.enabled) return '已关闭：不监听任何端口'
  if (state.status.state === 'error') return state.status.message
  if (state.status.state === 'listening') return `监听中：${displayAddress(state)}`
  return '正在启动…'
}

function displayAddress(state: RemoteState): string {
  const host = state.host === '0.0.0.0' ? (state.addresses[0]?.address ?? loopback) : state.host
  return host.includes(':') ? `[${host}]:${state.port}` : `${host}:${state.port}`
}

/**
 * Remote access as it is configured on this desktop (ADR 0022): the same state the global
 * settings page shows, read-only here. Access is granted per desktop by token, not per project.
 */
export function ProjectSettingsRemote({
  project,
  onOpenSettings
}: ProjectSettingsRemoteProps): React.JSX.Element {
  const remote = useRemoteState()
  const [revealed, setRevealed] = useState(false)
  const [showQr, setShowQr] = useState(false)
  const state = remote.data
  const openGuide = (): void => {
    if (shell)
      shell.openExternal(remoteGuideUrl).catch((error: Error) => toast.error(error.message))
    else window.open(remoteGuideUrl, '_blank', 'noopener')
  }

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="font-heading text-sm font-semibold text-foreground">远程管理状态</h4>
            <p className="text-xs text-muted-foreground">
              用手机上的 DevHub Android 客户端或浏览器连接这台电脑后，即可查看和控制所有项目，包括「
              {project.name}」。远程访问是整台电脑的设置，不按项目区分。
            </p>
          </div>
          <Badge
            variant="outline"
            className="gap-1 border-primary/30 bg-primary/10 text-xs text-primary"
          >
            <Wifi className="size-3" />
            {state ? (state.enabled ? '已开启' : '已关闭') : '读取中…'}
          </Badge>
        </div>

        {remote.isError ? (
          <p role="alert" className="text-xs text-destructive">
            无法读取远程访问状态：{remote.error.message}
          </p>
        ) : state ? (
          <div className="divide-y divide-border rounded-lg border border-border bg-card/60">
            <StatusRow label="状态">{statusText(state)}</StatusRow>
            <StatusRow label="访问地址">
              <code className="font-mono text-xs break-all text-foreground/90">
                {displayAddress(state)}
              </code>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void copy(`http://${displayAddress(state)}`, '已复制地址')}
                className="h-7 shrink-0 gap-1 border-border bg-secondary/60 px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <Copy className="size-3" />
                复制地址
              </Button>
            </StatusRow>
            <StatusRow label="访问令牌">
              <code className="font-mono text-[11px] break-all text-muted-foreground">
                {revealed ? state.token : '•'.repeat(24)}
              </code>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setRevealed(!revealed)}
                aria-label={revealed ? '隐藏访问令牌' : '显示访问令牌'}
                className="h-7 shrink-0 gap-1 border-border bg-secondary/60 px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                {revealed ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
                {revealed ? '隐藏' : '显示'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void copy(state.token, '访问令牌已复制')}
                className="h-7 shrink-0 gap-1 border-border bg-secondary/60 px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <Copy className="size-3" />
                复制令牌
              </Button>
            </StatusRow>
          </div>
        ) : null}

        {state && access.manage && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                void copy(
                  remoteConnectUrl(displayAddress(state), state.port, state.token),
                  '连接地址（含令牌）已复制'
                )
              }
              className="h-8 gap-1.5 border-border bg-secondary/60 text-xs text-muted-foreground hover:text-foreground"
            >
              <QrCode className="size-3.5" />
              复制连接地址
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowQr(!showQr)}
              aria-pressed={showQr}
              className="h-8 gap-1.5 border-border bg-secondary/60 text-xs text-muted-foreground hover:text-foreground"
            >
              <QrCode className="size-3.5" />
              {showQr ? '隐藏二维码' : '显示二维码'}
            </Button>
            {onOpenSettings && (
              <Button
                variant="outline"
                size="sm"
                onClick={onOpenSettings}
                className="h-8 gap-1.5 border-border bg-secondary/60 text-xs text-muted-foreground hover:text-foreground"
              >
                <Settings2 className="size-3.5" />
                打开全局设置
              </Button>
            )}
          </div>
        )}
        {showQr && state && (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-card/60 p-4">
            <QrCodeImage
              value={remoteConnectUrl(displayAddress(state), state.port, state.token)}
              label="连接二维码"
            />
            <span className="text-xs text-muted-foreground">
              二维码包含令牌，不要截图或给他人看
            </span>
          </div>
        )}
      </section>

      <section className="rounded-lg border border-border bg-card/60 p-4 flex items-start gap-3.5">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
          <Smartphone className="size-5" />
        </div>
        <div className="space-y-1 text-xs">
          <h5 className="font-semibold text-foreground">手机端扫码直连</h5>
          <p className="text-muted-foreground leading-relaxed">
            开启远程访问后，用 DevHub Android
            客户端扫码，或输入连接地址与令牌，即可在手机上查看终端输出、启动和停止脚本。
          </p>
          <button
            type="button"
            onClick={() => openGuide()}
            className="text-primary hover:underline"
          >
            查看远程访问说明
          </button>
        </div>
      </section>
    </div>
  )
}

function StatusRow({
  label,
  children
}: {
  label: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-2 p-3.5 sm:flex-row sm:items-center sm:justify-between">
      <span className="text-xs font-medium text-foreground">{label}</span>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  )
}
