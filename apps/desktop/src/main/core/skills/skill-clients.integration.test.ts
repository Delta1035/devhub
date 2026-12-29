import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { afterEach, describe, expect, it } from 'vitest'
import { createSkillApi } from '../api/skill-api'
import { createProcessKiller } from '../process/process-killer'
import { createPromptGitRunner } from '../prompts/prompt-git-runner'

const skillName = 'devhub-real-client-probe'
const roots: string[] = []
const hasClients =
  process.platform !== 'win32' &&
  ['claude', 'codex'].every(
    (command) => spawnSync(command, ['--version'], { stdio: 'ignore', timeout: 5000 }).status === 0
  )
afterEach(async () => {
  await Promise.all(
    roots
      .splice(0)
      .map((root) => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  )
})

type Response = {
  id?: number
  result?: {
    data?: {
      skills: { name: string; path: string; enabled: boolean }[]
      errors: { message: string; path: string }[]
    }[]
  }
  error?: { message: string }
  response?: {
    request_id?: string
    subtype?: string
    response?: { commands?: { name: string; source?: string }[] }
  }
}
function clientEnvironment(home: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const key of ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'LANG', 'LC_ALL']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  return {
    ...env,
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: join(home, '.config'),
    XDG_CACHE_HOME: join(home, '.cache'),
    CODEX_HOME: join(home, '.codex'),
    CLAUDE_CONFIG_DIR: join(home, '.claude'),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1'
  }
}
function start(
  command: string,
  args: string[],
  home: string,
  cwd: string
): ChildProcessWithoutNullStreams {
  const child = spawn(command, args, {
    cwd,
    env: clientEnvironment(home),
    stdio: 'pipe',
    detached: true,
    windowsHide: true
  })
  child.stderr.resume()
  return child
}
async function exchange(
  child: ChildProcessWithoutNullStreams,
  request: object,
  matches: (response: Response) => boolean
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const lines = createInterface({ input: child.stdout })
    const timer = setTimeout(() => finish(new Error('Client protocol timed out')), 15_000)
    function finish(error?: Error, response?: Response): void {
      clearTimeout(timer)
      lines.close()
      child.removeListener('error', onError)
      child.removeListener('exit', onExit)
      if (error) reject(error)
      else if (response) resolve(response)
    }
    const onError = (error: Error): void => finish(error)
    const onExit = (): void => finish(new Error('Client exited before responding'))
    child.once('error', onError)
    child.once('exit', onExit)
    lines.on('line', (line) => {
      let response: Response
      try {
        response = JSON.parse(line) as Response
      } catch {
        return
      }
      if (matches(response)) finish(undefined, response)
    })
    child.stdin.write(`${JSON.stringify(request)}\n`)
  })
}
async function stop(child: ChildProcessWithoutNullStreams): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
  if (child.pid) await createProcessKiller({ platform: process.platform }).forceKill(child.pid)
  else child.kill('SIGKILL')
  await exited
}
async function claudeCommands(home: string, cwd: string): Promise<string[]> {
  const child = start(
    'claude',
    [
      '-p',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--verbose',
      '--strict-mcp-config'
    ],
    home,
    cwd
  )
  try {
    const result = await exchange(
      child,
      { type: 'control_request', request_id: 'devhub-init', request: { subtype: 'initialize' } },
      (response) => response.response?.request_id === 'devhub-init'
    )
    if (result.response?.subtype !== 'success' || !result.response.response?.commands)
      throw new Error('Claude initialization failed')
    return result.response.response.commands.map((command) => command.name)
  } finally {
    await stop(child)
  }
}
async function codexSkills(
  home: string,
  cwd: string
): Promise<{ name: string; path: string; enabled: boolean }[]> {
  const child = start('codex', ['app-server'], home, cwd)
  try {
    const init = await exchange(
      child,
      {
        id: 1,
        method: 'initialize',
        params: { clientInfo: { name: 'devhub-verification', version: '1.0' } }
      },
      (response) => response.id === 1
    )
    if (init.error) throw new Error('Codex initialization failed')
    child.stdin.write(`${JSON.stringify({ method: 'initialized', params: {} })}\n`)
    const result = await exchange(
      child,
      { id: 2, method: 'skills/list', params: { cwds: [cwd], forceReload: true } },
      (response) => response.id === 2
    )
    if (result.error || !result.result?.data) throw new Error('Codex skills/list failed')
    const entry =
      result.result.data.find((item) => item.skills.some((skill) => skill.name === skillName)) ??
      result.result.data[0]
    if (!entry || entry.errors.length) throw new Error('Codex reported skill discovery errors')
    return entry.skills
  } finally {
    await stop(child)
  }
}
async function writeSkill(root: string, name: string): Promise<void> {
  const dir = join(root, name)
  await mkdir(dir, { recursive: true })
  await writeFile(
    join(dir, 'SKILL.md'),
    `---\nname: ${name}\ndescription: Verify DevHub client skill discovery.\n---\nVerification content.\n`
  )
}

