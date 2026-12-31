import type { SettingsService } from '../settings/settings-service'
import { createProcessKiller, type ProcessKiller } from '../process/process-killer'
import { createPortProtectionGuard } from './port-protection'
import {
  createPortProtectionCoordinator,
  protectProcessKiller,
  type PortProtectionCoordinator
} from './port-protection-coordinator'

export function createPortProtectionSetup(
  platform: NodeJS.Platform,
  settings: Pick<SettingsService, 'get'>
): {
  protection: PortProtectionCoordinator
  killer: ProcessKiller
} {
  const protection = createPortProtectionCoordinator(
    createPortProtectionGuard({
      platform,
      protectedPorts: async () => (await settings.get()).protectedPorts
    })
  )
  const killer = protectProcessKiller(
    createProcessKiller({
      platform,
      beforeSignal: (pid) => protection.check(pid, true)
    }),
    protection
  )
  return { protection, killer }
}
