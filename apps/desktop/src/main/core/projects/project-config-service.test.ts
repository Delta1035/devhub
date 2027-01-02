import { mkdtemp, readFile, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DevhubError, type Project } from '@devhub/shared'
import { createProjectConfigService } from './project-config-service'

const project: Project = {
  id: 'p1',
  name: 'web',
  path: '',
  addedAt: '2026-10-02T00:00:00.000Z'
}

describe('createProjectConfigService', () => {
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'devhub-project-config-'))
    project.path = dir
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  const service = () =>
    createProjectConfigService({
      projects: {
        get: async (id) => {
          if (id !== project.id) throw new DevhubError('PROJECT_NOT_FOUND', 'nope')
          return project
        }
      }
    })
  const readText = async (name = '.devhub.yaml'): Promise<string> =>
    readFile(join(dir, name), 'utf8')

  it('reports a missing file as the path that will be created, with empty content', async () => {
    const file = await service().read('p1')
    expect(file).toMatchObject({
      path: join(dir, '.devhub.yaml'),
      exists: false,
      content: '',
      config: { scripts: {} },
      error: null
    })
  })

  it('reads the existing file, preferring .devhub.yaml over .devhub.yml', async () => {
    await writeFile(join(dir, '.devhub.yml'), 'scripts:\n  a:\n    command: echo yml\n')
    await writeFile(join(dir, '.devhub.yaml'), '# mine\nscripts:\n  a:\n    command: echo yaml\n')
    const file = await service().read('p1')
    expect(file.path).toBe(join(dir, '.devhub.yaml'))
    expect(file.config?.scripts.a?.command).toBe('echo yaml')
  })

  it('reads .devhub.yml when that is the only config file', async () => {
    await writeFile(join(dir, '.devhub.yml'), 'scripts:\n  a:\n    command: echo yml\n')
    expect((await service().read('p1')).path).toBe(join(dir, '.devhub.yml'))
  })

  it('reports an invalid file instead of failing', async () => {
    await writeFile(join(dir, '.devhub.yaml'), 'scripts: [not, a, map]\n')
    const file = await service().read('p1')
    expect(file.exists).toBe(true)
    expect(file.config).toBeNull()
    expect(file.error).toContain('.devhub.yaml 格式不正确')
  })

  it('refuses an unknown project', async () => {
    await expect(service().read('nope')).rejects.toMatchObject({ code: 'PROJECT_NOT_FOUND' })
    await expect(service().read(undefined)).rejects.toMatchObject({ code: 'PROJECT_NOT_FOUND' })
  })

  describe('validate', () => {
    it('accepts valid text, an empty file and the env / start sections', async () => {
      await expect(service().validate('')).resolves.toMatchObject({ ok: true })
      await expect(
        service().validate(
          [
            'env:',
            '  inherit: false',
            '  values: { NODE_ENV: development }',
            'start:',
            '  checkPorts: false',
            '  duplicate: restart',
            'scripts:',
            '  a:',
            '    command: echo a',
            '    env: { A: "1" }'
          ].join('\n')
        )
      ).resolves.toMatchObject({
        ok: true,
        config: {
          env: { inherit: false, values: { NODE_ENV: 'development' } },
          start: { checkPorts: false, duplicate: 'restart' },
          scripts: { a: { command: 'echo a', env: { A: '1' } } }
        }
      })
    })

    it('reports broken YAML and unknown or malformed fields', async () => {
      await expect(service().validate('scripts: [')).resolves.toMatchObject({
        ok: false,
        error: expect.stringContaining('不是有效的 YAML')
      })
      await expect(service().validate('unknown: 1')).resolves.toMatchObject({
        ok: false,
        error: expect.stringContaining('格式不正确')
      })
      await expect(
        service().validate('scripts:\n  a:\n    command: echo a\n    env: { "1BAD": x }')
      ).resolves.toMatchObject({ ok: false, error: expect.stringContaining('变量名') })
    })

    it('refuses content that is not text or too long', async () => {
      await expect(service().validate(42)).resolves.toMatchObject({ ok: false })
      await expect(service().validate('x'.repeat(256 * 1024 + 1))).resolves.toMatchObject({
        ok: false
      })
    })
  })

  describe('write', () => {
    it('creates the file with a final newline and returns the parsed config', async () => {
      const file = await service().write('p1', 'scripts:\n  a:\n    command: echo a')
      expect(await readText()).toBe('scripts:\n  a:\n    command: echo a\n')
      expect(file).toMatchObject({ exists: true, error: null })
      expect(file.config?.scripts.a?.command).toBe('echo a')
    })

    it('replaces an existing .devhub.yml in place', async () => {
      await writeFile(join(dir, '.devhub.yml'), 'scripts: {\n')
      const file = await service().write('p1', '')
      expect(file.path).toBe(join(dir, '.devhub.yml'))
      expect(await readText('.devhub.yml')).toBe('\n')
    })

    it('refuses invalid text and leaves the file untouched', async () => {
      const before = 'scripts:\n  a:\n    command: echo a\n'
      await writeFile(join(dir, '.devhub.yaml'), before)
      await expect(service().write('p1', 'scripts: [')).rejects.toMatchObject({
        code: 'PROJECT_CONFIG_INVALID',
        message: expect.stringContaining('不是有效的 YAML')
      })
      await expect(service().write('p1', 7)).rejects.toMatchObject({
        code: 'PROJECT_CONFIG_INVALID'
      })
      expect(await readText()).toBe(before)
    })
  })

  describe('patch', () => {
    const original = ['# my scripts', 'scripts:', '  a:', '    command: echo a', ''].join('\n')

    it('adds start settings to an existing file and keeps comments and scripts', async () => {
      await writeFile(join(dir, '.devhub.yaml'), original)
      const file = await service().patch('p1', { start: { checkPorts: false } })
      expect(file.config?.start).toEqual({ checkPorts: false })
      const text = await readText()
      expect(text).toContain('# my scripts')
      expect(text).toContain('checkPorts: false')
      expect((await service().read('p1')).config?.scripts.a?.command).toBe('echo a')
    })

    it('creates the file when the project has none', async () => {
      const file = await service().patch('p1', { start: { duplicate: 'restart' } })
      expect(file.exists).toBe(true)
      expect(file.config?.start?.duplicate).toBe('restart')
      expect((await service().read('p1')).config?.start?.duplicate).toBe('restart')
    })

    it('changes one start setting and leaves the other as written', async () => {
      await service().patch('p1', { start: { checkPorts: false, duplicate: 'reuse' } })
      const file = await service().patch('p1', { start: { duplicate: 'error' } })
      expect(file.config?.start).toEqual({ checkPorts: false, duplicate: 'error' })
    })

    it('removes one start override and keeps the other', async () => {
      await service().patch('p1', { start: { checkPorts: false, duplicate: 'reuse' } })
      const file = await service().patch('p1', { start: { checkPorts: null } })
      expect(file.config?.start).toEqual({ duplicate: 'reuse' })
      expect(await readText()).not.toContain('checkPorts')
    })

    it('drops the start section when its last override is removed', async () => {
      await service().patch('p1', { start: { checkPorts: false } })
      const file = await service().patch('p1', { start: { checkPorts: null } })
      expect(file.config?.start).toBeUndefined()
      expect(await readText()).not.toContain('start')
    })

    it('removes an override the project never wrote without touching the rest', async () => {
      await writeFile(join(dir, '.devhub.yaml'), original)
      const file = await service().patch('p1', { start: { duplicate: null } })
      expect(file.config?.start).toBeUndefined()
      expect(await readText()).toContain('# my scripts')
    })

    it('sets the environment section and replaces its values', async () => {
      await writeFile(join(dir, '.devhub.yaml'), original)
      await service().patch('p1', { env: { values: { NODE_ENV: 'development' } } })
      const file = await service().patch('p1', {
        env: { inherit: false, values: { NODE_ENV: 'test', DEBUG: 'api:*' } }
      })
      expect(file.config?.env).toEqual({
        inherit: false,
        values: { NODE_ENV: 'test', DEBUG: 'api:*' }
      })
      expect(await readText()).toContain('# my scripts')
      const read = await service().read('p1')
      expect(read.error).toBeNull()
      expect(read.config?.scripts.a?.command).toBe('echo a')
    })

    it('refuses to edit a file DevHub cannot read, leaving it untouched', async () => {
      await writeFile(join(dir, '.devhub.yaml'), 'scripts: [broken\n')
      await expect(service().patch('p1', { start: { checkPorts: false } })).rejects.toMatchObject({
        code: 'PROJECT_CONFIG_INVALID',
        message: expect.stringContaining('需要先修复')
      })
      expect(await readText()).toBe('scripts: [broken\n')
    })

    it('refuses unknown or malformed patches without writing', async () => {
      await expect(service().patch('p1', { scripts: {} })).rejects.toMatchObject({
        code: 'PROJECT_CONFIG_INVALID'
      })
      await expect(
        service().patch('p1', { start: { duplicate: 'parallel' } })
      ).rejects.toMatchObject({ code: 'PROJECT_CONFIG_INVALID' })
      await expect(
        service().patch('p1', { env: { values: { '1BAD': 'x' } } })
      ).rejects.toMatchObject({
        code: 'PROJECT_CONFIG_INVALID'
      })
      await expect(readFile(join(dir, '.devhub.yaml'))).rejects.toMatchObject({ code: 'ENOENT' })
    })

    it('writes into .devhub.yml when that is the existing file', async () => {
      await writeFile(join(dir, '.devhub.yml'), '')
      const file = await service().patch('p1', { start: { checkPorts: false } })
      expect(file.path).toBe(join(dir, '.devhub.yml'))
      expect(await readText('.devhub.yml')).toContain('checkPorts: false')
    })
  })
})