describe.skipIf(!hasClients)('real Claude Code and Codex skill discovery', () => {
  it('follows DevHub import, independent toggles and backups while preserving unmanaged skills', async () => {
    const root = await mkdtemp(join(tmpdir(), 'devhub-real-clients-'))
    roots.push(root)
    const home = join(root, 'home')
    const cwd = join(root, 'project')
    const claudeRoot = join(home, '.claude', 'skills')
    const codexRoot = join(home, '.codex', 'skills')
    await mkdir(cwd, { recursive: true })
    await writeSkill(claudeRoot, skillName)
    const git = createPromptGitRunner(join(root, 'git-tools'))
    const api = createSkillApi(join(root, 'data'), git, home)
    try {
      expect(await api.importSkills('claude')).toEqual({ imported: 1, skipped: 0 })
      await writeSkill(claudeRoot, 'devhub-claude-unmanaged')
      await writeSkill(codexRoot, 'devhub-codex-unmanaged')
      expect(await claudeCommands(home, cwd)).toContain(skillName)
      expect((await codexSkills(home, cwd)).map((skill) => skill.name)).not.toContain(skillName)
      await api.setSkillEnabled(skillName, 'codex', true)
      const codexEnabled = await codexSkills(home, cwd)
      expect(codexEnabled.find((skill) => skill.name === skillName)).toMatchObject({
        path: join(codexRoot, skillName, 'SKILL.md'),
        enabled: true
      })
      await api.setSkillEnabled(skillName, 'claude', false)
      const claudeDisabled = await claudeCommands(home, cwd)
      expect(claudeDisabled).not.toContain(skillName)
      expect(claudeDisabled).toContain('devhub-claude-unmanaged')
      expect((await codexSkills(home, cwd)).map((skill) => skill.name)).toContain(skillName)
      await api.setSkillEnabled(skillName, 'codex', false)
      const codexDisabled = await codexSkills(home, cwd)
      expect(codexDisabled.map((skill) => skill.name)).not.toContain(skillName)
      expect(codexDisabled.map((skill) => skill.name)).toContain('devhub-codex-unmanaged')
      for (const client of ['.claude', '.codex']) {
        const backupRoot = join(home, client, '.devhub-skill-backups')
        const [backup] = await readdir(backupRoot)
        expect(await readFile(join(backupRoot, backup!, 'SKILL.md'), 'utf8')).toContain(skillName)
      }
      await api.setSkillEnabled(skillName, 'claude', true)
      await api.setSkillEnabled(skillName, 'codex', true)
      expect(await claudeCommands(home, cwd)).toContain(skillName)
      expect((await codexSkills(home, cwd)).map((skill) => skill.name)).toContain(skillName)
      await api.setSkillEnabled(skillName, 'codex', false)
      expect((await codexSkills(home, cwd)).map((skill) => skill.name)).not.toContain(skillName)
      expect(await claudeCommands(home, cwd)).toContain(skillName)
    } finally {
      await git.dispose?.()
    }
  }, 60_000)
})
