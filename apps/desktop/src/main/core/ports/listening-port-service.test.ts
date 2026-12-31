import { describe, expect, it, vi } from 'vitest'
import type { Project, Run } from '@devhub/shared'
import type { ListenerRow } from './port-inventory'
import { createListeningPortService } from './listening-port-service'
import type { PortProcess } from './port-processes'

const project: Project = {
  id: 'p1',
  name: '项目 A',
  path: '/project',
  addedAt: '2026-01-01T00:00:00.000Z'
}
const managed: Run = {
  id: 'r1',
  projectId: 'p1',
  kind: 'script',
  scriptId: 'web',
  title: 'web',
  command: 'node server',
  status: 'running',
  pid: 41,
  exitCode: null,
  stopped: false,
  startedAt: '2026-01-01T00:00:00.000Z'
}

function fixture() {
  let rows: ListenerRow[] = [
    { port: 8080, address: '127.0.0.1', owners: [{ pid: 42, name: 'node' }], complete: false },
    { port: 9090, address: '0.0.0.0', owners: [{ pid: 77, name: 'other' }], complete: true }
  ]
  let active: Run[] = [managed]
  const processes = new Map<number, PortProcess>([
    [1, { pid: 1, parentPid: 0, identity: 'boot:1' }],
    [900, { pid: 900, parentPid: 1, identity: 'boot:900' }],
    [41, { pid: 41, parentPid: 1, identity: 'boot:41' }],
    [42, { pid: 42, parentPid: 41, identity: 'boot:42' }],
    [77, { pid: 77, parentPid: 1, identity: 'boot:77' }]
  ])
  const stop = vi.fn(async (id: unknown) => {
    if (id !== 'r1') throw new Error('unknown run')
    active = []
    processes.delete(41)
    processes.delete(42)
    rows = rows
      .map((row) => ({ ...row, owners: row.owners.filter((owner) => owner.pid !== 42) }))
      .filter((row) => row.owners.length)
  })
  const kill = vi.fn((pid: number) => {
    processes.delete(pid)
    rows = rows
      .map((row) => ({ ...row, owners: row.owners.filter((owner) => owner.pid !== pid) }))
      .filter((row) => row.owners.length)
  })
  const list = vi.fn(async () => ({
    status: 'ok' as const,
    warnings: [],
    scripts: [
      { id: 'web', name: 'web', source: 'custom' as const, command: 'node server', ports: [8080] }
    ]
  }))
  const service = createListeningPortService({
    platform: 'linux',
    selfPid: 900,
    projects: { list: async () => [project] },
    scripts: { list },
    runs: { list: () => active, stop },
    listListeners: async () => rows,
    readProcesses: async () => [...processes.values()],
    kill,
    graceMs: () => 0
  })
  return {
    service,
    processes,
    stop,
    kill,
    list,
    setRows: (value: ListenerRow[]) => {
      rows = value
    },
    setRuns: (value: Run[]) => {
      active = value
    }
  }
}

