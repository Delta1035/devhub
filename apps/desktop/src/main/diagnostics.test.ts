import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createRendererReloadGuard,
  detectPreviousAbnormalExit,
  formatResourceSnapshot,
  registerProcessDiagnostics
} from './diagnostics'
import { createRotatingFileLogger } from './main-logger'

const dirs: string[] = []
const makeTempDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'devhub-diag-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('detectPreviousAbnormalExit', () => {
  it('reports clean when no leftover runs or running history records exist', () => {
    const userData = makeTempDir()
    const crashDumpsDir = makeTempDir()
    writeFileSync(join(userData, 'runs.json'), JSON.stringify({ version: 1, runs: [] }))
    writeFileSync(
      join(userData, 'run-history.json'),
      JSON.stringify({ version: 1, records: [{ status: 'finished' }] })
    )

    expect(detectPreviousAbnormalExit({ userData, crashDumpsDir })).toEqual({
      abnormal: false,
      reasons: [],
      latestMinidump: null
    })
  })

  it('detects leftover runs, running history records and the newest nested minidump', () => {
    const userData = makeTempDir()
    const crashDumpsDir = makeTempDir()
    const pendingDir = join(crashDumpsDir, 'pending')
    mkdirSync(pendingDir, { recursive: true })
    const older = join(crashDumpsDir, 'old.dmp')
    const newer = join(pendingDir, 'new.dmp')
    writeFileSync(older, 'old')
    writeFileSync(newer, 'new')
    utimesSync(older, new Date('2026-12-01T00:00:00Z'), new Date('2026-12-01T00:00:00Z'))
    utimesSync(newer, new Date('2026-12-20T00:00:00Z'), new Date('2026-12-20T00:00:00Z'))

    writeFileSync(join(userData, 'runs.json'), JSON.stringify({ version: 1, runs: [{ pid: 99 }] }))
    writeFileSync(
      join(userData, 'run-history.json'),
      JSON.stringify({ version: 1, records: [{ status: 'running' }, { status: 'finished' }] })
    )

    const report = detectPreviousAbnormalExit({ userData, crashDumpsDir })
    expect(report.abnormal).toBe(true)
    expect(report.reasons).toHaveLength(2)
    expect(report.latestMinidump).toBe(newer)
  })
})

describe('formatResourceSnapshot', () => {
  it('groups app metrics by process type and includes main memory and runtime stats', () => {
    const line = formatResourceSnapshot({
      metrics: [
        { type: 'Browser', memory: { workingSetSize: 102400, peakWorkingSetSize: 204800 } },
        { type: 'Tab', memory: { workingSetSize: 51200, peakWorkingSetSize: 61440 } },
        { type: 'Tab', memory: { workingSetSize: 51200, peakWorkingSetSize: 61440 } }
      ],
      memory: {
        rss: 100 * 1024 * 1024,
        heapTotal: 50 * 1024 * 1024,
        heapUsed: 30 * 1024 * 1024,
        external: 5 * 1024 * 1024,
        arrayBuffers: 2 * 1024 * 1024
      },
      runtime: { activeRuns: 2, ptyCount: 2, eventListeners: 7, sseClients: 1 }
    })

    const parsed = JSON.parse(line) as {
      mainMb: { rss: number; heapUsed: number; external: number; arrayBuffers: number }
      processes: Record<string, { count: number; workingSetMb: number; peakWorkingSetMb: number }>
      runtime: { activeRuns: number; ptyCount: number; eventListeners: number; sseClients: number }
    }
    expect(parsed.mainMb).toEqual({ rss: 100, heapUsed: 30, external: 5, arrayBuffers: 2 })
    expect(parsed.processes.Tab).toEqual({ count: 2, workingSetMb: 100, peakWorkingSetMb: 120 })
    expect(parsed.runtime).toEqual({ activeRuns: 2, ptyCount: 2, eventListeners: 7, sseClients: 1 })
  })
})

describe('createRendererReloadGuard', () => {
  it('caps reloads inside the rolling window', () => {
    let time = 1_000
    const allow = createRendererReloadGuard({ maxReloads: 2, windowMs: 10_000, now: () => time })
    expect(allow()).toBe(true)
    time += 1_000
    expect(allow()).toBe(true)
    time += 1_000
    expect(allow()).toBe(false)
    time += 12_000
    expect(allow()).toBe(true)
  })
})

describe('registerProcessDiagnostics', () => {
  it('logs renderer/child process exits, reloads renderer on crash, and samples metrics periodically', () => {
    vi.useFakeTimers()
    const logDir = makeTempDir()
    const logger = createRotatingFileLogger({ logDir })
    const emitter = new EventEmitter()
    const fakeApp = Object.assign(emitter, {
      getAppMetrics: () => [{ type: 'Browser', memory: { workingSetSize: 10240 } }]
    })
    const reload = vi.fn()
    const dispose = registerProcessDiagnostics({
      app: fakeApp,
      logger,
      isQuitting: () => false,
      getRuntimeStats: () => ({ activeRuns: 1, ptyCount: 1, eventListeners: 3, sseClients: 0 }),
      intervalMs: 5_000
    })

    emitter.emit(
      'render-process-gone',
      {},
      { isDestroyed: () => false, reload },
      { reason: 'crashed', exitCode: 139 }
    )
    emitter.emit('child-process-gone', {}, { type: 'GPU', name: '', reason: 'oom', exitCode: 137 })
    vi.advanceTimersByTime(5_000)
    dispose()

    expect(reload).toHaveBeenCalledTimes(1)
    const log = readFileSync(logger.filePath, 'utf8')
    expect(log).toContain('render-process-gone reason=crashed exitCode=139')
    expect(log).toContain('child-process-gone type=GPU name= reason=oom exitCode=137')
    expect(log).toContain('[metrics]')
    expect(log).toContain('"activeRuns":1')
    vi.useRealTimers()
  })
})
