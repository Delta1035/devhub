import { z } from 'zod'
import {
  DevhubError,
  defaultResolvedEnv,
  projectEnvOf,
  projectStartOf,
  resolveStartBehavior,
  startBehaviorOf,
  type Project,
  type ProjectScripts,
  type ProjectStart,
  type ResolvedEnv,
  type Script,
  type StartBehavior
} from '@devhub/shared'
import { parseProjectConfig, readProjectConfigFile } from '../detectors/config-detector'
import { detectScripts } from '../detectors/detect-scripts'
import { isDirectory } from '../fs/is-directory'
import type { SettingsService } from '../settings/settings-service'
import type { ScriptDetector } from '../detectors/types'
import type { ProjectService } from '../projects/project-service'

export interface ScriptService {
  /** Scans on every call so the result always matches the files on disk. */
  list(projectId: unknown): Promise<ProjectScripts>
  /**
   * Resolves a script by id from a fresh scan, so a run always uses the current command, with the
   * project's `env` and the start behaviour its settings and `.devhub.yaml` add up to. A config
   * file DevHub cannot read contributes no custom scripts (listed as a warning) and no overrides.
   */
  find(
    projectId: unknown,
    scriptId: unknown
  ): Promise<{ project: Project; script: Script; env: ResolvedEnv; behavior: StartBehavior }>
}

export interface ScriptServiceDeps {
  projects: Pick<ProjectService, 'get'>
  detectors: readonly ScriptDetector[]
  /** Machine-wide start behaviour; `.devhub.yaml` may override it for one project (ADR 0042). */
  settings: Pick<SettingsService, 'get'>
}

const idInput = z.string().min(1)

export function createScriptService({
  projects,
  detectors,
  settings
}: ScriptServiceDeps): ScriptService {
  const configured = async (
    project: Project
  ): Promise<{ env: ResolvedEnv; start: ProjectStart }> => {
    try {
      const { fileName, text } = await readProjectConfigFile(project.path)
      if (text === null) return { env: defaultResolvedEnv(), start: {} }
      const config = parseProjectConfig(text, fileName)
      return { env: projectEnvOf(config), start: projectStartOf(config) }
    } catch {
      return { env: defaultResolvedEnv(), start: {} }
    }
  }

  /** Detected scripts; the project's own `start` overrides come from `configured`. */
  const scan = async (project: Project): Promise<Omit<ProjectScripts, 'start'>> => {
    if (!(await isDirectory(project.path))) {
      return { status: 'missing', scripts: [], warnings: [] }
    }
    return { status: 'ok', ...(await detectScripts(project.path, detectors)) }
  }

  return {
    async list(projectId) {
      const project = await projects.get(projectId)
      const [result, config] = await Promise.all([scan(project), configured(project)])
      return { ...result, start: config.start }
    },

    async find(projectId, scriptId) {
      const project = await projects.get(projectId)
      const [result, config, defaults] = await Promise.all([
        scan(project),
        configured(project),
        settings.get().then(startBehaviorOf)
      ])
      if (result.status === 'missing') {
        throw new DevhubError('PROJECT_PATH_NOT_FOUND', `目录不存在：${project.path}`)
      }
      const parsed = idInput.safeParse(scriptId)
      const script = parsed.success
        ? result.scripts.find((candidate) => candidate.id === parsed.data)
        : undefined
      if (!script) throw new DevhubError('SCRIPT_NOT_FOUND', '脚本不存在，可能已从项目中删除')
      return {
        project,
        script,
        env: config.env,
        behavior: resolveStartBehavior(defaults, config.start)
      }
    }
  }
}
