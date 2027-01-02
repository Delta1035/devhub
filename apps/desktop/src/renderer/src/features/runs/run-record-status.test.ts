import { describe, expect, it } from 'vitest'
import type { RunRecord } from '@devhub/shared'
import {
  classifyRunRecord,
  countRunOutcomes,
  filterRunRecords,
  runDurationMs
} from './run-record-status'

const record = (overrides: Partial<RunRecord> = {}): RunRecord => ({
  runId: 'r1',
  projectId: 'p1',
  scriptId: 'npm:dev',
  command: 'pnpm dev',
  startedAt: '2026-01-02T10:00:00.000Z',
  endedAt: '2026-01-02T10:02:13.000Z',
  status: 'finished',
  exitCode: 0,
  stopped: false,
  ...overrides
})

const success = record()
const failed = record({ runId: 'r2', exitCode: 1 })
const stopped = record({ runId: 'r4', exitCode: null, stopped: true })
const interrupted = record({ runId: 'r5', exitCode: null, status: 'interrupted' })

describe('classifyRunRecord', () => {
  it('splits outcomes by exit code, letting a user stop outrank a non-zero code', () => {
    expect(classifyRunRecord(success)).toBe('success')
    expect(classifyRunRecord(failed)).toBe('failed')
    expect(classifyRunRecord(stopped)).toBe('stopped')
    expect(classifyRunRecord(interrupted)).toBe('stopped')
  })

  it('keeps reading a run that reported no exit code as a success, as before', () => {
    expect(classifyRunRecord(record({ exitCode: null, stopped: true }))).toBe('stopped')
    expect(classifyRunRecord(record({ exitCode: null }))).toBe('success')
  })
})

describe('countRunOutcomes', () => {
  it('counts every class once plus the total', () => {
    expect(countRunOutcomes([success, success, failed, stopped, interrupted])).toEqual({
      total: 5,
      success: 2,
      failed: 1,
      stopped: 2
    })
  })

  it('reports zeros for an empty history', () => {
    expect(countRunOutcomes([])).toEqual({ total: 0, success: 0, failed: 0, stopped: 0 })
  })
})

describe('filterRunRecords', () => {
  const records = [success, failed, stopped]

  it('keeps every record for "all" without copying the list', () => {
    expect(filterRunRecords(records, 'all')).toEqual(records)
  })

  it('keeps only the selected outcome', () => {
    expect(filterRunRecords(records, 'failed')).toEqual([failed])
    expect(filterRunRecords(records, 'success')).toEqual([success])
    expect(filterRunRecords(records, 'stopped')).toEqual([stopped])
  })
})

describe('runDurationMs', () => {
  it('measures the wall time between start and end', () => {
    expect(runDurationMs(success)).toBe(133_000)
  })

  it('is zero while the end time is unknown', () => {
    expect(runDurationMs(record({ endedAt: null }))).toBe(0)
  })
})
