import { describe, expect, it } from 'vitest'
import type { RecoveryItem, SessionRecoveryState } from '@devhub/shared'
import {
  defaultRecoverySelection,
  describeRecoveryReason,
  formatRestoreOutcome,
  recoveryItemSummary,
  toggleAllRecoveryItems,
  toggleRecoveryItem
} from './recovery-model'

const items: RecoveryItem[] = [
  { id: 'group:g1', kind: 'group', groupId: 'g1', name: '全栈启动' },
  {
    id: 'script:p1:npm:dev',
    kind: 'script',
    projectId: 'p1',
    projectName: 'web',
    scriptId: 'npm:dev',
    title: 'dev',
    command: 'pnpm dev'
  },
  {
    id: 'shell:s1',
    kind: 'shell',
    projectId: 'p1',
    projectName: 'web',
    shellId: 'bash',
    title: '终端 1'
  }
]

describe('recovery-model', () => {
  it('describes update, crash, and restart reasons clearly', () => {
    const base: SessionRecoveryState = {
      reason: 'update',
      previousVersion: '1.12.1',
      currentVersion: '1.12.2',
      savedAt: '2026-12-06T00:00:00.000Z',
      orphanCount: 0,
      items
    }
    expect(describeRecoveryReason(base).description).toContain('v1.12.1 更新到 v1.12.2')
    expect(
      describeRecoveryReason({ ...base, reason: 'crash', orphanCount: 2 }).description
    ).toContain('2 个上次遗留进程')
    expect(describeRecoveryReason({ ...base, reason: 'restart' }).title).toContain('上次退出')
  })

  it('manages selection toggles cleanly', () => {
    const initial = defaultRecoverySelection(items)
    expect(initial.size).toBe(3)

    const unchecked = toggleRecoveryItem(initial, 'group:g1')
    expect(unchecked.has('group:g1')).toBe(false)
    expect(unchecked.size).toBe(2)

    const reselected = toggleAllRecoveryItems(items, unchecked)
    expect(reselected.size).toBe(3)

    const cleared = toggleAllRecoveryItems(items, reselected)
    expect(cleared.size).toBe(0)
  })

  it('summarizes group, script, and shell items', () => {
    expect(recoveryItemSummary(items[0]!)).toEqual({ badge: '批量任务', title: '全栈启动' })
    expect(recoveryItemSummary(items[1]!)).toEqual({
      badge: '脚本',
      title: 'web · dev',
      subtitle: 'pnpm dev'
    })
    expect(recoveryItemSummary(items[2]!)).toEqual({
      badge: '终端',
      title: 'web · 终端 1',
      subtitle: 'bash'
    })
  })

  it('formats restore outcomes for notifications', () => {
    expect(formatRestoreOutcome({ restoredCount: 2, failed: [] }).type).toBe('success')
    expect(
      formatRestoreOutcome({
        restoredCount: 1,
        failed: [{ id: 'a', label: 'web · dev', message: '端口占用' }]
      }).type
    ).toBe('warning')
    expect(
      formatRestoreOutcome({
        restoredCount: 0,
        failed: [{ id: 'a', label: 'web · dev', message: '端口占用' }]
      }).type
    ).toBe('error')
  })
})
