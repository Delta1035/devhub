import MarkdownIt from 'markdown-it'

export type MarkdownNode = { tag: string; text?: string; children?: MarkdownNode[] }

const parser = new MarkdownIt({ html: false, linkify: false, typographer: false })
const allowedTags = new Set([
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'blockquote',
  'strong',
  'em',
  's',
  'code',
  'pre',
  'hr',
  'br'
])

export function parsePromptMarkdown(source: string): MarkdownNode[] {
  function build(tokens: ReturnType<typeof parser.parse>): MarkdownNode[] {
    const root: MarkdownNode[] = []
    const stack: MarkdownNode[][] = [root]
    for (const token of tokens) {
      const current = stack[stack.length - 1]!
      if (token.type === 'inline') {
        current.push(...build(token.children ?? []))
      } else if (token.type === 'text' || token.type === 'code_inline' || token.type === 'image') {
        current.push({ tag: token.type === 'code_inline' ? 'code' : 'span', text: token.content })
      } else if (token.type === 'fence' || token.type === 'code_block') {
        current.push({ tag: 'pre', children: [{ tag: 'code', text: token.content }] })
      } else if (token.type === 'softbreak' || token.type === 'hardbreak') {
        current.push({ tag: 'br' })
      } else if (token.nesting === 1) {
        const node: MarkdownNode = {
          tag: allowedTags.has(token.tag) ? token.tag : 'span',
          children: []
        }
        current.push(node)
        stack.push(node.children!)
      } else if (token.nesting === -1) {
        if (stack.length > 1) stack.pop()
      } else if (allowedTags.has(token.tag)) {
        current.push({ tag: token.tag })
      }
    }
    return root
  }
  return build(parser.parse(source, {}))
}
