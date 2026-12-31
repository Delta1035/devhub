import type { RunManager } from '../process/run-manager'

export function createOutputChecker(
  runs: Pick<RunManager, 'output'>
): (runId: string, pattern: string, regex?: boolean) => Promise<boolean> {
  return async (runId, pattern, regex) => {
    try {
      const text = runs.output(runId).data
      return regex ? new RegExp(pattern).test(text) : text.includes(pattern)
    } catch {
      return false
    }
  }
}
