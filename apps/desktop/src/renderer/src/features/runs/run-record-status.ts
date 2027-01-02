import type { RunRecord } from '@devhub/shared'

export type RunOutcome = 'success' | 'failed' | 'stopped'
export type RunStatusFilter = 'all' | RunOutcome

/** A run the user stopped (or one the host lost) never counts as a failure. */
export function classifyRunRecord(record: RunRecord): RunOutcome {
  if (record.stopped || record.status === 'interrupted') return 'stopped'
  if (record.exitCode !== 0 && record.exitCode !== null) return 'failed'
  return 'success'
}

export interface RunOutcomeCounts {
  total: number
  success: number
  failed: number
  stopped: number
}

export function countRunOutcomes(records: RunRecord[]): RunOutcomeCounts {
  const counts: RunOutcomeCounts = { total: records.length, success: 0, failed: 0, stopped: 0 }
  for (const record of records) counts[classifyRunRecord(record)] += 1
  return counts
}

export function filterRunRecords(records: RunRecord[], filter: RunStatusFilter): RunRecord[] {
  if (filter === 'all') return records
  return records.filter((record) => classifyRunRecord(record) === filter)
}

/** Wall time of a finished run; a run that never reported an end has no duration. */
export function runDurationMs(record: RunRecord): number {
  if (!record.endedAt) return 0
  return Math.max(0, new Date(record.endedAt).getTime() - new Date(record.startedAt).getTime())
}
