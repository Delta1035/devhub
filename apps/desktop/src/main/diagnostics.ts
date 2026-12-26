import { existsSync, readdirSync, readFileSync, statSync, type Dirent } from 'node:fs'
import { join } from 'node:path'
import type { CoreRuntimeStats } from './core/devhub-core'
import type { FileLogger } from './main-logger'

export interface AbnormalExitReport {
  abnormal: boolean
  reasons: string[]
  latestMinidump: string | null
}

export interface ProcessMetricSample {
  type: string
  memory: {
    workingSetSize: number
    peakWorkingSetSize?: number
  }
}

export interface ResourceSnapshotInput {
  metrics: ProcessMetricSample[]
  memory: NodeJS.MemoryUsage
  runtime: CoreRuntimeStats
}

const defaultMetricsIntervalMs = 5 * 60 * 1000

function readJson(path: string): unknown {
  try {
    if (!existsSync(path)) return null
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

function findLatestMinidump(root: string, depth = 0): { path: string; mtimeMs: number } | null {
  if (depth > 2 || !existsSync(root)) return null
  let latest: { path: string; mtimeMs: number } | null = null
  let entries: Dirent[]
  try {
    entries = readdirSync(root, { withFileTypes: true })
  } catch {
    return null
  }
  for (const entry of entries) {
    const fullPath = join(root, entry.name)
    if (entry.isDirectory()) {
      const nested = findLatestMinidump(fullPath, depth + 1)
      if (nested && (!latest || nested.mtimeMs > latest.mtimeMs)) latest = nested
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.dmp')) {
      try {
        const mtimeMs = statSync(fullPath).mtimeMs
        if (!latest || mtimeMs > latest.mtimeMs) latest = { path: fullPath, mtimeMs }
      } catch {
        // Ignore vanished dump files.
      }
    }
  }
  return latest
}

/**
 * Checks `runs.json` and `run-history.json` before `createDevhubCore` normalizes them,
 * so a crashed/SIGKILLed previous session is surfaced in `main.log` with its latest minidump.
 */
export function detectPreviousAbnormalExit({
  userData,
  crashDumpsDir
}: {
  userData: string
  crashDumpsDir: string
}): AbnormalExitReport {
  const reasons: string[] = []
  const runsData = readJson(join(userData, 'runs.json')) as { runs?: unknown[] } | null
  if (Array.isArray(runsData?.runs) && runsData.runs.length > 0) {
    reasons.push(`runs.json has ${runsData.runs.length} leftover run(s)`)
  }
  const historyData = readJson(join(userData, 'run-history.json')) as {
    records?: Array<{ status?: unknown }>
  } | null
  const runningRecords = Array.isArray(historyData?.records)
    ? historyData.records.filter((record) => record?.status === 'running').length
    : 0
  if (runningRecords > 0) {
    reasons.push(`run-history.json has ${runningRecords} record(s) still marked running`)
  }
  const latestMinidump = findLatestMinidump(crashDumpsDir)?.path ?? null
  return {
    abnormal: reasons.length > 0,
    reasons,
    latestMinidump
  }
}

const kbToMb = (kb: number): number => Math.round((kb / 1024) * 10) / 10
const bytesToMb = (bytes: number): number => Math.round((bytes / (1024 * 1024)) * 10) / 10

export function formatResourceSnapshot({
  metrics,
  memory,
  runtime
}: ResourceSnapshotInput): string {
  const byType: Record<string, { count: number; workingSetMb: number; peakWorkingSetMb: number }> =
    {}
  for (const metric of metrics) {
    const bucket = (byType[metric.type] ??= { count: 0, workingSetMb: 0, peakWorkingSetMb: 0 })
    bucket.count += 1
    bucket.workingSetMb =
      Math.round((bucket.workingSetMb + kbToMb(metric.memory.workingSetSize)) * 10) / 10
    if (typeof metric.memory.peakWorkingSetSize === 'number') {
      bucket.peakWorkingSetMb =
        Math.round((bucket.peakWorkingSetMb + kbToMb(metric.memory.peakWorkingSetSize)) * 10) / 10
    }
  }
  return JSON.stringify({
    mainMb: {
      rss: bytesToMb(memory.rss),
      heapUsed: bytesToMb(memory.heapUsed),
      external: bytesToMb(memory.external),
      arrayBuffers: bytesToMb(memory.arrayBuffers)
    },
    processes: byType,
    runtime
  })
}

/** Prevents infinite reload loops if the renderer crashes immediately on startup. */
export function createRendererReloadGuard({
  maxReloads = 3,
  windowMs = 60_000,
  now = () => Date.now()
}: {
  maxReloads?: number
  windowMs?: number
  now?: () => number
} = {}): () => boolean {
  const timestamps: number[] = []
  return () => {
    const cutoff = now() - windowMs
    while (timestamps.length > 0 && timestamps[0]! < cutoff) timestamps.shift()
    if (timestamps.length >= maxReloads) return false
    timestamps.push(now())
    return true
  }
}

export interface DiagnosticsTarget {
  app: {
    getAppMetrics(): ProcessMetricSample[]
    on(
      event: 'render-process-gone',
      listener: (
        event: unknown,
        webContents: { isDestroyed(): boolean; reload(): void },
        details: { reason: string; exitCode: number }
      ) => void
    ): unknown
    on(
      event: 'child-process-gone',
      listener: (
        event: unknown,
        details: { type: string; reason: string; exitCode: number; name?: string }
      ) => void
    ): unknown
  }
  logger: FileLogger
  getRuntimeStats: () => CoreRuntimeStats
  isQuitting: () => boolean
  intervalMs?: number
}

export function registerProcessDiagnostics({
  app,
  logger,
  getRuntimeStats,
  isQuitting,
  intervalMs = defaultMetricsIntervalMs
}: DiagnosticsTarget): () => void {
  const allowReload = createRendererReloadGuard()

  const onUncaughtException = (error: unknown): void => {
    logger.error('[diagnostics] uncaughtException', error)
  }
  const onUnhandledRejection = (reason: unknown): void => {
    logger.error('[diagnostics] unhandledRejection', reason)
  }
  process.on('uncaughtException', onUncaughtException)
  process.on('unhandledRejection', onUnhandledRejection)

  app.on('render-process-gone', (_event, webContents, details) => {
    logger.error(
      `[diagnostics] render-process-gone reason=${details.reason} exitCode=${details.exitCode}`
    )
    if (isQuitting() || details.reason === 'clean-exit' || webContents.isDestroyed()) return
    if (allowReload()) {
      logger.warn('[diagnostics] reloading renderer after unexpected exit')
      webContents.reload()
    } else {
      logger.error('[diagnostics] skipped renderer reload after repeated crashes')
    }
  })

  app.on('child-process-gone', (_event, details) => {
    logger.error(
      `[diagnostics] child-process-gone type=${details.type} name=${details.name ?? ''} reason=${details.reason} exitCode=${details.exitCode}`
    )
  })

  const sample = (): void => {
    try {
      const line = formatResourceSnapshot({
        metrics: app.getAppMetrics(),
        memory: process.memoryUsage(),
        runtime: getRuntimeStats()
      })
      logger.info(`[metrics] ${line}`)
    } catch (error) {
      logger.warn('[metrics] failed to sample resources', error)
    }
  }
  const timer = setInterval(sample, intervalMs)
  timer.unref()

  return () => {
    clearInterval(timer)
    process.off('uncaughtException', onUncaughtException)
    process.off('unhandledRejection', onUnhandledRejection)
  }
}
