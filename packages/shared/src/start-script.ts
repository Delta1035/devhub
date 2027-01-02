import type { DevhubApi } from './api'
import { resolveStartBehavior, type PortConflict, type Run } from './domain'
import { describePortConflicts } from './ports'
import { startBehaviorOf } from './settings'

/** A script's port is taken; the UI offers to start it anyway. */
export class PortConflictError extends Error {
  constructor(readonly conflicts: PortConflict[]) {
    super(describePortConflicts(conflicts))
    this.name = 'PortConflictError'
  }
}

export interface StartScriptInput {
  projectId: string
  scriptId: string
  ignorePortConflicts?: boolean
}

type StartScriptApi = Pick<
  DevhubApi,
  'startScript' | 'checkScriptPorts' | 'reportPortConflict' | 'getSettings' | 'listScripts'
>

/** Reads the current policy so the UI cannot prevent the core from releasing a port. */
export async function startScriptWithPortPolicy(
  api: StartScriptApi,
  input: StartScriptInput
): Promise<Run> {
  const { projectId, scriptId, ignorePortConflicts } = input
  if (!ignorePortConflicts) {
    const [settings, detected] = await Promise.all([api.getSettings(), api.listScripts(projectId)])
    const script = detected.scripts.find((entry) => entry.id === scriptId)
    const policy = script?.portConflictPolicy ?? settings.portConflictPolicy
    // Without the check the core starts the script anyway, so the client must not block it.
    const { checkPorts } = resolveStartBehavior(startBehaviorOf(settings), detected.start)
    if (checkPorts && (policy === 'error' || script?.portsInferred)) {
      const conflicts = await api.checkScriptPorts(projectId, scriptId)
      if (conflicts.length > 0) {
        // The host owns the notification (ADR 0040), so any client can trigger it. Reporting
        // must never change what the user sees: the inline alert already carries the conflicts.
        void api.reportPortConflict(projectId, scriptId).catch(() => undefined)
        throw new PortConflictError(conflicts)
      }
    }
  }
  return api.startScript(projectId, scriptId, { ignorePortConflicts })
}
