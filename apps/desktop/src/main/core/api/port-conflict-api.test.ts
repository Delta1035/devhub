import { describe, expect, it, vi } from 'vitest'
import {
  defaultResolvedEnv,
  type DevhubEvent,
  type PortConflict,
  type Project,
  type Script
} from '@devhub/shared'
import { createPortConflictApi } from './port-conflict-api'

const project: Project = {
  id: 'p1',
  name: 'web',
  path: '/repo',
  addedAt: '2026-10-02T00:00:00.000Z'
}
const script: Script = {
  id: 'custom:web',
  name: 'web',
  source: 'custom',
  command: 'node server.js',
  ports: [8080]
}
const conflict: PortConflict = { port: 8080, pid: 4242, processName: 'node' }

function harness(conflicts: PortConflict[], checkPorts = true) {
  const events: DevhubEvent[] = []
  const find = vi.fn(async () => ({
    project,
    script,
    env: defaultResolvedEnv(),
    behavior: { checkPorts, duplicate: 'error' as const }
  }))
  const api = createPortConflictApi({
    scripts: { find },
    portConflicts: async () => conflicts,
    emit: (event) => events.push(event)
  })
  return { events, find, api }
}

describe('createPortConflictApi', () => {
  it('re-checks the ports and emits run-blocked with what is holding them', async () => {
    const { events, api } = harness([conflict])
    await expect(api.reportPortConflict('p1', script.id)).resolves.toBeUndefined()
    expect(events).toEqual([
      {
        type: 'run-blocked',
        reason: 'port-conflict',
        projectId: project.id,
        scriptId: script.id,
        scriptName: script.name,
        conflicts: [conflict]
      }
    ])
  })

  it('stays silent once the port is free, whatever the client reported', async () => {
    const { events, api } = harness([])
    await api.reportPortConflict('p1', script.id)
    expect(events).toEqual([])
  })

  it('stays silent for a report the host would have started through anyway', async () => {
    const { events, api } = harness([conflict], false)
    await api.reportPortConflict('p1', script.id)
    expect(events).toEqual([])
  })

  it('resolves the ids instead of trusting the report', async () => {
    const { find, api } = harness([conflict])
    await api.reportPortConflict('p1', 'custom:web')
    expect(find).toHaveBeenCalledWith('p1', 'custom:web')
  })
})
