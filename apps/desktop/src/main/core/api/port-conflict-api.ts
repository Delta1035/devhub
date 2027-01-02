import type { DevhubApi, DevhubEvent, PortConflict, Script } from '@devhub/shared'
import type { ScriptService } from '../scripts/script-service'

export interface PortConflictApiDeps {
  scripts: Pick<ScriptService, 'find'>
  portConflicts: (script: Pick<Script, 'ports'>) => Promise<PortConflict[]>
  emit: (event: DevhubEvent) => void
}

/**
 * Lets any client report a conflict its own pre-flight found, so the host can notify its user
 * (ADR 0040). The report is not trusted: the ids go through `scripts.find` and the ports are
 * measured again, which keeps a port that was released in the meantime silent.
 */
export function createPortConflictApi({
  scripts,
  portConflicts,
  emit
}: PortConflictApiDeps): Pick<DevhubApi, 'reportPortConflict'> {
  return {
    reportPortConflict: async (projectId, scriptId) => {
      const { project, script, behavior } = await scripts.find(projectId, scriptId)
      // A start that skips the check is never blocked, so the host must not claim it was (issue #220).
      if (!behavior.checkPorts) return
      const conflicts = await portConflicts(script)
      if (conflicts.length === 0) return
      emit({
        type: 'run-blocked',
        reason: 'port-conflict',
        projectId: project.id,
        scriptId: script.id,
        scriptName: script.name,
        conflicts
      })
    }
  }
}
