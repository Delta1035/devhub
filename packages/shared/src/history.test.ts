import { describe, expect, it } from 'vitest'
import {
  filterRunRecordsByRange,
  runHistoryOutputLimit,
  runHistoryOutputSchema,
  runHistoryRangeCutoff,
  runHistoryRangeSchema,
  runRecordSchema
} from './history'

const legacy = {
  runId: 'r',
  projectId: 'p',
  scriptId: 'npm:dev',
  command: 'npm run dev',
  startedAt: '2026-10-03T10:00:00.000Z',
  endedAt: '2026-10-03T10:01:00.000Z',
  exitCode: 0,
  stopped: false
}

describe('history contracts', () => {
  it('reads existing history as finished without discarding its result', () => {
    expect(runRecordSchema.parse(legacy)).toEqual({ ...legacy, status: 'finished' })
  })
  it('supports interrupted records with unknown end time and code', () => {
    expect(
      runRecordSchema.parse({ ...legacy, status: 'interrupted', endedAt: null, exitCode: null })
    ).toMatchObject({ status: 'interrupted', endedAt: null, exitCode: null })
    expect(runRecordSchema.safeParse({ ...legacy, status: 'invalid' }).success).toBe(false)
  })
  it('bounds historical output and requires truncation information', () => {
    expect(runHistoryOutputSchema.safeParse({ data: '', truncated: false }).success).toBe(true)
    expect(
      runHistoryOutputSchema.safeParse({
        data: 'x'.repeat(runHistoryOutputLimit + 1),
        truncated: true
      }).success
    ).toBe(false)
    expect(runHistoryOutputSchema.safeParse({ data: 'x' }).success).toBe(false)
  })
})

describe('filterRunRecordsByRange', () => {
  const now = Date.parse('2027-01-10T12:00:00.000Z')
  const make = (runId: string, startedAt: string) => ({
    ...legacy,
    runId,
    startedAt,
    endedAt: null,
    status: 'finished' as const
  })

  it('validates allowed ranges and returns null cutoff for all', () => {
    expect(runHistoryRangeSchema.safeParse('7d').success).toBe(true)
    expect(runHistoryRangeSchema.safeParse('90d').success).toBe(false)
    expect(runHistoryRangeCutoff('all', now)).toBeNull()
    expect(runHistoryRangeCutoff('24h', now)).toBe(Date.parse('2027-01-09T12:00:00.000Z'))
  })

  it('filters records inclusively across 24h, 7d, 30d and all', () => {
    const records = [
      make('exact-24h', '2027-01-09T12:00:00.000Z'),
      make('older-24h', '2027-01-09T11:59:59.999Z'),
      make('within-7d', '2027-01-04T00:00:00.000Z'),
      make('within-30d', '2026-12-15T00:00:00.000Z'),
      make('older-30d', '2026-12-01T00:00:00.000Z')
    ]
    expect(filterRunRecordsByRange(records, '24h', now).map((r) => r.runId)).toEqual(['exact-24h'])
    expect(filterRunRecordsByRange(records, '7d', now).map((r) => r.runId)).toEqual([
      'exact-24h',
      'older-24h',
      'within-7d'
    ])
    expect(filterRunRecordsByRange(records, '30d', now).map((r) => r.runId)).toEqual([
      'exact-24h',
      'older-24h',
      'within-7d',
      'within-30d'
    ])
    expect(filterRunRecordsByRange(records, 'all', now).map((r) => r.runId)).toHaveLength(5)
  })

  it('compares instants accurately across timezone offsets and excludes invalid timestamps', () => {
    const records = [
      // 2027-01-09T20:00:00+08:00 === 2027-01-09T12:00:00Z (exact cutoff)
      make('plus8-exact', '2027-01-09T20:00:00+08:00'),
      // 2027-01-09T06:59:59-05:00 === 2027-01-09T11:59:59Z (1s before cutoff)
      make('minus5-old', '2027-01-09T06:59:59-05:00'),
      make('bad-time', 'not-a-date')
    ]
    expect(filterRunRecordsByRange(records, '24h', now).map((r) => r.runId)).toEqual([
      'plus8-exact'
    ])
  })
})
