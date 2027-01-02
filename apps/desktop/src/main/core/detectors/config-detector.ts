import { isAbsolute, join, relative, resolve } from 'path'
import { parse, YAMLParseError } from 'yaml'
import {
  projectConfigSchema,
  type ProjectConfig,
  type Script,
  type ScriptHealthConfig
} from '@devhub/shared'
import { inferNpmPorts } from '../ports/infer-ports'
import { readOptionalFile } from './fs-utils'
import type { ScriptDetector } from './types'

/** Created when a project has no config file yet. */
export const defaultConfigFileName = '.devhub.yaml'
export const configFileNames = [defaultConfigFileName, '.devhub.yml']

/**
 * Parses and validates the text of a `.devhub.yaml`. Throws with the position, since the
 * user wrote the file by hand.
 */
export function parseProjectConfig(
  text: string,
  fileName: string = defaultConfigFileName
): ProjectConfig {
  let raw: unknown
  try {
    raw = parse(text) ?? {}
  } catch (error) {
    const line = error instanceof YAMLParseError ? error.linePos?.[0]?.line : undefined
    const reason = error instanceof Error ? error.message.split('\n')[0] : String(error)
    throw new Error(`${fileName}${line ? ` 第 ${line} 行` : ''}不是有效的 YAML：${reason}`, {
      cause: error
    })
  }

  const parsed = projectConfigSchema.safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    if (!issue) throw new Error(`${fileName} 格式不正确`)
    const where = issue.path.length ? issue.path.join('.') : '文件'
    // A bad variable name is the one mistake zod's own wording does not explain.
    const reason =
      issue.code === 'invalid_key'
        ? '中有不合法的变量名：只能包含字母、数字和下划线，且不能以数字开头'
        : issue.message
    throw new Error(`${fileName} 格式不正确：${where} ${reason}`)
  }
  return parsed.data
}

/** The config file of a project: the name of the first that exists and its text (null if none). */
export async function readProjectConfigFile(
  dir: string
): Promise<{ fileName: string; text: string | null }> {
  let fileName = defaultConfigFileName
  let text: string | null = null
  for (const name of configFileNames) {
    text = await readOptionalFile(join(dir, name))
    fileName = name
    if (text !== null) break
  }
  return { fileName, text }
}

/**
 * The custom scripts of a config, for commands no detector finds (docker compose, one module of
 * a multi-module build, commands with special flags). A command written only for the other
 * platform is simply not offered here.
 */
export function configScriptsOf(
  config: ProjectConfig,
  platform: NodeJS.Platform,
  fileName: string = defaultConfigFileName
): Script[] {
  const scripts: Script[] = []
  for (const [name, entry] of Object.entries(config.scripts)) {
    const command =
      typeof entry.command === 'string'
        ? entry.command
        : platform === 'win32'
          ? entry.command.windows
          : entry.command.linux
    if (!command) continue

    if (entry.cwd !== undefined) {
      // Resolved against "." and compared the same way: the answer does not depend on the base.
      const target = resolve('.', entry.cwd)
      const inside = relative('.', target)
      if (inside.startsWith('..') || isAbsolute(inside)) {
        throw new Error(`${fileName} 中脚本 ${name} 的 cwd 必须在项目目录内：${entry.cwd}`)
      }
    }

    const ports = entry.ports ?? (entry.port ? [entry.port] : inferNpmPorts(command))
    if (typeof entry.health === 'string' && ports.length === 0) {
      throw new Error(`${fileName} 中脚本 ${name} 设置了 health，但不知道端口：请同时填写 port`)
    }
    if (
      entry.health &&
      typeof entry.health === 'object' &&
      entry.health.type === 'http' &&
      !entry.health.port &&
      ports.length === 0
    ) {
      throw new Error(
        `${fileName} 中脚本 ${name} 设置了 http health，但不知道端口：请同时填写 port`
      )
    }

    const healthConfig: ScriptHealthConfig | undefined =
      typeof entry.health === 'string'
        ? ports.length > 0
          ? { type: 'http', path: entry.health, port: ports[0] }
          : undefined
        : entry.health

    scripts.push({
      id: `custom:${name}`,
      name,
      source: 'custom',
      command,
      ...(entry.cwd ? { cwd: entry.cwd } : {}),
      ...(entry.description ? { description: entry.description } : {}),
      ...(ports.length > 0 ? { ports } : {}),
      ...(ports.length > 0 && entry.ports === undefined && entry.port === undefined
        ? { portsInferred: true }
        : {}),
      ...(typeof entry.health === 'string' ? { healthPath: entry.health } : {}),
      ...(healthConfig ? { healthConfig } : {}),
      ...(entry.portConflictPolicy ? { portConflictPolicy: entry.portConflictPolicy } : {}),
      ...(entry.env && Object.keys(entry.env).length > 0 ? { env: entry.env } : {})
    })
  }
  return scripts
}

/**
 * Custom scripts from the project's optional `.devhub.yaml`. Errors say where the file is
 * wrong, so the other detectors still contribute (see `detectScripts`).
 */
export function createConfigDetector({ platform }: { platform: NodeJS.Platform }): ScriptDetector {
  return {
    source: 'custom',

    async detect(dir) {
      const { fileName, text } = await readProjectConfigFile(dir)
      if (text === null) return []
      return configScriptsOf(parseProjectConfig(text, fileName), platform, fileName)
    }
  }
}
