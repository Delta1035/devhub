interface GitEnvironmentOptions {
  platform: 'win32' | 'linux'
  hooksDir: string
  askpass?: string
  token?: string
}

export function promptGitEnvironment(
  base: NodeJS.ProcessEnv,
  options: GitEnvironmentOptions
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(base)) {
    if (!/^git_/i.test(key) && key.toUpperCase() !== 'DEVHUB_GIT_TOKEN') env[key] = value
  }
  const emptyFile = options.platform === 'win32' ? 'NUL' : '/dev/null'
  env.GIT_CONFIG_NOSYSTEM = '1'
  env.GIT_CONFIG_GLOBAL = emptyFile
  env.GIT_ATTR_NOSYSTEM = '1'
  env.GIT_TERMINAL_PROMPT = '0'
  env.SSH_ASKPASS_REQUIRE = 'never'
  env.GIT_LFS_SKIP_SMUDGE = '1'
  const configuration = [
    ['core.hooksPath', options.hooksDir],
    ['core.fsmonitor', 'false'],
    ['core.attributesFile', emptyFile],
    ['credential.helper', ''],
    ['user.name', 'DevHub'],
    ['user.email', 'devhub@localhost'],
    ['protocol.ext.allow', 'never'],
    ['protocol.file.allow', 'never']
  ]
  env.GIT_CONFIG_COUNT = String(configuration.length)
  configuration.forEach(([key, value], index) => {
    env[`GIT_CONFIG_KEY_${index}`] = key
    env[`GIT_CONFIG_VALUE_${index}`] = value
  })
  if (options.askpass && options.token) {
    env.GIT_ASKPASS = options.askpass
    env.DEVHUB_GIT_TOKEN = options.token
  }
  return env
}

export function redactGitError(message: string, token?: string): string {
  return token ? message.split(token).join('[redacted]') : message
}
