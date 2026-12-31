import { describe, expect, it, vi } from 'vitest'
import { createListenerEnumerator, parseSsListeners, parseWindowsListeners } from './port-inventory'
import type { PortExecFile } from './port-processes'

describe('TCP listener parsing', () => {
  it('preserves shared listeners, addresses and unknown owners', () => {
    expect(
      parseSsListeners(
        'LISTEN 0 511 127.0.0.1:8080 0.0.0.0:* users:(("node",pid=123,fd=4),("other",pid=124,fd=5))\nLISTEN 0 511 [::]:8080 [::]:*\n'
      )
    ).toEqual([
      {
        port: 8080,
        address: '127.0.0.1',
        owners: [
          { pid: 123, name: 'node' },
          { pid: 124, name: 'other' }
        ],
        complete: true
      },
      { port: 8080, address: '[::]', owners: [], complete: false }
    ])
    expect(() => parseSsListeners('garbled')).toThrow()
    expect(parseSsListeners('')).toEqual([])
  })
  it('parses Windows listeners with unavailable process names', () => {
    expect(
      parseWindowsListeners(
        JSON.stringify([
          { port: 80, address: '::', pid: 4, name: 'System' },
          { port: 80, address: '0.0.0.0', pid: 20, name: null }
        ])
      )
    ).toEqual([
      { port: 80, address: '::', owners: [{ pid: 4, name: 'System' }], complete: true },
      { port: 80, address: '0.0.0.0', owners: [{ pid: 20, name: null }], complete: false }
    ])
  })
  it.each(['linux', 'win32'] as const)(
    'uses the correct platform command on %s',
    async (platform) => {
      const exec = vi.fn<PortExecFile>(async () => ({ stdout: platform === 'linux' ? '' : '[]' }))
      expect(await createListenerEnumerator(platform, exec)()).toEqual([])
      expect(exec.mock.calls[0]?.[0]).toBe(platform === 'linux' ? 'ss' : 'powershell.exe')
    }
  )
})
