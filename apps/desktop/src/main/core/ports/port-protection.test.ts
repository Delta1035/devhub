import { join } from 'path'
import { describe, expect, it, vi } from 'vitest'
import { createPortProtectionGuard } from './port-protection'
import type { PortProcess } from './port-processes'

const processRows: PortProcess[] = [
  { pid: 10, parentPid: 1, identity: 'boot:1', sessionId: 10 },
  { pid: 11, parentPid: 10, identity: 'boot:2', sessionId: 10 },
  { pid: 12, parentPid: 1, identity: 'boot:3', sessionId: 10 },
  { pid: 20, parentPid: 1, identity: 'boot:4', sessionId: 20 }
]
const ss = 'LISTEN 0 128 127.0.0.1:8080 0.0.0.0:* ino:456 sk:1\n'
const readableProc = async (): Promise<string> => '1 2 0:1 / /proc rw - proc proc rw'

describe('protected port guard', () => {
  it('does no system work when protection is empty', async () => {
    const readProcesses = vi.fn(async () => processRows)
    await createPortProtectionGuard({
      platform: 'linux',
      readFile: readableProc,
      protectedPorts: async () => [],
      readProcesses
    })(10, true)
    expect(readProcesses).not.toHaveBeenCalled()
  })
  it.each([11, 12])('blocks a protected socket held by session member PID %i', async (holder) => {
    const guard = createPortProtectionGuard({
      platform: 'linux',
      readFile: readableProc,
      protectedPorts: async () => [8080],
      readProcesses: async () => processRows,
      execFile: async () => ({ stdout: ss }),
      readdir: async (path) => (path === join('/proc', String(holder), 'fd') ? ['3'] : []),
      readlink: async (path) =>
        path.replace(/\\/g, '/').endsWith('/ns/net') ? 'net:[1]' : 'socket:[456]'
    })
    await expect(guard(10, true)).rejects.toThrow('受保护端口 8080')
  })
  it('allows an unrelated process tree when the protected listener is elsewhere', async () => {
    const guard = createPortProtectionGuard({
      platform: 'linux',
      readFile: readableProc,
      protectedPorts: async () => [8080],
      readProcesses: async () => processRows,
      execFile: async () => ({
        stdout: `${ss}LISTEN 0 128 127.0.0.1:9999 0.0.0.0:* ino:999 sk:2\n`
      }),
      readdir: async () => ['3'],
      readlink: async () => 'socket:[999]'
    })
    await expect(guard(10, true)).resolves.toBeUndefined()
  })
  it('refuses an unidentified socket that may originate in another network namespace', async () => {
    const guard = createPortProtectionGuard({
      platform: 'linux',
      readFile: readableProc,
      protectedPorts: async () => [8080],
      readProcesses: async () => processRows,
      execFile: async () => ({ stdout: ss }),
      readdir: async () => ['3'],
      readlink: async (path) =>
        path.replace(/\\/g, '/').endsWith('/ns/net') ? 'net:[1]' : 'socket:[999]'
    })
    await expect(guard(10, true)).rejects.toThrow('无法核验 PID 10 的套接字归属')
  })
  it('blocks a protected UDP socket held by the selected process', async () => {
    const guard = createPortProtectionGuard({
      platform: 'linux',
      readFile: readableProc,
      protectedPorts: async () => [5353],
      readProcesses: async () => processRows,
      execFile: async (_file, args) => ({
        stdout: args[0] === '-uanpeH' ? 'UNCONN 0 0 127.0.0.1:5353 0.0.0.0:* ino:789\n' : ''
      }),
      readdir: async () => ['3'],
      readlink: async () => 'socket:[789]'
    })
    await expect(guard(10, true)).rejects.toThrow('受保护端口 5353')
  })

  it('refuses when a target process is in a different network namespace', async () => {
    const guard = createPortProtectionGuard({
      platform: 'linux',
      readFile: readableProc,
      protectedPorts: async () => [8080],
      readProcesses: async () => processRows,
      readlink: async (path) => (path === '/proc/self/ns/net' ? 'net:[1]' : 'net:[2]')
    })
    await expect(guard(10, true)).rejects.toThrow('不同网络命名空间')
  })
  it('refuses when procfs hides process information', async () => {
    const guard = createPortProtectionGuard({
      platform: 'linux',
      protectedPorts: async () => [8080],
      readProcesses: async () => processRows,
      readFile: async () => '1 2 0:1 / /proc rw - proc proc rw,hidepid=2'
    })
    await expect(guard(10, true)).rejects.toThrow('无法查看全部目标进程')
  })
  it('refuses if a target PID changes identity during the check', async () => {
    const readProcesses = vi
      .fn()
      .mockResolvedValueOnce(processRows)
      .mockResolvedValueOnce(
        processRows.map((row) => (row.pid === 11 ? { ...row, identity: 'boot:999' } : row))
      )
    const guard = createPortProtectionGuard({
      platform: 'linux',
      readFile: readableProc,
      protectedPorts: async () => [8080],
      readProcesses,
      readlink: async () => 'net:[1]',
      readdir: async () => [],
      execFile: async () => ({ stdout: '' })
    })
    await expect(guard(10, true)).rejects.toThrow('已变化')
  })
  it('refuses when a process enters the target tree during the check', async () => {
    const readProcesses = vi
      .fn()
      .mockResolvedValueOnce(processRows)
      .mockResolvedValueOnce([
        ...processRows,
        { pid: 13, parentPid: 10, identity: 'boot:5', sessionId: 10 }
      ])
    const guard = createPortProtectionGuard({
      platform: 'linux',
      readFile: readableProc,
      protectedPorts: async () => [8080],
      readProcesses,
      readlink: async () => 'net:[1]',
      readdir: async () => [],
      execFile: async () => ({ stdout: '' })
    })
    await expect(guard(10, true)).rejects.toThrow('进程树已变化')
  })
  it('refuses when a target handle cannot be inspected or protected inode is unavailable', async () => {
    const common = {
      platform: 'linux' as const,
      readFile: readableProc,
      protectedPorts: async () => [8080],
      readProcesses: async () => processRows,
      readlink: async () => 'net:[1]'
    }
    await expect(
      createPortProtectionGuard({
        ...common,
        execFile: async () => ({ stdout: ss }),
        readdir: async () => {
          throw Object.assign(new Error('denied'), { code: 'EACCES' })
        }
      })(10, true)
    ).rejects.toThrow('无法读取')
    await expect(
      createPortProtectionGuard({
        ...common,
        execFile: async () => ({ stdout: 'LISTEN 0 128 *:8080 *:*\n' })
      })(10, true)
    ).rejects.toThrow('无法核验')
  })
  it('refuses on Windows when protected listeners cannot be proven safe', async () => {
    const guard = createPortProtectionGuard({
      platform: 'win32',
      protectedPorts: async () => [8080],
      readProcesses: async () => processRows,
      execFile: async () => ({ stdout: 'occupied' })
    })
    await expect(guard(10, false)).rejects.toThrow('无法确认')
  })
})
