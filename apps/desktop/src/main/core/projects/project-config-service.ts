import { writeFile as writeFileOnDisk } from 'fs/promises'
import { join } from 'path'
import { parseDocument, YAMLMap, type Document } from 'yaml'
import { z } from 'zod'
import {
  DevhubError,
  projectConfigPatchSchema,
  type Project,
  type ProjectConfigFile,
  type ProjectConfigPatch,
  type ProjectConfigValidation,
  type ProjectStartPatch
} from '@devhub/shared'
import {
  configFileNames,
  defaultConfigFileName,
  parseProjectConfig
} from '../detectors/config-detector'
import { exists, readOptionalFile } from '../detectors/fs-utils'
import type { ProjectService } from './project-service'

const idInput = z.string().min(1)
/** Generous for a hand-written file; also bounds what a client can ask DevHub to write. */
const contentInput = z.string().max(256 * 1024)
const tooLarge = '配置内容超过 256 KB'

export interface ProjectConfigService {
  /** The file as it is on disk; an empty `content` when the project has none. */
  read(rawProjectId: unknown): Promise<ProjectConfigFile>
  /** Checks the text without touching any file. */
  validate(rawContent: unknown): Promise<ProjectConfigValidation>
  /** Replaces the file; invalid text is refused and nothing is written. */
  write(rawProjectId: unknown, rawContent: unknown): Promise<ProjectConfigFile>
  /** Changes `start` or `env`, keeping comments, ordering and everything else as written. */
  patch(rawProjectId: unknown, rawPatch: unknown): Promise<ProjectConfigFile>
}

export interface ProjectConfigServiceDeps {
  projects: Pick<ProjectService, 'get'>
  /** Null when the file does not exist; throws for anything else. */
  readFile?: (path: string) => Promise<string | null>
  fileExists?: (path: string) => Promise<boolean>
  writeFile?: (path: string, content: string) => Promise<void>
}

type FileDeps = Required<Pick<ProjectConfigServiceDeps, 'readFile' | 'fileExists' | 'writeFile'>>

interface FileOnDisk {
  path: string
  fileName: string
  /** Null when the project has no config file. */
  text: string | null
}

const describe = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** The file a project's config lives in: the existing one, or `.devhub.yaml` to be created. */
async function locate(project: Project, deps: FileDeps): Promise<FileOnDisk> {
  let current: FileOnDisk = {
    path: join(project.path, defaultConfigFileName),
    fileName: defaultConfigFileName,
    text: null
  }
  for (const fileName of configFileNames) {
    const path = join(project.path, fileName)
    if (await deps.fileExists(path)) {
      current = { path, fileName, text: await deps.readFile(path) }
      break
    }
  }
  return current
}

/** Parses the text for the response; an invalid file is reported, not an error. */
function toFile(file: FileOnDisk, text: string): ProjectConfigFile {
  const base = { path: file.path, content: text, exists: text !== '' }
  try {
    return { ...base, config: parseProjectConfig(text, file.fileName), error: null }
  } catch (error) {
    return { ...base, config: null, error: describe(error) }
  }
}

const withFinalNewline = (text: string): string => (text.endsWith('\n') ? text : `${text}\n`)

/**
 * Writes the project's `start` overrides. A `null` removes one so the field follows the settings
 * again (ADR 0042), and a section left without overrides is deleted rather than written empty.
 */
function patchStart(document: Document, start: ProjectStartPatch): void {
  for (const key of ['checkPorts', 'duplicate'] as const) {
    const value = start[key]
    if (value === null) {
      // `deleteIn` refuses a document with no map yet, which is exactly when there is nothing to remove.
      if (document.hasIn(['start', key])) document.deleteIn(['start', key])
    } else if (value !== undefined) {
      document.setIn(['start', key], value)
    }
  }
  const section = document.get('start', true)
  if (section instanceof YAMLMap && section.items.length === 0) document.delete('start')
}

export function createProjectConfigService({
  projects,
  readFile = readOptionalFile,
  fileExists = exists,
  writeFile = writeFileOnDisk
}: ProjectConfigServiceDeps): ProjectConfigService {
  const deps: FileDeps = { readFile, fileExists, writeFile }

  const readOf = async (rawProjectId: unknown): Promise<FileOnDisk> => {
    const parsed = idInput.safeParse(rawProjectId)
    const project = parsed.success ? await projects.get(parsed.data) : undefined
    if (!project) throw new DevhubError('PROJECT_NOT_FOUND', '项目不存在或已被移除')
    return locate(project, deps)
  }

  /** Writes text that was validated: the caller parsed it with `parseProjectConfig`. */
  const save = async (file: FileOnDisk, validated: string): Promise<ProjectConfigFile> => {
    const text = withFinalNewline(validated)
    await writeFile(file.path, text)
    return toFile(file, text)
  }

  const parseOrThrow = (rawContent: unknown, fileName: string): string => {
    const content = contentInput.safeParse(rawContent)
    if (!content.success) throw new DevhubError('PROJECT_CONFIG_INVALID', tooLarge)
    try {
      parseProjectConfig(content.data, fileName)
    } catch (error) {
      throw new DevhubError('PROJECT_CONFIG_INVALID', describe(error))
    }
    return content.data
  }

  return {
    async read(rawProjectId) {
      const file = await readOf(rawProjectId)
      return toFile(file, file.text ?? '')
    },

    async validate(rawContent) {
      const content = contentInput.safeParse(rawContent)
      if (!content.success) return { ok: false, error: tooLarge }
      try {
        return { ok: true, config: parseProjectConfig(content.data) }
      } catch (error) {
        return { ok: false, error: describe(error) }
      }
    },

    async write(rawProjectId, rawContent) {
      const file = await readOf(rawProjectId)
      return save(file, parseOrThrow(rawContent, file.fileName))
    },

    async patch(rawProjectId, rawPatch) {
      const file = await readOf(rawProjectId)
      const parsed = projectConfigPatchSchema.safeParse(rawPatch)
      if (!parsed.success) {
        throw new DevhubError('PROJECT_CONFIG_INVALID', '要修改的配置项无效')
      }
      const patch: ProjectConfigPatch = parsed.data
      // The file is edited in place, so it must first be one DevHub can read.
      if (file.text !== null) {
        try {
          parseProjectConfig(file.text, file.fileName)
        } catch (error) {
          throw new DevhubError(
            'PROJECT_CONFIG_INVALID',
            `${file.fileName} 需要先修复才能在界面中修改：${describe(error)}`
          )
        }
      }

      const document = parseDocument(file.text ?? '')
      if (patch.start) patchStart(document, patch.start)
      if (patch.env) {
        if (patch.env.inherit !== undefined) document.setIn(['env', 'inherit'], patch.env.inherit)
        if (patch.env.values !== undefined) document.setIn(['env', 'values'], patch.env.values)
      }
      return save(file, parseOrThrow(String(document), file.fileName))
    }
  }
}
