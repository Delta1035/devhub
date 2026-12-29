import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { afterEach, describe, expect, it } from 'vitest'
import { createSkillApi } from '../api/skill-api'
import { createProcessKiller } from '../process/process-killer'
import { createPromptGitRunner } from '../prompts/prompt-git-runner'

const name = 'devhub-live-session-probe'
const roots: string[] = []
const available =
  process.platform !== 'win32' &&
  ['claude', 'codex'].every(
    (binary) => spawnSync(binary, ['--version'], { stdio: 'ignore', timeout: 5000 }).status === 0
  )
afterEach(async () => {
  await Promise.all(
    roots
      .splice(0)
      .map((root) => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  )
})
interface Message {
  id?: number
  type?: string
  subtype?: string
  commands?: { name: string }[]
  response?: { request_id?: string; subtype?: string; response?: { commands?: { name: string }[] } }
  result?: {
    thread?: { id?: string }
    data?: { skills: { name: string }[]; errors: { message: string }[] }[]
  }
  error?: { message: string }
}
function environment(home: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const key of ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'LANG', 'LC_ALL'])
    if (process.env[key]) env[key] = process.env[key]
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
class Session {
  readonly child: ChildProcessWithoutNullStreams
  readonly events: Message[] = []
  private readonly emitter = new EventEmitter()
  constructor(command: string, args: string[], home: string, cwd: string) {
    this.child = spawn(command, args, {
      cwd,
      env: environment(home),
      stdio: 'pipe',
      detached: true,
      windowsHide: true
    })
    this.child.stderr.resume()
    this.child.on('error', (error) => this.emitter.emit('failure', error))
    this.child.on('exit', () =>
      this.emitter.emit('failure', new Error('Client exited unexpectedly'))
    )
    createInterface({ input: this.child.stdout }).on('line', (line) => {
      let message: Message
      try {
        message = JSON.parse(line) as Message
      } catch {
        return
      }
      this.events.push(message)
      this.emitter.emit('message', message)
    })
  }
  wait(match: (message: Message) => boolean, after: number, label = 'response'): Promise<Message> {
    const found = this.events.slice(after).find(match)
    if (found) return Promise.resolve(found)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error(`Client ${label} timed out`)), 10_000)
      const onMessage = (message: Message): void => {
        if (match(message)) finish(undefined, message)
      }
      const onFailure = (error: Error): void => finish(error)
      const finish = (error?: Error, message?: Message): void => {
        clearTimeout(timer)
        this.emitter.off('message', onMessage)
        this.emitter.off('failure', onFailure)
        if (error) reject(error)
        else if (message) resolve(message)
      }
      this.emitter.on('message', onMessage)
      this.emitter.on('failure', onFailure)
    })
  }
  send(message: object): void {
    this.child.stdin.write(`${JSON.stringify(message)}\n`)
  }
  async request(message: object, match: (response: Message) => boolean): Promise<Message> {
    const response = this.wait(match, this.events.length, JSON.stringify(message))
    this.send(message)
    return response
  }
  async close(): Promise<void> {
    if (this.child.exitCode !== null || this.child.signalCode !== null) return
    const exited = new Promise<void>((resolve) => this.child.once('exit', () => resolve()))
    if (this.child.pid)
      await createProcessKiller({ platform: process.platform }).forceKill(this.child.pid)
    else this.child.kill('SIGKILL')
    await exited
  }
}
function names(message: Message): string[] {
  if (
    message.error ||
    !message.result?.data ||
    message.result.data.some((entry) => entry.errors.length)
  )
    throw new Error('Codex skills/list failed')
  return message.result.data.flatMap((entry) => entry.skills.map((skill) => skill.name))
}

describe.skipIf(!available)('real clients with an already open session', () => {
  it('receives Claude command updates and refreshes Codex without restarting either client', async () => {
    const root = await mkdtemp(join(tmpdir(), 'devhub-live-clients-'))
    roots.push(root)
    const home = join(root, 'home')
    const cwd = join(root, 'project')
    const skill = join(home, '.claude', 'skills', name)
    await mkdir(skill, { recursive: true })
    await mkdir(join(home, '.codex', 'skills'), { recursive: true })
    await mkdir(cwd)
    await writeFile(
      join(skill, 'SKILL.md'),
      `---\nname: ${name}\ndescription: Verify a live session.\n---\nVerification content.\n`
    )
    const git = createPromptGitRunner(join(root, 'git-tools'))
    const api = createSkillApi(join(root, 'data'), git, home)
    await api.importSkills('claude')
    const claude = new Session(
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
    const codex = new Session('codex', ['app-server'], home, cwd)
    try {
      const initClaude = await claude.request(
        { type: 'control_request', request_id: 'init', request: { subtype: 'initialize' } },
        (message) => message.response?.request_id === 'init'
      )
      expect(initClaude.response?.subtype).toBe('success')
      expect(initClaude.response?.response?.commands?.map((command) => command.name)).toContain(
        name
      )
      const initCodex = await codex.request(
        {
          id: 1,
          method: 'initialize',
          params: { clientInfo: { name: 'devhub-live-verification', version: '1' } }
        },
        (message) => message.id === 1
      )
      expect(initCodex.error).toBeUndefined()
      codex.send({ method: 'initialized', params: {} })
      const thread = await codex.request(
        {
          id: 6,
          method: 'thread/start',
          params: { cwd, ephemeral: true, sandbox: 'read-only', approvalPolicy: 'never' }
        },
        (message) => message.id === 6
      )
      expect(thread.result?.thread?.id).toBeTruthy()
      const list = async (id: number, forceReload: boolean): Promise<string[]> =>
        names(
          await codex.request(
            { id, method: 'skills/list', params: { cwds: [cwd], forceReload } },
            (message) => message.id === id
          )
        )
      const waitForCodex = async (expected: boolean, idStart: number): Promise<void> => {
        for (let attempt = 0; attempt < 40; attempt++) {
          if ((await list(idStart + attempt, false)).includes(name) === expected) return
          await new Promise((resolve) => setTimeout(resolve, 250))
        }
        throw new Error('Codex did not refresh its open session within 10 seconds')
      }
      expect(await list(2, false)).not.toContain(name)
      await api.setSkillEnabled(name, 'codex', true)
      await waitForCodex(true, 100)
      expect(await list(3, true)).toContain(name)
      let cursor = claude.events.length
      await api.setSkillEnabled(name, 'claude', false)
      const removed = await claude.wait(
        (message) =>
          message.type === 'system' &&
          message.subtype === 'commands_changed' &&
          !message.commands?.some((command) => command.name === name),
        cursor,
        'Claude removal notification'
      )
      expect(removed.commands).toBeDefined()
      expect(await list(4, true)).toContain(name)
      cursor = claude.events.length
      await api.setSkillEnabled(name, 'claude', true)
      await claude.wait(
        (message) =>
          message.type === 'system' &&
          message.subtype === 'commands_changed' &&
          Boolean(message.commands?.some((command) => command.name === name)),
        cursor,
        'Claude addition notification'
      )
      await api.setSkillEnabled(name, 'codex', false)
      await waitForCodex(false, 200)
      expect(await list(5, true)).not.toContain(name)
      expect(claude.child.exitCode).toBeNull()
      expect(codex.child.exitCode).toBeNull()
    } finally {
      await Promise.all([claude.close(), codex.close(), git.dispose?.()])
    }
  }, 60_000)
})
