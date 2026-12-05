import { randomUUID } from 'crypto'
import { chmod, mkdir, rename, rm, stat, writeFile } from 'fs/promises'
import { isAbsolute, dirname, join, resolve } from 'path'
import { spawn } from 'child_process'
import { DevhubError, type RepositoryCloneInput } from '@devhub/shared'
import type { ProjectService } from '../projects/project-service'

export interface GitRunner {
  run(args: string[], options: { cwd: string; env: NodeJS.ProcessEnv }): Promise<void>
}

interface CloneRepositoryDeps {
  input: RepositoryCloneInput
  token?: string
  cloneUrl: string
  sshCloneUrl?: string
  targetName: string
  projects: ProjectService
  dataDir: string
  bind: (projectId: string, localPath: string) => Promise<void>
  git?: GitRunner
  newId?: () => string
}

export async function cloneRepositoryProject({
  input,
  token,
  cloneUrl,
  sshCloneUrl,
  targetName,
  projects,
  dataDir,
  bind,
  git = createGitRunner(),
  newId = randomUUID
}: CloneRepositoryDeps): Promise<{ projectId: string; localPath: string }> {
  const parent = resolveAbsoluteDirectory(input.parentDirectory)
  await mkdir(parent, { recursive: true })
  const target = resolve(parent, targetName)
  if (dirname(target) !== parent) {
    throw new DevhubError('REPOSITORY_CLONE_FAILED', '仓库名称无法作为本地目录名')
  }
  await assertTargetAvailable(target)
  const tempTarget = join(parent, `.${targetName}.devhub-${newId()}`)
  const url = input.protocol === 'ssh' ? sshCloneUrl : cloneUrl
  if (!url) {
    throw new DevhubError('REPOSITORY_CLONE_FAILED', '该仓库没有所选协议的克隆地址')
  }

  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' }
  if (input.protocol === 'https') {
    if (!token) {
      throw new DevhubError('REPOSITORY_AUTH_FAILED', '仓库访问令牌已丢失，请重新连接账号')
    }
    const askpass = await ensureAskpass(dataDir)
    env.GIT_ASKPASS = askpass
    env.DEVHUB_GIT_TOKEN = token
  } else {
    // SSH 克隆不需要令牌或 askpass，不继承外部 GIT_ASKPASS / DEVHUB_GIT_TOKEN
    delete env.GIT_ASKPASS
    delete env.DEVHUB_GIT_TOKEN
  }

  try {
    await git.run(['clone', '--', url, tempTarget], { cwd: parent, env })
    await rename(tempTarget, target)
  } catch (error) {
    await rm(tempTarget, { recursive: true, force: true }).catch(() => undefined)
    const detail = error instanceof Error ? error.message : '未知错误'
    throw new DevhubError('REPOSITORY_CLONE_FAILED', `克隆仓库失败：${detail}`)
  }

  try {
    const project = await projects.add(target)
    await bind(project.id, project.path)
    return { projectId: project.id, localPath: project.path }
  } catch (error) {
    if (error instanceof DevhubError) throw error
    throw new DevhubError('REPOSITORY_CLONE_FAILED', '仓库已克隆，但注册本地项目失败')
  }
}

function resolveAbsoluteDirectory(value: string): string {
  if (!isAbsolute(value)) {
    throw new DevhubError('INVALID_INPUT', '请选择克隆目标目录的绝对路径')
  }
  return resolve(value)
}

async function assertTargetAvailable(target: string): Promise<void> {
  try {
    await stat(target)
    throw new DevhubError('REPOSITORY_TARGET_EXISTS', '目标目录已存在，请选择其他目录')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

async function ensureAskpass(dataDir: string): Promise<string> {
  const windows = process.platform === 'win32'
  const filePath = join(dataDir, 'repository-git-askpass' + (windows ? '.cmd' : '.sh'))
  const content = windows
    ? `@echo off\r\npowershell.exe -NoLogo -NoProfile -NonInteractive -Command "if ($args[0] -match 'username') { 'x-access-token' } else { $env:DEVHUB_GIT_TOKEN }" "%~1"\r\n`
    : '#!/bin/sh\ncase "$1" in\n  *Username*|*username*) printf "%s" "x-access-token" ;;\n  *) printf "%s" "$DEVHUB_GIT_TOKEN" ;;\nesac\n'
  await mkdir(dataDir, { recursive: true })
  await writeFile(filePath, content, { mode: 0o700 })
  if (!windows) await chmod(filePath, 0o700)
  return filePath
}

function createGitRunner(): GitRunner {
  return {
    run(args, options) {
      return new Promise((resolve, reject) => {
        const child = spawn('git', args, {
          cwd: options.cwd,
          env: options.env,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true
        })
        let stderr = ''
        child.stderr.on('data', (chunk: Buffer) => {
          stderr = (stderr + chunk.toString()).slice(-4000)
        })
        child.on('error', reject)
        child.on('close', (code) => {
          if (code === 0) resolve()
          else reject(new Error(stderr.trim() || `git exited with code ${code ?? 'unknown'}`))
        })
      })
    }
  }
}
