import { describe, expect, it } from 'vitest'
import { buildUpdateStatusView } from './update-status-view'

describe('buildUpdateStatusView', () => {
  it('labels check, download and install errors by phase', () => {
    expect(buildUpdateStatusView({ state: 'error', message: 'timeout' }).text).toBe(
      '检查失败：timeout'
    )
    expect(buildUpdateStatusView({ state: 'error', phase: 'check', message: 'timeout' }).text).toBe(
      '检查失败：timeout'
    )
    expect(
      buildUpdateStatusView({ state: 'error', phase: 'download', message: 'disk full' }).text
    ).toBe('下载失败：disk full')

    const installError = buildUpdateStatusView({
      state: 'error',
      phase: 'install',
      version: '1.13.2',
      message: 'Command pkexec exited with code 127（Error getting authority）',
      hint: '可尝试重新安装，或在终端手动执行：sudo dpkg -i ~/.cache/@devhubdesktop-updater/pending/devhub_1.13.2_amd64.deb'
    })
    expect(installError.text).toBe(
      '安装失败：Command pkexec exited with code 127（Error getting authority）'
    )
    expect(installError.hint).toContain('sudo dpkg -i')
    expect(installError.showInstall).toBe(true)
    expect(installError.installLabel).toBe('重试安装')
  })

  it('hides retry install when error is not an install failure with a version', () => {
    expect(
      buildUpdateStatusView({ state: 'error', phase: 'install', message: 'boom' }).showInstall
    ).toBe(false)
    expect(
      buildUpdateStatusView({ state: 'error', phase: 'download', message: 'boom' }).showInstall
    ).toBe(false)
  })

  it('shows primary restart action once downloaded', () => {
    const view = buildUpdateStatusView({ state: 'downloaded', version: '1.13.2' })
    expect(view.showInstall).toBe(true)
    expect(view.installLabel).toBe('重启并更新')
    expect(view.showDownload).toBe(false)
  })
})
