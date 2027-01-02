import { parse, parseDocument, YAMLMap } from 'yaml'
import {
  projectConfigPatchSchema,
  projectConfigSchema,
  type DevhubApi,
  type Project,
  type ProjectConfigFile,
  type ProjectConfigValidation
} from '@devhub/shared'

const sample = [
  '# 项目级自定义配置 .devhub.yaml',
  'env:',
  '  values: { NODE_ENV: development }',
  'start:',
  '  checkPorts: true',
  '  duplicate: error',
  'scripts:',
  '  mock:',
  '    command: node tools/mock.js',
  '    port: 5174',
  '    health: /healthz',
  '    env: { MOCK: "1" }',
  ''
].join('\n')

type ConfigApi = Pick<
  DevhubApi,
  'readProjectConfig' | 'validateProjectConfig' | 'writeProjectConfig' | 'patchProjectConfig'
>

const describe = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

function toFile(path: string, content: string): ProjectConfigFile {
  const base = { path, content, exists: content.trim() !== '' }
  try {
    return { ...base, config: projectConfigSchema.parse(parse(content) ?? {}), error: null }
  } catch (error) {
    return { ...base, config: null, error: describe(error) }
  }
}

/**
 * The config files of the demo projects, kept in memory: the settings pages read, validate and
 * edit them the same way the desktop app edits a real `.devhub.yaml`.
 */
export function createMockProjectConfigApi(projects: () => Project[]): ConfigApi {
  const files = new Map<string, string>()
  const fileOf = (projectId: string): { path: string; content: string } => {
    const project = projects().find((candidate) => candidate.id === projectId)
    if (!project) throw new Error('项目不存在或已被移除')
    // The demo paths are Windows-style on every platform; the path is only displayed.
    let content = files.get(projectId)
    if (content === undefined) {
      content = projectId === 'proj-shop-web' ? sample : ''
      files.set(projectId, content)
    }
    return { path: `${project.path}\\.devhub.yaml`, content }
  }

  return {
    async readProjectConfig(projectId) {
      const file = fileOf(projectId)
      return toFile(file.path, file.content)
    },

    async validateProjectConfig(content): Promise<ProjectConfigValidation> {
      try {
        return { ok: true, config: projectConfigSchema.parse(parse(content) ?? {}) }
      } catch (error) {
        return { ok: false, error: describe(error) }
      }
    },

    async writeProjectConfig(projectId, content) {
      const file = fileOf(projectId)
      projectConfigSchema.parse(parse(content) ?? {})
      files.set(projectId, content.endsWith('\n') ? content : `${content}\n`)
      return toFile(file.path, files.get(projectId) ?? content)
    },

    async patchProjectConfig(projectId, rawPatch) {
      const file = fileOf(projectId)
      const patch = projectConfigPatchSchema.parse(rawPatch)
      projectConfigSchema.parse(parse(file.content) ?? {})
      const document = parseDocument(file.content)
      if (patch.start) {
        for (const key of ['checkPorts', 'duplicate'] as const) {
          const value = patch.start[key]
          if (value === null) {
            if (document.hasIn(['start', key])) document.deleteIn(['start', key])
          } else if (value !== undefined) {
            document.setIn(['start', key], value)
          }
        }
        const section = document.get('start', true)
        if (section instanceof YAMLMap && section.items.length === 0) document.delete('start')
      }
      if (patch.env) {
        if (patch.env.inherit !== undefined) document.setIn(['env', 'inherit'], patch.env.inherit)
        if (patch.env.values !== undefined) document.setIn(['env', 'values'], patch.env.values)
      }
      const content = `${String(document).trimEnd()}\n`
      files.set(projectId, content)
      return toFile(file.path, content)
    }
  }
}
