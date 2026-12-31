import { expect, it, vi } from 'vitest'
import { createListeningPortService } from './listening-port-service'
import { createPortProtectionCoordinator } from './port-protection-coordinator'

it('preflights every selected process before stopping any of them', async () => {
  const kill = vi.fn()
  const protection = createPortProtectionCoordinator(async (pid) => {
    if (pid === 78) throw new Error('受保护端口 5432')
  })
  const service = createListeningPortService({
    platform: 'linux',
    selfPid: 900,
    protection,
    kill,
    projects: {
      list: async () => [
        { id: 'p', name: 'project', path: '/p', addedAt: '2026-01-01T00:00:00.000Z' }
      ]
    },
    scripts: {
      list: async () => ({
        status: 'ok',
        warnings: [],
        scripts: [{ id: 's', name: 'server', source: 'custom', command: 'node', ports: [8080] }]
      })
    },
    runs: { list: () => [], stop: async () => undefined },
    listListeners: async () => [
      {
        port: 8080,
        address: '*',
        owners: [
          { pid: 77, name: 'one' },
          { pid: 78, name: 'two' }
        ],
        complete: true
      }
    ],
    readProcesses: async () => [
      { pid: 1, parentPid: 0, identity: 'boot:1' },
      { pid: 900, parentPid: 1, identity: 'boot:900' },
      { pid: 77, parentPid: 1, identity: 'boot:77' },
      { pid: 78, parentPid: 1, identity: 'boot:78' }
    ]
  })
  const [entry] = await service.listListeningPorts()
  await expect(
    service.stopPortProcesses([
      { snapshot: entry!.snapshot, pid: 77 },
      { snapshot: entry!.snapshot, pid: 78 }
    ])
  ).rejects.toThrow('受保护端口 5432')
  expect(kill).not.toHaveBeenCalled()
})
