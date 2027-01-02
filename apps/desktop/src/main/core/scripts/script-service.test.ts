import { mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DevhubError, defaultSettings, type Project, type Settings } from '@devhub/shared'
import { createDefaultDetectors } from '../detectors/detect-scripts'
import type { ScriptDetector } from '../detectors/types'
import { createScriptService } from './script-service'

describe('createScriptService', () => {
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'devhub-scripts-'))
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  const projectAt = (path: string): Project => ({
    id: 'p1',
    name: 'repo',
    path,
    addedAt: '2026-10-02T00:00:00.000Z'
  })

  const makeService = (
    path: string,
    detectors: ScriptDetector[] = createDefaultDetectors('linux'),
    settings: Partial<Settings> = {}
  ) =>
    createScriptService({
      projects: {
        async get(id) {
          if (id !== 'p1') throw new DevhubError('PROJECT_NOT_FOUND', '项目不存在或已被移除')
          return projectAt(path)
        }
      },
      detectors,
      settings: { get: async () => ({ ...defaultSettings, ...settings }) }
    })

  it('detects scripts in the project directory with the default detectors', async () => {
    await writeFile(join(dir, 'package.json'), JSON.stringify({ scripts: { dev: 'vite' } }))
    await expect(makeService(dir).list('p1')).resolves.toEqual({
      status: 'ok',
      scripts: [
        {
          id: 'npm:dev',
          name: 'dev',
          source: 'npm',
          command: 'npm run dev',
          description: 'vite',
          ports: [5173],
          portsInferred: true
        }
      ],
      warnings: [],
      // Without a config file the project overrides nothing, so the settings decide (ADR 0042).
      start: {}
    })
  })

  it('combines .devhub.yaml, npm, maven and gradle scripts in one project', async () => {
    await writeFile(join(dir, '.devhub.yaml'), 'scripts:\n  mock:\n    command: node mock.js\n')
    await writeFile(join(dir, 'package.json'), JSON.stringify({ scripts: { dev: 'vite' } }))
    await writeFile(join(dir, 'pom.xml'), '<project />')
    await writeFile(join(dir, 'build.gradle'), '')
    const { scripts } = await makeService(dir).list('p1')
    expect(scripts.map((script) => script.id)).toEqual([
      'custom:mock',
      'npm:dev',
      'maven:clean',
      'maven:compile',
      'maven:test',
      'maven:package',
      'maven:install',
      'gradle:clean',
      'gradle:build',
      'gradle:test'
    ])
  })

  it('reports detector failures as warnings', async () => {
    await writeFile(join(dir, 'package.json'), '{')
    const result = await makeService(dir).list('p1')
    expect(result.status).toBe('ok')
    expect(result.warnings).toEqual([{ source: 'npm', message: 'package.json 不是有效的 JSON' }])
  })

  it.each([
    ['was deleted', () => join(dir, 'gone')],
    ['is now a file', () => join(dir, 'file.txt')]
  ])('marks the project missing when its directory %s', async (_label, pathOf) => {
    await writeFile(join(dir, 'file.txt'), '')
    let called = false
    const service = makeService(pathOf(), [
      {
        source: 'npm',
        async detect() {
          called = true
          return []
        }
      }
    ])
    await expect(service.list('p1')).resolves.toEqual({
      status: 'missing',
      scripts: [],
      warnings: [],
      start: {}
    })
    expect(called).toBe(false)
  })

  it('finds a script by id from a fresh scan', async () => {
    await writeFile(join(dir, 'package.json'), JSON.stringify({ scripts: { dev: 'vite' } }))
    const { project, script } = await makeService(dir).find('p1', 'npm:dev')
    expect(project.id).toBe('p1')
    expect(script.command).toBe('npm run dev')
  })

  it('reports the project env and start settings with every script, npm scripts included', async () => {
    await writeFile(
      join(dir, '.devhub.yaml'),
      [
        'env:',
        '  inherit: false',
        '  values: { NODE_ENV: test }',
        'start:',
        '  checkPorts: false',
        '  duplicate: restart',
        'scripts:',
        '  mock:',
        '    command: node mock.js',
        ''
      ].join('\n')
    )
    await writeFile(join(dir, 'package.json'), JSON.stringify({ scripts: { dev: 'vite' } }))
    const reported = {
      env: { inherit: false, values: { NODE_ENV: 'test' } },
      behavior: { checkPorts: false, duplicate: 'restart' }
    }
    await expect(makeService(dir).find('p1', 'npm:dev')).resolves.toMatchObject(reported)
    // A script's own env stays on the script; the project settings are reported the same way.
    await expect(makeService(dir).find('p1', 'custom:mock')).resolves.toMatchObject({
      ...reported,
      script: { command: 'node mock.js' }
    })
  })

  it('falls back to the default settings when the config file cannot be read', async () => {
    await writeFile(join(dir, '.devhub.yaml'), 'scripts: [broken\n')
    await writeFile(join(dir, 'package.json'), JSON.stringify({ scripts: { dev: 'vite' } }))
    await expect(makeService(dir).find('p1', 'npm:dev')).resolves.toMatchObject({
      env: { inherit: true, values: {} },
      behavior: { checkPorts: true, duplicate: 'error' }
    })
  })

  describe('start behaviour (ADR 0042)', () => {
    const write = async (yaml: string) => {
      await writeFile(join(dir, '.devhub.yaml'), yaml)
      await writeFile(join(dir, 'package.json'), JSON.stringify({ scripts: { dev: 'vite' } }))
    }

    it('follows the settings when the config file stays silent', async () => {
      await write('scripts:\n  mock:\n    command: node mock.js\n')
      const service = makeService(dir, undefined, {
        checkPortsOnStart: false,
        duplicateRunPolicy: 'restart'
      })
      await expect(service.find('p1', 'npm:dev')).resolves.toMatchObject({
        behavior: { checkPorts: false, duplicate: 'restart' }
      })
      // `list` reports only the overrides, so the UI can show what a project changes.
      await expect(service.list('p1')).resolves.toMatchObject({ start: {} })
    })

    it('lets each config field override the settings on its own', async () => {
      await write('start:\n  duplicate: reuse\n')
      const service = makeService(dir, undefined, { checkPortsOnStart: false })
      await expect(service.find('p1', 'npm:dev')).resolves.toMatchObject({
        behavior: { checkPorts: false, duplicate: 'reuse' }
      })
      await expect(service.list('p1')).resolves.toMatchObject({ start: { duplicate: 'reuse' } })
    })

    it('lets the config file switch the port check back on', async () => {
      await write('start:\n  checkPorts: true\n')
      const service = makeService(dir, undefined, { checkPortsOnStart: false })
      await expect(service.find('p1', 'npm:dev')).resolves.toMatchObject({
        behavior: { checkPorts: true }
      })
    })
  })

  it.each([['npm:missing'], [42]])('rejects unknown script id %s', async (scriptId) => {
    await writeFile(join(dir, 'package.json'), JSON.stringify({ scripts: { dev: 'vite' } }))
    await expect(makeService(dir).find('p1', scriptId)).rejects.toMatchObject({
      code: 'SCRIPT_NOT_FOUND'
    })
  })

  it('refuses to find scripts when the project directory is missing', async () => {
    await expect(makeService(join(dir, 'gone')).find('p1', 'npm:dev')).rejects.toMatchObject({
      code: 'PROJECT_PATH_NOT_FOUND'
    })
  })

  it('propagates PROJECT_NOT_FOUND for unknown projects', async () => {
    await expect(makeService(dir).list('nope')).rejects.toMatchObject({
      code: 'PROJECT_NOT_FOUND'
    })
  })
})
