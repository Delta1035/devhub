import { z } from 'zod'
import { healthPathSchema } from './health'

/** Where a script was discovered. Each source maps to one detector in the desktop main process. */
export const scriptSourceSchema = z.enum(['npm', 'maven', 'gradle', 'custom', 'go', 'python'])
export type ScriptSource = z.infer<typeof scriptSourceSchema>

/** Whether starting a script may stop this instance's managed runs that hold its ports. */
export const portConflictPolicySchema = z.enum(['error', 'terminate'])
export type PortConflictPolicy = z.infer<typeof portConflictPolicySchema>

/** Name of an environment variable set from `.devhub.yaml`. */
export const envKeySchema = z
  .string()
  .max(100)
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, '变量名只能包含字母、数字和下划线，且不能以数字开头')

/** Environment variables and their values, as written in a config file. */
export const envValuesSchema = z.record(envKeySchema, z.string().max(10_000))
export type EnvValues = z.infer<typeof envValuesSchema>

/**
 * What happens when a script is started while it is already running. DevHub keeps one run per
 * script (see `runSchema`), so a second process is never started.
 */
export const duplicatePolicySchema = z.enum(['error', 'restart', 'reuse'])
export type DuplicatePolicy = z.infer<typeof duplicatePolicySchema>

/**
 * How scripts of a project are started (`.devhub.yaml`, `start`). A field that is absent follows
 * the machine-wide settings, so the file only records what this project does differently.
 */
export const projectStartSchema = z
  .object({
    /** Set to false to start without checking whether the script's ports are taken. */
    checkPorts: z.boolean().optional(),
    /** `error` refuses, `restart` stops the running process first, `reuse` keeps it. */
    duplicate: duplicatePolicySchema.optional()
  })
  .strict()
export type ProjectStart = z.infer<typeof projectStartSchema>

/**
 * Change to a project's `start` overrides. `null` removes an override, so the field follows the
 * settings again; a field that is absent from the patch stays as written.
 */
export const projectStartPatchSchema = z
  .object({
    checkPorts: z.boolean().nullable().optional(),
    duplicate: duplicatePolicySchema.nullable().optional()
  })
  .strict()
export type ProjectStartPatch = z.infer<typeof projectStartPatchSchema>

/** What the core does when a script is started. */
export interface StartBehavior {
  checkPorts: boolean
  duplicate: DuplicatePolicy
}

/**
 * The project's `.devhub.yaml` wins over the machine-wide defaults (ADR 0042). `overrides` may be
 * missing altogether: an older host does not report what its scripts' config files say.
 */
export function resolveStartBehavior(
  defaults: StartBehavior,
  overrides?: ProjectStart
): StartBehavior {
  return {
    checkPorts: overrides?.checkPorts ?? defaults.checkPorts,
    duplicate: overrides?.duplicate ?? defaults.duplicate
  }
}

/** Project-wide environment variables for every script of the project (`.devhub.yaml`, `env`). */
export const projectEnvSchema = z
  .object({
    /** False gives scripts only these variables plus the few the system needs to start them. */
    inherit: z.boolean().optional(),
    values: envValuesSchema.default({})
  })
  .strict()
export type ProjectEnv = z.infer<typeof projectEnvSchema>

/** Environment variables a script starts with, resolved from the project's config. */
export const resolvedEnvSchema = z.object({
  inherit: z.boolean(),
  values: envValuesSchema
})
export type ResolvedEnv = z.infer<typeof resolvedEnvSchema>
export const defaultResolvedEnv = (): ResolvedEnv => ({ inherit: true, values: {} })

/** A runnable command inside a project, either auto-detected or user-defined. */
export const scriptHealthConfigSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('http'),
    path: healthPathSchema,
    port: z.number().int().min(1).max(65535).optional()
  }),
  z.object({
    type: z.literal('output'),
    pattern: z.string().trim().min(1).max(200),
    regex: z.boolean().optional()
  }),
  z.object({
    type: z.literal('ports'),
    ports: z.array(z.number().int().min(1).max(65535)).min(1)
  }),
  z.object({
    type: z.literal('alive'),
    delayMs: z.number().int().min(500).max(30000).optional()
  })
])
export type ScriptHealthConfig = z.infer<typeof scriptHealthConfigSchema>

export const scriptConfigHealthSchema = z.union([healthPathSchema, scriptHealthConfigSchema])
export type ScriptConfigHealth = z.infer<typeof scriptConfigHealthSchema>

