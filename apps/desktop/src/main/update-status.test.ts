import { describe, expect, it, vi } from 'vitest'
import type { UpdateStatus } from '@devhub/shared'
import {
  createUpdaterLogger,
  describeUpdateError,
  installFailureHint,
  nextUpdateStatus,
  updateSupport
} from './update-status'

const now = () => new Date('2026-10-02T12:00:00.000Z')

describe('updateSupport', () => {
  it.each([
    [
      {
        isPackaged: false,
        platform: 'win32' as const,
        appImage: undefined,
        packageType: undefined
      },
      '开发版本不检查更新'
    ],
    [
      { isPackaged: true, platform: 'win32' as const, appImage: undefined, packageType: undefined },
      null
    ],
    [
      {
        isPackaged: true,
        platform: 'linux' as const,
        appImage: '/opt/devhub.AppImage',
        packageType: undefined
      },
      null
    ],
    [
      { isPackaged: true, platform: 'linux' as const, appImage: undefined, packageType: 'deb' },
      null
    ],
    [
      { isPackaged: true, platform: 'linux' as const, appImage: undefined, packageType: undefined },
      '当前 Linux 安装方式不支持自动更新'
    ],
    [
      { isPackaged: true, platform: 'linux' as const, appImage: undefined, packageType: 'rpm' },
      '当前 Linux 安装方式不支持自动更新'
    ]
  ])('%o → %s', (input, expected) => {
    expect(updateSupport(input)).toBe(expected)
  })
})

describe('createUpdaterLogger', () => {
  it('captures error messages in order, forwards logs, and clears the buffer', () => {
    const sink = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    const logger = createUpdaterLogger(sink)
    logger.info('checking')
    logger.warn('retrying')
    logger.debug('ignored')
    logger.error('Error getting authority')
    logger.error('Error checking for authorization')

    expect(sink.info).toHaveBeenCalledWith('[updater]', 'checking')
    expect(sink.warn).toHaveBeenCalledWith('[updater]', 'retrying')
    expect(sink.error).toHaveBeenCalledTimes(2)
    expect(logger.recentErrors()).toBe('Error getting authority\nError checking for authorization')

    logger.clearErrors()
    expect(logger.recentErrors()).toBe('')
  })

  it('bounds the number of retained errors', () => {
    const sink = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    const logger = createUpdaterLogger(sink)
    for (let i = 1; i <= 12; i++) logger.error(`err-${i}`)
    const lines = logger.recentErrors().split('\n')
    expect(lines).toHaveLength(10)
    expect(lines[0]).toBe('err-3')
    expect(lines[9]).toBe('err-12')
  })
})

describe('installFailureHint', () => {
  it('suggests manual dpkg command only for Linux deb packages', () => {
    expect(installFailureHint({ platform: 'linux', packageType: 'deb', version: '1.13.2' })).toBe(
      '可尝试重新安装，或在终端手动执行：sudo dpkg -i ~/.cache/@devhubdesktop-updater/pending/devhub_1.13.2_amd64.deb'
    )
    expect(
      installFailureHint({ platform: 'linux', packageType: undefined, version: '1.13.2' })
    ).toBeUndefined()
    expect(
      installFailureHint({ platform: 'win32', packageType: undefined, version: '1.13.2' })
    ).toBeUndefined()
  })
})

describe('nextUpdateStatus', () => {
  const idle: UpdateStatus = { state: 'idle' }

  it('walks through check, download and ready', () => {
    let status = nextUpdateStatus(idle, { type: 'checking' }, now)
    expect(status).toEqual({ state: 'checking' })
    status = nextUpdateStatus(status, { type: 'available', version: '0.2.0' }, now)
    expect(status).toEqual({ state: 'available', version: '0.2.0' })
    status = nextUpdateStatus(status, { type: 'progress', percent: 41.6 }, now)
    expect(status).toEqual({ state: 'downloading', version: '0.2.0', percent: 42 })
    status = nextUpdateStatus(status, { type: 'downloaded', version: '0.2.0' }, now)
    expect(status).toEqual({ state: 'downloaded', version: '0.2.0' })
  })

  it('records when it found nothing new', () => {
    expect(nextUpdateStatus(idle, { type: 'not-available' }, now)).toEqual({
      state: 'up-to-date',
      checkedAt: '2026-10-02T12:00:00.000Z'
    })
  })

  it('keeps a downloaded update when a periodic check runs again', () => {
    const ready: UpdateStatus = { state: 'downloaded', version: '0.2.0' }
    expect(nextUpdateStatus(ready, { type: 'checking' }, now)).toBe(ready)
    expect(nextUpdateStatus(ready, { type: 'available', version: '0.2.0' }, now)).toBe(ready)
    expect(nextUpdateStatus(ready, { type: 'available', version: '0.3.0' }, now)).toEqual({
      state: 'available',
      version: '0.3.0'
    })
  })

  it('turns errors into a short message with inferred phase', () => {
    expect(
      nextUpdateStatus(
        idle,
        { type: 'error', error: new Error('getaddrinfo ENOTFOUND api.github.com') },
        now
      )
    ).toEqual({ state: 'error', phase: 'check', message: '无法连接 GitHub，请检查网络' })

    expect(
      nextUpdateStatus(
        { state: 'downloading', version: '0.2.0', percent: 30 },
        { type: 'error', error: new Error('disk full') },
        now
      )
    ).toEqual({ state: 'error', phase: 'download', message: 'disk full' })

    expect(
      nextUpdateStatus(
        { state: 'downloaded', version: '1.13.2' },
        {
          type: 'error',
          error: new Error('Command pkexec exited with code 127'),
          stderr: 'Refusing to render service to dead parents.',
          hint: 'manual hint'
        },
        now
      )
    ).toEqual({
      state: 'error',
      phase: 'install',
      version: '1.13.2',
      message: 'Command pkexec exited with code 127（Refusing to render service to dead parents.）',
      hint: 'manual hint'
    })
  })
})

describe('describeUpdateError', () => {
  it('explains a release without update metadata', () => {
    expect(
      describeUpdateError(new Error('Cannot find latest.yml in the latest release artifacts'))
    ).toBe('最新发布中没有更新信息（latest.yml）')
  })

  it('keeps only the first line of other errors', () => {
    expect(describeUpdateError(new Error('boom\n  at stack'))).toBe('boom')
  })

  it('appends non-duplicate stderr summary for exited command errors', () => {
    expect(
      describeUpdateError(new Error('Command pkexec exited with code 127'), {
        phase: 'install',
        stderr:
          'Command pkexec exited with code 127\nError getting authority\nCould not initialize polkit'
      })
    ).toBe(
      'Command pkexec exited with code 127（Error getting authority | Could not initialize polkit）'
    )
  })

  it('uses phase-specific fallback text for empty errors', () => {
    expect(describeUpdateError(new Error('   '), { phase: 'install' })).toBe('安装更新失败')
    expect(describeUpdateError(new Error(''), { phase: 'download' })).toBe('下载更新失败')
    expect(describeUpdateError(new Error(''), { phase: 'check' })).toBe('检查更新失败')
  })
})
