import { spawn, type ChildProcess } from 'child_process'
import { once } from 'events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { createListeningPortService } from './listening-port-service'

describe.runIf(process.platform === 'linux')('project port detection with real listeners', () => {
  const children: ChildProcess[] = []
  afterEach(async () => {
    for (const child of children) {
      if (child.exitCode === null && child.signalCode === null) {
        const done = once(child, 'exit')
        child.kill('SIGKILL')
        await done
      }
    }
    children.length = 0
  })

  it('shows an external process occupying a configured task port without stopping it', async () => {
    const child = spawn(
      process.execPath,
      [
        '-e',
        `
      require('net').createServer().listen(0, '127.0.0.1', function () {
        process.send({ port: this.address().port });
      });
    `
      ],
      { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] }
    )
    children.push(child)
    const [message] = await once(child, 'message')
    const { port } = z.object({ port: z.number().int().positive() }).parse(message)
    const stop = vi.fn(async () => undefined)
    const service = createListeningPortService({
      platform: 'linux',
      projects: {
        list: async () => [
          { id: 'p', name: '项目', path: '/project', addedAt: '2026-01-01T00:00:00.000Z' }
        ]
      },
      scripts: {
        list: async () => ({
          status: 'ok',
          warnings: [],
          scripts: [{ id: 'web', name: 'web', source: 'custom', command: 'node', ports: [port] }]
        })
      },
      runs: { list: () => [], stop }
    })
    const [entry] = await service.listListeningPorts()
    expect(entry).toMatchObject({
      port,
      addresses: ['127.0.0.1'],
      tasks: [{ scriptName: 'web' }],
      managedRuns: []
    })
    expect(entry?.owners).toContainEqual(expect.objectContaining({ pid: child.pid }))
    await expect(service.releaseListeningPort(entry!.snapshot, 'forged')).rejects.toThrow(
      '只能停止'
    )
    expect(stop).not.toHaveBeenCalled()
    expect(child.exitCode).toBeNull()
    expect(child.signalCode).toBeNull()
  }, 20_000)
})
