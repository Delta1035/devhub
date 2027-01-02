import { z } from 'zod'

/** A script execution. Old records without a status are treated as finished. */
export const runRecordSchema = z.object({
  runId: z.string().min(1),
  projectId: z.string().min(1),
  scriptId: z.string().min(1),
  /** The command line it ran, which may have changed since. */
  command: z.string(),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().nullable(),
  status: z.enum(['running', 'finished', 'interrupted']).default('finished'),
  /** Null when the process was force-killed without reporting a code. */
  exitCode: z.number().int().nullable(),
  /** True when the user stopped it, as opposed to it exiting on its own. */
  stopped: z.boolean()
})
export type RunRecord = z.infer<typeof runRecordSchema>

/** How many finished runs are kept per script. */
export const runHistoryLimit = 20

/** Maximum UTF-8 bytes retained for one execution's historical output. */
export const runHistoryOutputLimit = 512 * 1024

export const runHistoryOutputSchema = z.object({
  data: z.string().max(runHistoryOutputLimit),
  truncated: z.boolean()
})
export type RunHistoryOutput = z.infer<typeof runHistoryOutputSchema>

/** Time window options for filtering persisted run history records. */
export const runHistoryRangeSchema = z.enum(['24h', '7d', '30d', 'all'])
export type RunHistoryRange = z.infer<typeof runHistoryRangeSchema>

export const runHistoryRangeMs: Record<Exclude<RunHistoryRange, 'all'>, number> = {
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000
}

export const runHistoryRangeLabels: Record<RunHistoryRange, { short: string; full: string }> = {
  '24h': { short: '24h', full: '最近 24 小时' },
  '7d': { short: '7 天', full: '最近 7 天' },
  '30d': { short: '30 天', full: '最近 30 天' },
  all: { short: '全部', full: '全部时间' }
}

/** Lower UTC epoch bound (inclusive) for a range, or null when no bound applies. */
export function runHistoryRangeCutoff(range: RunHistoryRange, now = Date.now()): number | null {
  const validated = runHistoryRangeSchema.parse(range)
  return validated === 'all' ? null : now - runHistoryRangeMs[validated]
}

/**
 * Keeps only runs whose `startedAt` falls inside the given UTC time window.
 * Comparing epoch milliseconds keeps results consistent across timezone offsets and DST.
 */
export function filterRunRecordsByRange(
  records: RunRecord[],
  range: RunHistoryRange,
  now = Date.now()
): RunRecord[] {
  const cutoff = runHistoryRangeCutoff(range, now)
  if (cutoff === null) return records
  return records.filter((record) => {
    const started = Date.parse(record.startedAt)
    return !Number.isNaN(started) && started >= cutoff
  })
}
