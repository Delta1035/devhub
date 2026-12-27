import { describe, expect, it } from 'vitest'
import { parsePromptMarkdown } from './markdown-preview'

describe('prompt Markdown preview', () => {
  it('parses Markdown while treating HTML and image content as inert text', () => {
    const result = parsePromptMarkdown(
      '# Heading\n\n**strong** ![alt](https://example.test/track.png) <script>alert(1)</script>'
    )
    const json = JSON.stringify(result)
    expect(json).toContain('h1')
    expect(json).toContain('strong')
    expect(json).toContain('alt')
    expect(json).not.toContain('example.test')
    expect(json).not.toContain('"tag":"img"')
    expect(json).not.toContain('"tag":"script"')
  })
})
