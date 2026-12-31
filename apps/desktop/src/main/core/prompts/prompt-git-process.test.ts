import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import type { ChildProcessByStdio } from 'node:child_process'
import type { Readable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { createProcessKiller } from '../process/process-killer'
import { createPromptGitProcessManager, type PromptGitStart } from './prompt-git-process'

describe('prompt Git process lifecycle', () => {
  it.each(['win32', 'linux'] as const)(
    'kills the process tree on timeout on %s',
    async (platform) => {
      vi.useFakeTimers()
      try {
        const child = Object.assign(new EventEmitter(), {
          pid: 1234,
          stdout: new PassThrough(),
          stderr: new PassThrough()
        }) as unknown as ChildProcessByStdio<null, Readable, Readable>
        const exec = vi.fn(async () => undefined)
        const signal = vi.fn()
        const killer = createProcessKiller({
          platform,
          execFile: exec,
          kill: signal,
          listSession: async () => []
        })
        const start = vi.fn<PromptGitStart>(() => child)
        const manager = createPromptGitProcessManager({
          platform,
          timeoutMs: 10,
          start,
          forceKill: async (pid) => {
            await killer.forceKill(pid)
            child.emit('close', null)
          }
        })
        const running = manager.run('working-directory', ['status'], {})
        const result = expect(running).rejects.toThrow(/timed out/i)
        await vi.advanceTimersByTimeAsync(10)
        await result
        expect(start.mock.calls[0]?.[2].detached).toBe(platform !== 'win32')
        if (platform === 'win32')
          expect(exec).toHaveBeenCalledWith('taskkill', ['/PID', '1234', '/T', '/F'])
        else expect(signal).toHaveBeenCalledWith(-1234, 'SIGKILL')
      } finally {
        vi.useRealTimers()
      }
    }
  )

  it('terminates active work during disposal and refuses further commands', async () => {
    const child = Object.assign(new EventEmitter(), {
      pid: 1234,
      stdout: new PassThrough(),
      stderr: new PassThrough()
    }) as unknown as ChildProcessByStdio<null, Readable, Readable>
    const forceKill = vi.fn(async () => {
      child.emit('close', 0)
    })
    const manager = createPromptGitProcessManager({ start: () => child, forceKill })
    const running = manager.run('working-directory', ['status'], {})
    const rejected = expect(running).rejects.toThrow(/closed/i)
    await manager.dispose()
    await rejected
    expect(forceKill).toHaveBeenCalledWith(1234)
    await expect(manager.run('working-directory', ['status'], {})).rejects.toThrow(/closed/i)
  })

  it('reports protection failure without forgetting the still-running process', async () => {
    vi.useFakeTimers()
    try {
      const child = Object.assign(new EventEmitter(), {
        pid: 1234,
        stdout: new PassThrough(),
        stderr: new PassThrough()
      }) as unknown as ChildProcessByStdio<null, Readable, Readable>
      const forceKill = vi.fn(async () => {
        throw new Error('受保护端口 8080')
      })
      const manager = createPromptGitProcessManager({
        start: () => child,
        forceKill,
        timeoutMs: 10
      })
      const running = expect(manager.run('working-directory', ['status'], {})).rejects.toThrow(
        '受保护端口'
      )
      await vi.advanceTimersByTimeAsync(10)
      await running
      expect(manager.activePids()).toEqual([1234])
      await expect(manager.dispose()).rejects.toThrow('受保护端口')
      expect(manager.activePids()).toEqual([1234])
      child.emit('close', 0)
      await expect(manager.dispose()).resolves.toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })
})
