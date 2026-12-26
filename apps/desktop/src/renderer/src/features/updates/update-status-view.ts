import type { UpdateErrorPhase, UpdateStatus } from '@devhub/shared'

export interface UpdateStatusView {
  text: string
  hint?: string
  showDownload: boolean
  showInstall: boolean
  installLabel: string
  showCheck: boolean
  busy: boolean
}

const errorPrefix: Record<UpdateErrorPhase, string> = {
  check: '检查失败',
  download: '下载失败',
  install: '安装失败'
}

export function buildUpdateStatusView(status: UpdateStatus | null): UpdateStatusView {
  const busy = status?.state === 'checking' || status?.state === 'downloading'
  const showDownload = status?.state === 'available'
  const canRetryInstall =
    status?.state === 'error' && status.phase === 'install' && Boolean(status.version)
  const showInstall = status?.state === 'downloaded' || canRetryInstall
  const installLabel = canRetryInstall ? '重试安装' : '重启并更新'
  const showCheck = status !== null && status.state !== 'unsupported'

  switch (status?.state) {
    case undefined:
      return {
        text: '读取中…',
        showDownload,
        showInstall,
        installLabel,
        showCheck,
        busy
      }
    case 'unsupported':
      return {
        text: status.reason,
        showDownload,
        showInstall,
        installLabel,
        showCheck,
        busy
      }
    case 'idle':
      return {
        text: '尚未检查',
        showDownload,
        showInstall,
        installLabel,
        showCheck,
        busy
      }
    case 'checking':
      return {
        text: '正在检查…',
        showDownload,
        showInstall,
        installLabel,
        showCheck,
        busy
      }
    case 'up-to-date':
      return {
        text: `已是最新版本（${new Date(status.checkedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })} 检查）`,
        showDownload,
        showInstall,
        installLabel,
        showCheck,
        busy
      }
    case 'available':
      return {
        text: `有新版本 ${status.version}`,
        showDownload,
        showInstall,
        installLabel,
        showCheck,
        busy
      }
    case 'downloading':
      return {
        text: `正在下载 ${status.version}：${status.percent}%`,
        showDownload,
        showInstall,
        installLabel,
        showCheck,
        busy
      }
    case 'downloaded':
      return {
        text: `${status.version} 已下载，重启后生效`,
        showDownload,
        showInstall,
        installLabel,
        showCheck,
        busy
      }
    case 'error': {
      const prefix = errorPrefix[status.phase ?? 'check']
      return {
        text: `${prefix}：${status.message}`,
        ...(status.hint ? { hint: status.hint } : {}),
        showDownload,
        showInstall,
        installLabel,
        showCheck,
        busy
      }
    }
  }
}
