import type { UpdateErrorPhase, UpdateStatus } from '@devhub/shared'

/** Events electron-updater emits, reduced to what the status needs. */
export type UpdaterEvent =
  | { type: 'checking' }
  | { type: 'available'; version: string }
  | { type: 'not-available' }
  | { type: 'progress'; percent: number }
  | { type: 'downloaded'; version: string }
  | {
      type: 'error'
      error: unknown
      phase?: UpdateErrorPhase
      stderr?: string
      hint?: string
    }

export interface UpdateSupport {
  isPackaged: boolean
  platform: NodeJS.Platform
  /** Set by the AppImage runtime. */
  appImage: string | undefined
  /** Written by electron-builder into the installed deb's resources. */
  packageType: string | undefined
}

export interface UpdaterLogger {
  info(message?: unknown): void
  warn(message?: unknown): void
  error(message?: unknown): void
  debug(message?: unknown): void
  clearErrors(): void
  recentErrors(): string
}

const maxBufferedErrors = 10
const maxBufferedErrorChars = 2_000
const maxErrorSummaryChars = 240

const phaseFallbackMessage: Record<UpdateErrorPhase, string> = {
  check: '检查更新失败',
  download: '下载更新失败',
  install: '安装更新失败'
}

/** electron-updater selects the matching installer for NSIS, AppImage and deb. */
export function updateSupport({
  isPackaged,
  platform,
  appImage,
  packageType
}: UpdateSupport): string | null {
  if (!isPackaged) return '开发版本不检查更新'
  if (platform === 'win32') return null
  if (platform === 'linux')
    return appImage || packageType === 'deb' ? null : '当前 Linux 安装方式不支持自动更新'
  return '当前系统不支持自动更新'
}

/**
 * Captures electron-updater's stderr logs (`spawnSyncLog` logs pkexec stderr via `logger.error`)
 * while forwarding logs to the host sink so they also reach main-process logs.
 */
export function createUpdaterLogger(
  sink: Pick<Console, 'info' | 'warn' | 'error'> = console
): UpdaterLogger {
  const recent: string[] = []
  const format = (message: unknown): string => {
    if (message instanceof Error) return message.message
    if (typeof message === 'string') return message
    try {
      return JSON.stringify(message)
    } catch {
      return String(message)
    }
  }
  const recordError = (text: string): void => {
    const trimmed = text.trim()
    if (!trimmed) return
    recent.push(trimmed.slice(0, maxBufferedErrorChars))
    while (recent.length > maxBufferedErrors) recent.shift()
  }

  return {
    info(message) {
      sink.info('[updater]', format(message))
    },
    warn(message) {
      sink.warn('[updater]', format(message))
    },
    error(message) {
      const text = format(message)
      recordError(text)
      sink.error('[updater]', text)
    },
    debug() {
      // Verbose download/blockmap traces stay out of normal logs.
    },
    clearErrors() {
      recent.length = 0
    },
    recentErrors() {
      return recent.join('\n')
    }
  }
}

export function inferUpdateErrorPhase(current: UpdateStatus): UpdateErrorPhase {
  if (current.state === 'downloading') return 'download'
  if (current.state === 'downloaded') return 'install'
  if (current.state === 'error' && current.phase) return current.phase
  return 'check'
}

export function installFailureHint(options: {
  platform: NodeJS.Platform
  packageType: string | undefined
  version?: string
}): string | undefined {
  if (options.platform !== 'linux' || options.packageType !== 'deb') return undefined
  const file = options.version ? `devhub_${options.version}_amd64.deb` : '*.deb'
  return `可尝试重新安装，或在终端手动执行：sudo dpkg -i ~/.cache/@devhubdesktop-updater/pending/${file}`
}

export function nextUpdateStatus(
  current: UpdateStatus,
  event: UpdaterEvent,
  now: () => Date = () => new Date()
): UpdateStatus {
  switch (event.type) {
    case 'checking':
      // A periodic check must not hide an update that is already downloading or ready.
      return current.state === 'downloading' || current.state === 'downloaded'
        ? current
        : { state: 'checking' }
    case 'available':
      return current.state === 'downloaded' && current.version === event.version
        ? current
        : { state: 'available', version: event.version }
    case 'not-available':
      return { state: 'up-to-date', checkedAt: now().toISOString() }
    case 'progress': {
      const version = ('version' in current && current.version) || ''
      return { state: 'downloading', version, percent: Math.round(event.percent) }
    }
    case 'downloaded':
      return { state: 'downloaded', version: event.version }
    case 'error': {
      const phase = event.phase ?? inferUpdateErrorPhase(current)
      const version =
        phase === 'install' && 'version' in current && current.version ? current.version : undefined
      return {
        state: 'error',
        phase,
        message: describeUpdateError(event.error, { phase, stderr: event.stderr }),
        ...(event.hint ? { hint: event.hint } : {}),
        ...(version ? { version } : {})
      }
    }
  }
}

function summarizeStderr(stderr: string | undefined, firstLine: string): string | null {
  if (!stderr) return null
  const summary = stderr
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 && line !== firstLine && !/^Command .+ exited with code \d+/i.test(line)
    )
    .join(' | ')
  if (!summary) return null
  return summary.slice(0, maxErrorSummaryChars)
}

/** Short, user-facing reasons for the common failures; electron-updater's own are verbose. */
export function describeUpdateError(
  error: unknown,
  options: { phase?: UpdateErrorPhase; stderr?: string } = {}
): string {
  const phase = options.phase ?? 'check'
  const text = error instanceof Error ? error.message : String(error)
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|net::ERR_/i.test(text)) return '无法连接 GitHub，请检查网络'
  if (/latest(-linux)?\.yml|404/i.test(text)) return '最新发布中没有更新信息（latest.yml）'
  const firstLine = text.split(/\r?\n/)[0]?.trim() || phaseFallbackMessage[phase]
  if (/Command .+ exited with code \d+/i.test(firstLine)) {
    const stderrSummary = summarizeStderr(options.stderr, firstLine)
    if (stderrSummary) {
      return `${firstLine}（${stderrSummary}）`.slice(0, maxErrorSummaryChars + 64)
    }
  }
  return firstLine.slice(0, 200)
}
