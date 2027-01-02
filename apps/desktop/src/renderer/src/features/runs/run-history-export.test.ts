import { describe, expect, it } from 'vitest'
import type { RunRecord } from '@devhub/shared'
import { collectHistoryLogs, historyLogFileName } from './run-history-export'

const record = (overrides: Partial<RunRecord> = {}): RunRecord => ({
  runId: 'run-1',
  projectId: 'p1',
  scriptId: 'npm:dev',
  command: 'pnpm dev',
  startedAt: '2026-01-02T10:00:00.000Z',
  endedAt: '2026-01-02T10:00:05.000Z',
  status: 'finished',
  exitCode: 0,
  stopped: false,
  ...overrides
})

describe('collectHistoryLogs', () => {
  it('labels every run and keeps the requested order', async () => {
    const records = [record(), record({ runId: 'run-2', scriptId: 'npm:test' })]
    const logs = new Map([
      ['run-1', 'first line'],
      ['run-2', 'second line']
    ])

    await expect(collectHistoryLogs(records, async (r) => logs.get(r.runId) ?? null)).resolves.toBe(
      '=== Run #run-1 (npm:dev) ===\nfirst line\n\n=== Run #run-2 (npm:test) ===\nsecond line\n'
    )
  })

  it('skips runs whose output was already pruned', async () => {
    const records = [record(), record({ runId: 'run-2' })]
    await expect(
      collectHistoryLogs(records, async (r) => (r.runId === 'run-1' ? 'kept' : null))
    ).resolves.toBe('=== Run #run-1 (npm:dev) ===\nkept\n')
  })

  it('says so when there is nothing to export', async () => {
    await expect(collectHistoryLogs([record()], async () => null)).resolves.toBe('无运行日志')
    await expect(collectHistoryLogs([], async () => 'unused')).resolves.toBe('无运行日志')
  })
})

describe('historyLogFileName', () => {
  it('drops characters Windows rejects in a file name', () => {
    expect(historyLogFileName('web:app', 'dev <mock>')).toBe('web_app-dev _mock_-history.log')
  })

  it('falls back to "all" without a script', () => {
    expect(historyLogFileName('devhub', null)).toBe('devhub-all-history.log')
  })
})
