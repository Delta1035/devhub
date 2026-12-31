import { spawn, type SpawnOptions } from 'child_process'
import type { ProcessKiller } from './process-killer'

export interface ProtectedCommandRunner {
  run(file: string, args: string[], options: SpawnOptions): Promise<{ stdout: string }>
  activePids(): number[]
}

/** Bounded command execution whose timeout and overflow use the protected tree killer. */
export function createProtectedCommandRunner(
  killer: Pick<ProcessKiller, 'forceKill'>,
  timeoutMs = 20_000
): ProtectedCommandRunner {
  const active = new Set<number>()
  return {
    activePids: () => [...active],
    run(file, args, options) {
      return new Promise((resolve, reject) => {
        const child = spawn(file, args, {
          ...options,
          windowsHide: true,
          detached: process.platform !== 'win32',
          stdio: ['ignore', 'pipe', 'pipe']
        })
        const pid = child.pid
        if (pid) active.add(pid)
        const chunks: Buffer[] = []
        let bytes = 0
        let finished = false
        let stopping = false
        const fail = (error: Error): void => {
          if (finished || stopping) return
          stopping = true
          clearTimeout(timer)
          void (async () => {
            try {
              if (pid) await killer.forceKill(pid)
              reject(error)
            } catch (failure) {
              reject(failure)
            } finally {
              finished = true
            }
          })()
        }
        const timer = setTimeout(() => fail(new Error('命令执行超时')), timeoutMs)
        child.stdout.on('data', (chunk: Buffer) => {
          if (finished || stopping) return
          bytes += chunk.length
          if (bytes > 4 * 1024 * 1024) fail(new Error('命令输出超过限制'))
          else chunks.push(chunk)
        })
        child.stderr.resume()
        child.once('error', (error) => {
          if (finished || stopping) return
          finished = true
          clearTimeout(timer)
          reject(error)
        })
        child.once('close', (code) => {
          if (pid) active.delete(pid)
          clearTimeout(timer)
          if (finished || stopping) return
          finished = true
          if (code === 0) resolve({ stdout: Buffer.concat(chunks).toString('utf8') })
          else reject(new Error('命令执行失败'))
        })
      })
    }
  }
}
