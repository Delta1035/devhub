interface Member {
  key: string
  start: number
  valueStart: number
  valueEnd: number
}

// JSON.parse validates the complete document; this scanner retains original byte ranges.
function stringEnd(source: string, start: number): number {
  let index = start + 1
  while (index < source.length) {
    if (source[index] === '\\') index += 2
    else if (source[index++] === '"') return index
  }
  throw new Error('MCP_CONFIG_INVALID')
}
function valueEnd(source: string, start: number): number {
  if (source[start] === '"') return stringEnd(source, start)
  if (source[start] !== '{' && source[start] !== '[') {
    let index = start
    while (index < source.length && !/[\s,}\]]/.test(source[index]!)) index++
    return index
  }
  const stack: string[] = []
  let index = start
  while (index < source.length) {
    const char = source[index]!
    if (char === '"') {
      index = stringEnd(source, index)
      continue
    }
    if (char === '{' || char === '[') stack.push(char)
    if (char === '}' || char === ']') {
      stack.pop()
      if (stack.length === 0) return index + 1
    }
    index++
  }
  throw new Error('MCP_CONFIG_INVALID')
}
function members(source: string, start: number): { values: Member[]; close: number } {
  if (source[start] !== '{') throw new Error('MCP_CONFIG_INVALID')
  const values: Member[] = []
  let index = start + 1
  const skip = (): void => {
    while (/\s/.test(source[index] ?? '') && index < source.length) index++
  }
  skip()
  while (source[index] !== '}') {
    const memberStart = index
    const keyEnd = stringEnd(source, index)
    const key = JSON.parse(source.slice(index, keyEnd)) as string
    index = keyEnd
    skip()
    index++
    skip()
    const valueStart = index
    index = valueEnd(source, index)
    values.push({ key, start: memberStart, valueStart, valueEnd: index })
    skip()
    if (source[index] === ',') {
      index++
      skip()
    }
  }
  return { values, close: index }
}

export function updateClaudeMcp(
  source: string | null,
  name: string,
  value: unknown | null
): string {
  const text = source ?? '{}'
  const parsed = JSON.parse(text) as unknown
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw new Error('MCP_CONFIG_INVALID')
  const rootStart = text.search(/\S/)
  const root = members(text, rootStart)
  const sections = root.values.filter((entry) => entry.key === 'mcpServers')
  if (sections.length > 1) throw new Error('MCP_CONFIG_INVALID')
  if (!sections.length) {
    if (value === null) throw new Error('MCP_CONFIG_CHANGED')
    const insertion = `${root.values.length ? ',' : ''}\n  "mcpServers": {${JSON.stringify(name)}: ${JSON.stringify(value)}}\n`
    return text.slice(0, root.close) + insertion + text.slice(root.close)
  }
  const section = sections[0]!
  const entries = members(text, section.valueStart)
  if (new Set(entries.values.map((entry) => entry.key)).size !== entries.values.length)
    throw new Error('MCP_CONFIG_INVALID')
  const preserved = entries.values
    .filter((entry) => entry.key !== name)
    .map((entry) => text.slice(entry.start, entry.valueEnd))
  if (value !== null) preserved.push(`${JSON.stringify(name)}: ${JSON.stringify(value)}`)
  const replacement = `{${preserved.length ? `\n    ${preserved.join(',\n    ')}\n  ` : ''}}`
  return text.slice(0, section.valueStart) + replacement + text.slice(section.valueEnd)
}
