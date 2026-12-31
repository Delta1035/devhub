import { expect, it, vi } from 'vitest'
import type { PortExecFile, PortProcess } from './port-processes'
import type { ListenerRow } from './port-inventory'
import { createListeningPortService } from './listening-port-service'

it('uses the Windows process-tree command for a selected external listener', async () => {
  let rows: ListenerRow[] = [
    { port: 8080, address: '127.0.0.1', owners: [{ pid: 77, name: 'node.exe' }], complete: false }
  ]
  const processes = new Map<number, PortProcess>([
    [900, { pid: 900, parentPid: 0, identity: '638000000000000001', name: 'DevHub.exe' }],
    [77, { pid: 77, parentPid: 0, identity: '638000000000000002', name: 'node.exe' }]
  ])
  const execFile = vi.fn<PortExecFile>(async (file, args) => {
    if (file !== 'taskkill' || args[1] !== '77') throw new Error('unexpected command')
    processes.delete(77)
    rows = []
    return { stdout: '' }
  })
  const service = createListeningPortService({
    platform: 'win32',
    selfPid: 900,
    projects: {
      list: async () => [
        { id: 'p', name: 'project', path: 'C:\\project', addedAt: '2026-01-01T00:00:00.000Z' }
      ]
    },
    scripts: {
      list: async () => ({
        status: 'ok',
        warnings: [],
        scripts: [{ id: 'web', name: 'web', source: 'custom', command: 'node', ports: [8080] }]
      })
    },
    runs: { list: () => [], stop: async () => undefined },
    listListeners: async () => rows,
    readProcesses: async () => [...processes.values()],
    graceMs: () => 0,
    execFile
  })
  const [port] = await service.listListeningPorts()
  expect(port?.owners[0]).toMatchObject({ pid: 77, canStop: true })
  await expect(service.stopPortProcesses([{ snapshot: port!.snapshot, pid: 77 }])).resolves.toEqual(
    {
      processes: [{ pid: 77, status: 'stopped' }],
      ports: [{ port: 8080, state: 'free' }]
    }
  )
  expect(execFile).toHaveBeenCalledWith('taskkill', ['/PID', '77', '/T'])
})
