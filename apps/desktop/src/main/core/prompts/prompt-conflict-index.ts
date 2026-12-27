export interface PromptConflictIndexEntry {
  path: string
  stages: (1 | 2 | 3)[]
}

export function validatePromptConflictPath(path: string): void {
  if (path === 'devhub-prompts.yaml') return
  const parts = path.split('/')
  if (
    parts[0] !== 'prompts' ||
    parts.length < 2 ||
    !path.toLowerCase().endsWith('.md') ||
    parts.some(
      (part) =>
        !part ||
        part === '.' ||
        part === '..' ||
        /[\\:*?"<>|]/.test(part) ||
        /[. ]$/.test(part) ||
        /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)
    )
  ) {
    throw new Error('Unsafe prompt conflict path')
  }
}

export function parsePromptConflictIndex(output: string): PromptConflictIndexEntry[] {
  if (output && !output.endsWith('\0')) throw new Error('Invalid Git conflict index')
  const entries = new Map<string, PromptConflictIndexEntry>()
  for (const record of output.split('\0')) {
    if (!record) continue
    const match = /^100(?:644|755) [a-f0-9]{40,64} ([123])\t([\s\S]+)$/.exec(record)
    if (!match) throw new Error('Invalid Git conflict index')
    const path = match[2]!
    validatePromptConflictPath(path)
    const stage = Number(match[1]) as 1 | 2 | 3
    const entry = entries.get(path) ?? { path, stages: [] }
    if (entry.stages.includes(stage)) throw new Error('Duplicate Git conflict stage')
    entry.stages.push(stage)
    entries.set(path, entry)
  }
  return [...entries.values()]
}