export const scriptSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  source: scriptSourceSchema,
  command: z.string().min(1),
  cwd: z.string().optional(),
  /** Human-readable detail, e.g. the raw npm script body. */
  description: z.string().optional(),
  /** Ports the script is expected to listen on, checked before it starts. */
  ports: z.array(z.number().int().min(1).max(65535)).optional(),
  /** Inferred ports can be checked, but must never authorize stopping their listeners. */
  portsInferred: z.literal(true).optional(),
  /** HTTP path checked on the first port to decide readiness; otherwise the ports are. */
  healthPath: healthPathSchema.optional(),
  /** Multi-modal health/readiness configuration. */
  healthConfig: scriptHealthConfigSchema.optional(),
  /** Overrides the host setting for this script; absent means inherit. */
  portConflictPolicy: portConflictPolicySchema.optional(),
  /** Variables from the project config; they override the project-wide ones. */
  env: envValuesSchema.optional()
})
export type Script = z.infer<typeof scriptSchema>

/** A port a script needs that something else already listens on. */
export const portConflictSchema = z.object({
  port: z.number().int(),
  /** The listening process, when the OS tells us. */
  pid: z.number().int().nullable(),
  processName: z.string().nullable()
})
export type PortConflict = z.infer<typeof portConflictSchema>

export interface StartScriptOptions {
  /** Start even though a port the script needs is taken (the user chose "start anyway"). */
  ignorePortConflicts?: boolean
}

/** A detector that failed (e.g. malformed package.json); other detectors still contribute. */
export const scriptWarningSchema = z.object({
  source: scriptSourceSchema,
  message: z.string()
})
export type ScriptWarning = z.infer<typeof scriptWarningSchema>

/** Result of scanning a project directory. `missing` means the directory no longer exists. */
export const projectScriptsSchema = z.object({
  status: z.enum(['ok', 'missing']),
  scripts: z.array(scriptSchema),
  warnings: z.array(scriptWarningSchema),
  /** Read with the settings to know whether starting checks ports (ADR 0042). */
  start: projectStartSchema.optional()
})
export type ProjectScripts = z.infer<typeof projectScriptsSchema>

/** Interactive shells a user can open in a project's terminal panel. */
export const builtinShellIdSchema = z.enum([
  'git-bash',
  'pwsh',
  'powershell',
  'cmd',
  'bash',
  'zsh',
  'fish',
  'sh'
])

/** Ids of shells the user added in settings. */
export const customShellIdSchema = z.string().regex(/^custom-[a-z0-9]{1,24}$/)

export const shellIdSchema = z.union([builtinShellIdSchema, customShellIdSchema])
export type ShellId = z.infer<typeof shellIdSchema>

export const shellInfoSchema = z.object({ id: shellIdSchema, name: z.string() })
export type ShellInfo = z.infer<typeof shellInfoSchema>

export const runStatusSchema = z.enum(['running', 'stopping', 'exited'])
export type RunStatus = z.infer<typeof runStatusSchema>

const runBaseSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  /** Tab label: the script name, or "终端 N" for a shell. */
  title: z.string().min(1),
  /** What runs: the script's command line, or the shell executable. */
  command: z.string().min(1),
  status: runStatusSchema,
  pid: z.number().int(),
  /** Null while running, or when the process was force-killed without reporting a code. */
  exitCode: z.number().int().nullable(),
  /** True when the run ended because the user stopped it (not a crash or normal exit). */
  stopped: z.boolean(),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().optional()
})

/**
 * One process in a terminal tab: a detected script (DevHub keeps the latest run per script;
 * starting it again replaces an exited run) or an interactive shell (any number per project).
 */
export const runSchema = z.discriminatedUnion('kind', [
  runBaseSchema.extend({ kind: z.literal('script'), scriptId: z.string().min(1) }),
  runBaseSchema.extend({ kind: z.literal('shell'), shellId: shellIdSchema })
])
export type Run = z.infer<typeof runSchema>

/** A command, or one per platform (`mvnw.cmd …` on Windows, `./mvnw …` on Linux). */
const configCommandSchema = z.union([
  z.string().trim().min(1),
  z
    .object({ windows: z.string().trim().min(1), linux: z.string().trim().min(1) })
    .partial()
    .refine((command) => command.windows || command.linux, '至少填写 windows 或 linux')
])

