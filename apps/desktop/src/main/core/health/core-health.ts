import type { EventBus } from '../events/event-bus'
import type { RunManager } from '../process/run-manager'
import type { ScriptService } from '../scripts/script-service'
import { checkLocalPort } from '../net/local-port'
import { checkLocalHttp } from '../net/http-check'
import { createHealthMonitor, type HealthMonitor } from './health-monitor'
import { healthTargetOf } from './health-target'
import { createOutputChecker } from './output-checker'

export function createCoreHealth(
  events: EventBus,
  runs: RunManager,
  scripts: ScriptService
): HealthMonitor {
  return createHealthMonitor({
    subscribe: (listener) => events.subscribe(listener),
    resolveTarget: async (run) =>
      healthTargetOf((await scripts.find(run.projectId, run.scriptId)).script),
    checkers: {
      checkPort: checkLocalPort,
      checkHttp: (port, path) => checkLocalHttp(port, path),
      checkAlive: async (runId) =>
        runs.list().some((run) => run.id === runId && run.status === 'running'),
      checkOutput: createOutputChecker(runs)
    },
    emit: (event) => events.emit(event)
  })
}
