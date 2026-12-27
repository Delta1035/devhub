import { appendFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createPromptGitRunner } from './prompt-git-runner'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe('prompt Git runner', () => {
  it('runs Git in an isolated repository and refuses executable local config', async () => {
    const root = await mkdtemp(join(tmpdir(), 'devhub-git-'))
    roots.push(root)
    const runner = createPromptGitRunner(join(root, 'controlled'))
    await runner.init(root)
    const status = await runner.run(root, ['status', '--porcelain'])
    expect(status.code).toBe(0)
    await appendFile(join(root, '.git', 'config'), '\n[core]\n  sshCommand = unsafe\n')
    await expect(runner.run(root, ['status', '--porcelain'])).rejects.toThrow(/configuration/i)
  })
})
