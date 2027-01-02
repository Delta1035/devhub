import type { EnvValues, ResolvedEnv } from '@devhub/shared'

/**
 * Variables a program needs from the system before it can start at all (find executables, a
 * home directory, temp files). Everything else is left out when a project does not inherit the
 * environment. Windows names are compared case-insensitively.
 */
const essentialKeys: Record<'win32' | 'other', readonly string[]> = {
  win32: [
    'systemroot',
    'windir',
    'path',
    'pathext',
    'comspec',
    'temp',
    'tmp',
    'userprofile',
    'appdata',
    'localappdata',
    'programdata',
    'programfiles',
    'programfiles(x86)',
    'commonprogramfiles',
    'systemdrive',
    'homedrive',
    'homepath',
    'username'
  ],
  // POSIX names are case-sensitive.
  other: [
    'PATH',
    'HOME',
    'USER',
    'LOGNAME',
    'SHELL',
    'TERM',
    'LANG',
    'LC_ALL',
    'LC_CTYPE',
    'TMPDIR',
    'DISPLAY',
    'XDG_RUNTIME_DIR',
    'SSH_AUTH_SOCK'
  ]
}

/** The given environment reduced to what a program needs to start. */
export function essentialEnv(
  base: Record<string, string>,
  platform: NodeJS.Platform
): Record<string, string> {
  const keys = platform === 'win32' ? essentialKeys.win32 : essentialKeys.other
  const result: Record<string, string> = {}
  for (const [name, value] of Object.entries(base)) {
    if (keys.includes(platform === 'win32' ? name.toLowerCase() : name)) result[name] = value
  }
  return result
}

/**
 * The environment of a script run: the launch environment (or only its essentials when the
 * project does not inherit it), then the project's variables, then the script's own.
 */
export function scriptEnv(
  base: Record<string, string>,
  platform: NodeJS.Platform,
  project: ResolvedEnv,
  script: EnvValues | undefined
): Record<string, string> {
  const result = project.inherit ? { ...base } : essentialEnv(base, platform)
  // Windows variable names are case-insensitive: PATH replaces Path rather than adding a second one.
  const fold = (name: string): string => (platform === 'win32' ? name.toLowerCase() : name)
  const overridden = new Set(
    [...Object.keys(project.values), ...Object.keys(script ?? {})].map(fold)
  )
  for (const name of Object.keys(result)) {
    if (overridden.has(fold(name))) delete result[name]
  }
  return { ...result, ...project.values, ...script }
}
