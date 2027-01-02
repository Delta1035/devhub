import { spawn, type ChildProcess } from 'child_process'
import { once } from 'events'
import { afterEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createPortProtectionGuard } from './port-protection'

describe.runIf(process.platform === 'linux')('protected real sockets', () => {
  const children: ChildProcess[] = []
  afterEach(async () => {
    for (const child of children) {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = once(child, 'exit')
        child.kill('SIGKILL')
        await exited
      }
    }
    children.length = 0
  })

  it('recognizes a real UDP socket held by the selected process', async () => {
    const child = spawn(
      process.execPath,
      [
        '-e',
        `
      const socket = require('dgram').createSocket('udp4');
      socket.bind(0, '127.0.0.1', () => process.send({ port: socket.address().port }));
    `
      ],
      { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] }
    )
    children.push(child)
    const [message] = await once(child, 'message')
    const { port } = z.object({ port: z.number().int().positive() }).parse(message)
    const guard = createPortProtectionGuard({
      platform: 'linux',
      protectedPorts: async () => [port]
    })
    await expect(guard(child.pid!, false)).rejects.toThrow(`受保护端口 ${port}`)
    expect(child.exitCode).toBeNull()
  }, 20000)

  it('refuses when a real bound TCP socket cannot be attributed to a port', async () => {
    const child = spawn(
      'python3',
      [
        '-u',
        '-c',
        "import socket,time; s=socket.socket(); s.bind(('127.0.0.1',0)); print(s.getsockname()[1],flush=True); time.sleep(30)"
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    )
    children.push(child)
    const [chunk] = await once(child.stdout!, 'data')
    const port = Number(String(chunk).trim())
    expect(port).toBeGreaterThan(0)
    const guard = createPortProtectionGuard({
      platform: 'linux',
      protectedPorts: async () => [port]
    })
    await expect(guard(child.pid!, false)).rejects.toThrow(
      new RegExp(`受保护端口 ${port}|套接字归属`)
    )
    expect(child.exitCode).toBeNull()
  }, 20000)
})