/** Schema of the optional `.devhub.yaml` file committed in a managed project. */
export const projectConfigSchema = z
  .object({
    scripts: z
      .record(
        z.string().trim().min(1).max(60),
        z
          .object({
            command: configCommandSchema,
            /** Relative to the project; must stay inside it. */
            cwd: z.string().optional(),
            description: z.string().optional(),
            /** Ports checked before starting; inferred from the command when omitted. */
            port: z.number().int().min(1).max(65535).optional(),
            ports: z.array(z.number().int().min(1).max(65535)).optional(),
            /** HTTP path or health config to decide readiness. */
            health: scriptConfigHealthSchema.optional(),
            /** Overrides the host's port conflict policy for this script. */
            portConflictPolicy: portConflictPolicySchema.optional(),
            /** Environment variables for this script; they override the project-wide ones. */
            env: envValuesSchema.optional()
          })
          .strict()
      )
      .default({}),
    /** Environment variables for every script of the project. */
    env: projectEnvSchema.optional(),
    /** How scripts of the project are started. */
    start: projectStartSchema.optional()
  })
  .strict()
export type ProjectConfig = z.infer<typeof projectConfigSchema>

/** The `start` overrides a project's config file declares; unset fields follow the settings. */
export function projectStartOf(config: ProjectConfig): ProjectStart {
  return config.start ?? {}
}

/** The `env` section of a config, with defaults filled in. */
export function projectEnvOf(config: ProjectConfig): ResolvedEnv {
  return { inherit: config.env?.inherit ?? true, values: config.env?.values ?? {} }
}

/** Change to the structured parts of a project's config; other parts of the file are kept. */
export const projectConfigPatchSchema = z
  .object({
    // Written out instead of `partial()`: a default would turn "not in the patch" into a value.
    start: projectStartPatchSchema.optional(),
    env: z
      .object({ inherit: z.boolean().optional(), values: envValuesSchema.optional() })
      .strict()
      .optional()
  })
  .strict()
export type ProjectConfigPatch = z.infer<typeof projectConfigPatchSchema>

/** Result of checking the text of a `.devhub.yaml`. */
export const projectConfigValidationSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), config: projectConfigSchema }),
  z.object({ ok: z.literal(false), error: z.string() })
])
export type ProjectConfigValidation = z.infer<typeof projectConfigValidationSchema>

/** A project's `.devhub.yaml` as it is on disk. `config` is null when the file is not valid. */
export const projectConfigFileSchema = z.object({
  /** Absolute path: the file that exists, or `.devhub.yaml` when there is none. */
  path: z.string(),
  exists: z.boolean(),
  content: z.string(),
  config: projectConfigSchema.nullable(),
  /** Why the file on disk is not valid; null when it is. */
  error: z.string().nullable()
})
export type ProjectConfigFile = z.infer<typeof projectConfigFileSchema>

/**
 * A process DevHub started in an earlier session that is still alive, because DevHub crashed
 * or was killed before it could stop it.
 */
export const orphanedRunSchema = z.object({
  pid: z.number().int(),
  projectId: z.string(),
  title: z.string(),
  command: z.string(),
  startedAt: z.iso.datetime()
})
export type OrphanedRun = z.infer<typeof orphanedRunSchema>

/** External editors/IDEs DevHub can open a project in. */
export const editorIdSchema = z.enum(['vscode', 'idea'])
export type EditorId = z.infer<typeof editorIdSchema>

export const editorInfoSchema = z.object({
  id: editorIdSchema,
  name: z.string(),
  /** False when no installation was found on this machine. */
  available: z.boolean(),
  /** The executable that will be launched, if any. */
  path: z.string().nullable(),
  /** True when `path` comes from the user's settings rather than auto-detection. */
  custom: z.boolean()
})
export type EditorInfo = z.infer<typeof editorInfoSchema>

/** The terminal application a project opens in outside DevHub (Windows Terminal, GNOME Terminal…). */
export const systemTerminalInfoSchema = z.object({
  name: z.string(),
  path: z.string()
})
export type SystemTerminalInfo = z.infer<typeof systemTerminalInfoSchema>

/** A local code directory managed by DevHub. */
export const projectSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** Absolute, normalized directory path. */
  path: z.string().min(1),
  addedAt: z.iso.datetime(),
  /** When the user pinned this project; absent means unpinned. */
  pinnedAt: z.iso.datetime().optional(),
  /** Set when the project was discovered in a workspace; absent for projects added by hand. */
  workspaceId: z.string().min(1).optional()
})
export type Project = z.infer<typeof projectSchema>
