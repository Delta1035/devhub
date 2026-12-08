import { describe, expect, it, vi } from 'vitest'
import {
  createProcessCwdReader,
  normalizeOsc7Path,
  Osc7CwdTracker,
  parseWindowsCwdOutput
} from '../process-cwd'

describe('createProcessCwdReader', () => {
  it('reads /proc/<pid>/cwd on linux and ignores missing pids', async () => {
    const readlink = vi.fn(async (target: string) => {
      if (target === '/proc/101/cwd') return '/home/user/other-dir'
      throw new Error('ENOENT')
    })

    const reader = createProcessCwdReader({ platform: 'linux', readlink })
    const result = await reader([101, 202, -1])

    expect(result).toEqual(new Map([[101, '/home/user/other-dir']]))
    expect(readlink).toHaveBeenCalledTimes(2)
  })

  it('parses tabbed pid and cwd lines from windows output', () => {
    const parsed = parseWindowsCwdOutput(
      ['1234\tC:\\Users\\dev\\my project\\', '5678\tD:/work/sub', 'bad-line', ''].join('\r\n')
    )
    expect(parsed).toEqual(
      new Map([
        [1234, 'C:\\Users\\dev\\my project\\'],
        [5678, 'D:\\work\\sub']
      ])
    )
  })

  it('queries windows process cwds via powershell and handles errors gracefully', async () => {
    const execFile = vi.fn(async () => ({
      stdout: '42\tC:\\projects\\app\r\n'
    }))

    const reader = createProcessCwdReader({ platform: 'win32', execFile })
    const result = await reader([42, 99])

    expect(result).toEqual(new Map([[42, 'C:\\projects\\app']]))
    expect(execFile).toHaveBeenCalledWith(
      'powershell.exe',
      expect.arrayContaining(['-NoProfile', '-NonInteractive', '-Command']),
      5000
    )

    const failingReader = createProcessCwdReader({
      platform: 'win32',
      execFile: async () => {
        throw new Error('timeout')
      }
    })
    expect(await failingReader([42])).toEqual(new Map())
  })
})

describe('Osc7CwdTracker', () => {
  it('tracks the latest OSC 7 directory across split chunks on linux', () => {
    const tracker = new Osc7CwdTracker('linux')
    tracker.feed('hello \x1b]7;file://localhost/tmp/first')
    expect(tracker.getCwd()).toBeUndefined()

    tracker.feed(' dir\x07prompt$ ')
    expect(tracker.getCwd()).toBe('/tmp/first dir')

    tracker.feed('\x1b]7;file://myhost/var/log\x1b\\')
    expect(tracker.getCwd()).toBe('/var/log')
  })

  it('normalizes windows drive, msys, and UNC OSC 7 paths', () => {
    expect(normalizeOsc7Path('localhost', '/C:/Users/Alice/repo%201', 'win32')).toBe(
      'C:\\Users\\Alice\\repo 1'
    )
    expect(normalizeOsc7Path('', '/d/code/app', 'win32')).toBe('D:\\code\\app')
    expect(normalizeOsc7Path('fileserver', '/share/team', 'win32')).toBe(
      '\\\\fileserver\\share\\team'
    )
    expect(normalizeOsc7Path('', '/%ZZ', 'linux')).toBeNull()
  })
})