describe('project task ports', () => {
  it('only lists occupied ports declared by projects, and matches a managed descendant despite unrelated hidden processes', async () => {
    const state = fixture()
    const entries = await state.service.listListeningPorts()
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      port: 8080,
      tasks: [{ projectName: '项目 A', scriptName: 'web' }],
      managedRuns: [{ runId: 'r1', pid: 41 }]
    })
    await expect(state.service.releaseListeningPort(entries[0]!.snapshot, 'r1')).resolves.toEqual({
      stillInUse: false
    })
    expect(state.stop).toHaveBeenCalledExactlyOnceWith('r1')
  })
  it('requires the process-selection API for an external listener', async () => {
    const state = fixture()
    state.setRows([
      { port: 8080, address: '*', owners: [{ pid: 77, name: 'external' }], complete: true }
    ])
    const [entry] = await state.service.listListeningPorts()
    expect(entry?.managedRuns).toEqual([])
    await expect(state.service.releaseListeningPort(entry!.snapshot, 'r1')).rejects.toThrow(
      '只能停止'
    )
    expect(state.stop).not.toHaveBeenCalled()
  })

  it('stops only the selected external listener and reports that the port remains occupied', async () => {
    const state = fixture()
    state.processes.set(78, { pid: 78, parentPid: 1, identity: 'boot:78' })
    state.setRows([
      {
        port: 8080,
        address: '*',
        owners: [
          { pid: 77, name: 'external' },
          { pid: 78, name: 'other' }
        ],
        complete: false
      }
    ])
    const [entry] = await state.service.listListeningPorts()
    expect(entry?.owners).toEqual([
      { pid: 77, name: 'external', canStop: true },
      { pid: 78, name: 'other', canStop: true }
    ])
    await expect(
      state.service.stopPortProcesses([{ snapshot: entry!.snapshot, pid: 77 }])
    ).resolves.toEqual({
      processes: [{ pid: 77, status: 'stopped' }],
      ports: [{ port: 8080, state: 'occupied' }]
    })
    expect(state.kill).toHaveBeenCalledWith(77, 'SIGTERM')
    expect(state.processes.has(78)).toBe(true)
  })

  it('stops multiple selected processes without touching an unselected one', async () => {
    const state = fixture()
    state.processes.set(78, { pid: 78, parentPid: 1, identity: 'boot:78' })
    state.processes.set(79, { pid: 79, parentPid: 1, identity: 'boot:79' })
    state.setRows([
      {
        port: 8080,
        address: '*',
        owners: [
          { pid: 77, name: 'one' },
          { pid: 78, name: 'two' },
          { pid: 79, name: 'keep' }
        ],
        complete: true
      }
    ])
    const [entry] = await state.service.listListeningPorts()
    const result = await state.service.stopPortProcesses([
      { snapshot: entry!.snapshot, pid: 77 },
      { snapshot: entry!.snapshot, pid: 78 }
    ])
    expect(result.processes).toEqual([
      { pid: 77, status: 'stopped' },
      { pid: 78, status: 'stopped' }
    ])
    expect(result.ports).toEqual([{ port: 8080, state: 'occupied' }])
    expect(state.processes.has(79)).toBe(true)
    expect(state.kill.mock.calls.map(([pid]) => pid)).toEqual([77, 78])
  })

  it('uses normal stop for a selected managed listener', async () => {
    const state = fixture()
    const [entry] = await state.service.listListeningPorts()
    expect(entry?.owners[0]).toMatchObject({
      pid: 42,
      canStop: true,
      managedTask: { title: 'web', pid: 41 }
    })
    await expect(
      state.service.stopPortProcesses([{ snapshot: entry!.snapshot, pid: 42 }])
    ).resolves.toEqual({
      processes: [{ pid: 42, status: 'stopped' }],
      ports: [{ port: 8080, state: 'free' }]
    })
    expect(state.stop).toHaveBeenCalledExactlyOnceWith('r1')
    expect(state.kill).not.toHaveBeenCalled()
  })

  it('rejects changed identities and protected processes before sending any signal', async () => {
    const state = fixture()
    state.setRows([
      { port: 8080, address: '*', owners: [{ pid: 77, name: 'external' }], complete: true }
    ])
    const [first] = await state.service.listListeningPorts()
    state.processes.set(77, { pid: 77, parentPid: 1, identity: 'boot:78' })
    await expect(
      state.service.stopPortProcesses([{ snapshot: first!.snapshot, pid: 77 }])
    ).rejects.toThrow('已变化')
    state.processes.set(77, { pid: 77, parentPid: 1, identity: 'boot:78', name: 'sshd' })
    const [second] = await state.service.listListeningPorts()
    expect(second?.owners[0]?.canStop).toBe(false)
    await expect(
      state.service.stopPortProcesses([{ snapshot: second!.snapshot, pid: 77 }])
    ).rejects.toThrow()
    expect(state.kill).not.toHaveBeenCalled()
  })

  it('reports partial failure and skips later processes', async () => {
    const state = fixture()
    state.processes.set(78, { pid: 78, parentPid: 1, identity: 'boot:78' })
    state.setRows([
      {
        port: 8080,
        address: '*',
        owners: [
          { pid: 77, name: 'one' },
          { pid: 78, name: 'two' }
        ],
        complete: true
      }
    ])
    state.kill.mockImplementationOnce(() => {
      throw Object.assign(new Error('EPERM'), { code: 'EPERM' })
    })
    const [entry] = await state.service.listListeningPorts()
    const result = await state.service.stopPortProcesses([
      { snapshot: entry!.snapshot, pid: 77 },
      { snapshot: entry!.snapshot, pid: 78 }
    ])
    expect(result.processes).toMatchObject([
      { pid: 77, status: 'failed', message: expect.stringContaining('权限不足') },
      { pid: 78, status: 'skipped' }
    ])
    expect(state.processes.has(78)).toBe(true)
  })

  it('reports an already completed stop when a later selected process fails', async () => {
    const state = fixture()
    state.processes.set(78, { pid: 78, parentPid: 1, identity: 'boot:78' })
    state.processes.set(79, { pid: 79, parentPid: 1, identity: 'boot:79' })
    state.setRows([
      {
        port: 8080,
        address: '*',
        owners: [
          { pid: 77, name: 'one' },
          { pid: 78, name: 'two' },
          { pid: 79, name: 'three' }
        ],
        complete: true
      }
    ])
    const originalKill = state.kill.getMockImplementation()!
    state.kill.mockImplementation((pid) => {
      if (pid === 78) throw Object.assign(new Error('EPERM'), { code: 'EPERM' })
      originalKill(pid)
    })
    const [entry] = await state.service.listListeningPorts()
    const result = await state.service.stopPortProcesses(
      [77, 78, 79].map((pid) => ({ snapshot: entry!.snapshot, pid }))
    )
    expect(result.processes).toMatchObject([
      { pid: 77, status: 'stopped' },
      { pid: 78, status: 'failed' },
      { pid: 79, status: 'skipped' }
    ])
    expect(result.ports).toEqual([{ port: 8080, state: 'occupied' }])
    expect(state.processes.has(77)).toBe(false)
    expect(state.processes.has(79)).toBe(true)
  })

  it('rejects a forged selection or a listener that disappeared', async () => {
    const state = fixture()
    state.setRows([
      { port: 8080, address: '*', owners: [{ pid: 77, name: 'external' }], complete: true }
    ])
    const [first] = await state.service.listListeningPorts()
    await expect(
      state.service.stopPortProcesses([{ snapshot: first!.snapshot, pid: 42 }])
    ).rejects.toThrow()
    const [second] = await state.service.listListeningPorts()
    state.setRows([])
    await expect(
      state.service.stopPortProcesses([{ snapshot: second!.snapshot, pid: 77 }])
    ).rejects.toThrow('已变化')
    expect(state.kill).not.toHaveBeenCalled()
  })
  it('stops only the managed run and reports when another listener remains', async () => {
    const state = fixture()
    state.setRows([
      { port: 8080, address: '127.0.0.1', owners: [{ pid: 42, name: 'node' }], complete: true },
      { port: 8080, address: '[::]', owners: [{ pid: 77, name: 'external' }], complete: false }
    ])
    const [entry] = await state.service.listListeningPorts()
    await expect(state.service.releaseListeningPort(entry!.snapshot, 'r1')).resolves.toEqual({
      stillInUse: true
    })
    expect(state.processes.has(77)).toBe(true)
    expect(state.stop).toHaveBeenCalledExactlyOnceWith('r1')
  })
  it('refuses a reused PID or a listener that changed after listing', async () => {
    const state = fixture()
    const [entry] = await state.service.listListeningPorts()
    state.processes.set(42, { pid: 42, parentPid: 41, identity: 'boot:43' })
    await expect(state.service.releaseListeningPort(entry!.snapshot, 'r1')).rejects.toThrow(
      '已变化'
    )
    expect(state.stop).not.toHaveBeenCalled()
  })

  it('does not attribute an older process to a newly reused parent PID', async () => {
    const state = fixture()
    state.processes.set(42, { pid: 42, parentPid: 41, identity: 'boot:40' })
    const [entry] = await state.service.listListeningPorts()
    expect(entry?.managedRuns).toEqual([])
    await expect(state.service.releaseListeningPort(entry!.snapshot, 'r1')).rejects.toThrow(
      '只能停止'
    )
    expect(state.stop).not.toHaveBeenCalled()
  })

  it('matches Windows-style creation timestamps for a managed descendant', async () => {
    const state = fixture()
    state.processes.set(41, { pid: 41, parentPid: 1, identity: '638000000000000000' })
    state.processes.set(42, { pid: 42, parentPid: 41, identity: '638000000000000001' })
    const [entry] = await state.service.listListeningPorts()
    expect(entry?.managedRuns).toEqual([{ runId: 'r1', title: 'web', pid: 41 }])
  })
  it('rejects forged, stale or stopped run identifiers', async () => {
    const state = fixture()
    const [entry] = await state.service.listListeningPorts()
    await expect(state.service.releaseListeningPort(entry!.snapshot, 'forged')).rejects.toThrow(
      '只能停止'
    )
    const [next] = await state.service.listListeningPorts()
    state.setRuns([])
    await expect(state.service.releaseListeningPort(next!.snapshot, 'r1')).rejects.toThrow('已变化')
    expect(state.stop).not.toHaveBeenCalled()
  })
  it('preserves query failures and refuses protected descendants', async () => {
    const state = fixture()
    state.list.mockRejectedValueOnce(new Error('scan failed'))
    await expect(state.service.listListeningPorts()).rejects.toThrow('scan failed')
    const [entry] = await state.service.listListeningPorts()
    state.processes.set(43, { pid: 43, parentPid: 41, identity: 'boot:43', name: 'sshd' })
    await expect(state.service.releaseListeningPort(entry!.snapshot, 'r1')).rejects.toThrow(
      '受保护'
    )
    expect(state.stop).not.toHaveBeenCalled()
  })

  it('reports a failed stop and permits a retry after refreshing the snapshot', async () => {
    const state = fixture()
    state.stop.mockRejectedValueOnce(new Error('permission denied'))
    const [first] = await state.service.listListeningPorts()
    await expect(state.service.releaseListeningPort(first!.snapshot, 'r1')).rejects.toThrow(
      'permission denied'
    )
    await expect(state.service.releaseListeningPort(first!.snapshot, 'r1')).rejects.toThrow(
      '快照已失效'
    )
    const [retry] = await state.service.listListeningPorts()
    await expect(state.service.releaseListeningPort(retry!.snapshot, 'r1')).resolves.toEqual({
      stillInUse: false
    })
    expect(state.stop).toHaveBeenCalledTimes(2)
  })
})
