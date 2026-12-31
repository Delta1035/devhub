import { expect, it } from 'vitest'
import { parseProtectedPort } from './protected-ports-model'

it('accepts only valid TCP port numbers', () => {
  expect(parseProtectedPort(' 5432 ')).toBe(5432)
  for (const value of ['', '0', '65536', '-1', '3.5', '1e3', '8080x'])
    expect(parseProtectedPort(value)).toBeNull()
})
