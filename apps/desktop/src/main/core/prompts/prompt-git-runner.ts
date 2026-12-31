import { randomUUID } from 'node:crypto'
import { chmod, lstat, mkdir, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promptGitEnvironment } from './prompt-git-env'
import { validatePromptGitConfig, validatePromptGitIndex } from './prompt-git-config'
import { createPromptGitProcessManager } from './prompt-git-process'

export interface PromptGitResult {
  code: number
  stdout: string
}

export interface PromptGitRunner {
  init(cwd: string): Promise<void>
  run(cwd: string, args: string[], token?: string): Promise<PromptGitResult>
  dispose?(): Promise<void>
  activePids?(): number[]
}

export function createPromptGitRunner(
  dataDir: string,
  forceKill?: (pid: number) => Promise<void>
): PromptGitRunner {
  const platform = process.platform === 'win32' ? 'win32' : 'linux'
  const hooksDir = join(dataDir, 'empty-hooks')
  const processes = createPromptGitProcessManager({ platform, forceKill })

  async function execute(cwd: string, args: string[], token?: string): Promise<PromptGitResult> {
    await mkdir(hooksDir, { recursive: true })
    const askpass = token
      ? join(dataDir, `prompt-askpass-${randomUUID()}.${platform === 'win32' ? 'cmd' : 'sh'}`)
      : undefined
    if (askpass) {
      const script =
        platform === 'win32'
          ? '@echo off\r\npowershell.exe -NoLogo -NoProfile -NonInteractive -Command "if ($args[0] -match \'username\') { \'x-access-token\' } else { $env:DEVHUB_GIT_TOKEN }" "%~1"\r\n'
          : '#!/bin/sh\ncase "$1" in\n  *Username*|*username*) printf "%s" "x-access-token" ;;\n  *) printf "%s" "$DEVHUB_GIT_TOKEN" ;;\nesac\n'
      await writeFile(askpass, script, { mode: 0o700, flag: 'wx' })
      if (platform !== 'win32') await chmod(askpass, 0o700)
    }
    try {
      const env = promptGitEnvironment(process.env, { platform, hooksDir, askpass, token })
      return await processes.run(cwd, args, env)
    } finally {
      if (askpass)
        await unlink(askpass).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error
        })
    }
  }

  async function validateRepository(cwd: string): Promise<void> {
    for (const path of [join(cwd, '.git'), join(cwd, '.git', 'config')]) {
      const info = await lstat(path)
      if (info.isSymbolicLink()) throw new Error('Unsafe Git metadata')
    }
    const result = await execute(cwd, ['config', '--local', '--no-includes', '--null', '--list'])
    if (result.code !== 0) throw new Error('Unable to inspect Git configuration')
    validatePromptGitConfig(result.stdout)
    const index = await execute(cwd, ['ls-files', '-v', '-z'])
    if (index.code !== 0) throw new Error('Unable to inspect Git index')
    validatePromptGitIndex(index.stdout)
  }

  return {
    dispose: () => processes.dispose(),
    activePids: () => processes.activePids(),
    async init(cwd) {
      try {
        await lstat(join(cwd, '.git'))
        throw new Error('Git metadata already exists')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
      const result = await execute(cwd, ['init', '--initial-branch=devhub'])
      if (result.code !== 0) throw new Error('Unable to initialize Git repository')
      await validateRepository(cwd)
    },
    async run(cwd, args, token) {
      await validateRepository(cwd)
      return execute(cwd, args, token)
    }
  }
}
