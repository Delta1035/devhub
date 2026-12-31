import { expect, it } from 'vitest'
import { createOutputChecker } from './output-checker'

it('checks literal and regular expression output and handles missing runs', async () => {
  const check = createOutputChecker({
    output: (id) => {
      if (id !== 'run') throw new Error('missing')
      return { data: 'ready on 8080', end: 13 }
    }
  })
  expect(await check('run', 'ready', false)).toBe(true)
  expect(await check('run', '8\\d+', true)).toBe(true)
  expect(await check('run', '[', true)).toBe(false)
  expect(await check('missing', 'ready', false)).toBe(false)
})
