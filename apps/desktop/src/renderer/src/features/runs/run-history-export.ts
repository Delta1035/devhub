import type { RunRecord } from '@devhub/shared'

const emptyHistoryLog = '无运行日志'

/**
 * Concatenates the retained output of each run, oldest separator style kept from the
 * history export format. A run whose log was already pruned contributes nothing.
 */
export async function collectHistoryLogs(
  records: RunRecord[],
  fetchOutput: (record: RunRecord) => Promise<string | null>
): Promise<string> {
  const chunks = await Promise.all(
    records.map(async (record) => {
      const data = await fetchOutput(record)
      return data ? `=== Run #${record.runId} (${record.scriptId}) ===\n${data}\n` : null
    })
  )
  const joined = chunks.filter((chunk) => chunk !== null).join('\n')
  return joined.length > 0 ? joined : emptyHistoryLog
}

/** File name of one script's export; characters Windows rejects are dropped. */
export function historyLogFileName(projectName: string, scriptName: string | null): string {
  const safe = (value: string): string => value.replace(/[\\/:*?"<>|]/g, '_')
  return `${safe(projectName)}-${safe(scriptName ?? 'all')}-history.log`
}

export function downloadTextFile(fileName: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}
