const booleanKeys = new Set([
  'core.filemode',
  'core.logallrefupdates',
  'core.ignorecase',
  'core.precomposeunicode',
  'core.symlinks'
])

export function validatePromptGitConfig(config: string): void {
  for (const entry of config.split('\0')) {
    if (!entry) continue
    const separator = entry.indexOf('\n')
    if (separator < 1) throw new Error('Invalid local Git configuration')
    const key = entry.slice(0, separator).toLowerCase()
    const value = entry.slice(separator + 1).toLowerCase()
    const safe =
      (key === 'core.repositoryformatversion' && value === '0') ||
      (key === 'core.bare' && value === 'false') ||
      (booleanKeys.has(key) && (value === 'true' || value === 'false'))
    if (!safe) throw new Error('Unsupported local Git configuration')
  }
}

export function validatePromptGitIndex(index: string): void {
  if (index && !index.endsWith('\0')) throw new Error('Invalid Git index')
  for (const entry of index.split('\0')) {
    if (!entry) continue
    if (!/^[A-RT-Z] [\s\S]+$/.test(entry)) throw new Error('Unsupported Git index flags')
  }
}
