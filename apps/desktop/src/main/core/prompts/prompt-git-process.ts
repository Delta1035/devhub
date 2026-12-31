import { spawn, type ChildProcessByStdio, type SpawnOptions } from 'node:child_process'
import type { Readable } from 'node:stream'
import { StringDecoder } from 'node:string_decoder'
import { createProcessKiller } from '../process/process-killer'
import type { PromptGitResult } from './prompt-git-runner'

export type PromptGitStart = (
  file: string,
  args: string[],
  options: SpawnOptions
) => ChildProcessByStdio<null, Readable, Readable>
interface ProcessDeps {
  platform?: NodeJS.Platform
  timeoutMs?: number
  start?: PromptGitStart
  forceKill?: (pid: number) => Promise<void>
}
export interface PromptGitProcessManager {
  run(cwd: string, args: string[], env: NodeJS.ProcessEnv): Promise<PromptGitResult>
  dispose(): Promise<void>
  activePids(): number[]
}

export function createPromptGitProcessManager({
  platform = process.platform,
  timeoutMs = 60_000,
  start = (file, args, options) =>
    spawn(file, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] }),
  forceKill = createProcessKiller({ platform }).forceKill
}: ProcessDeps = {}): PromptGitProcessManager {
  let disposed = false
  const active = new Set<number>()
  return {
    activePids: () => [...active],
    run(cwd, args, env) {
      if (disposed) return Promise.reject(new Error('Git runner is closed'))
      return new Promise<PromptGitResult>((resolve, reject) => {
        const child = start('git', args, {
          cwd,
          env,
          detached: platform !== 'win32',
          windowsHide: true
        })
        const pid = child.pid
        if (pid) active.add(pid)
        const limit = 4 * 1024 * 1024
        const decoder = new StringDecoder('utf8')
        let stdout = ''
        let bytes = 0
        let overflow = false
        let timedOut = false
        const timer = setTimeout(() => {
          timedOut = true
          if (pid) void forceKill(pid).catch((error: unknown) => reject(error))
        }, timeoutMs)
        const cleanup = (): void => {
          clearTimeout(timer)
          if (pid) active.delete(pid)
        }
        child.stdout.on('data', (chunk: Buffer) => {
          bytes += chunk.length
          if (bytes > limit) overflow = true
          else stdout += decoder.write(chunk)
        })
        child.stderr.resume()
        child.once('error', () => {
          cleanup()
          reject(new Error('Unable to start Git'))
        })
        child.once('close', (code) => {
          cleanup()
          if (disposed) reject(new Error('Git runner is closed'))
          else if (timedOut) reject(new Error('Git operation timed out'))
          else if (overflow) reject(new Error('Git output exceeded the limit'))
          else if (code === null) reject(new Error('Git terminated unexpectedly'))
          else resolve({ code, stdout: stdout + decoder.end() })
        })
      })
    },
    async dispose() {
      disposed = true
      const results = await Promise.allSettled([...active].map((pid) => forceKill(pid)))
      const failure = results.find((result) => result.status === 'rejected')
      if (failure?.status === 'rejected') {
        disposed = false
        throw failure.reason
      }
    }
  }
}
