import { describe, expect, it } from 'vitest'
import type { ActiveGroup, GroupRunState } from '@devhub/shared'
import { describeGroupMode, groupActions } from './project-group-actions'

const state = (status: GroupRunState['status']): GroupRunState => ({
  groupId: 'g1',
  group: undefined,
  status,
  steps: []
})
const active = (phase: ActiveGroup['phase']): ActiveGroup => ({
  groupId: 'g1',
  phase,
  current: 1,
  total: 3,
  runIds: ['r1']
})

describe('groupActions', () => {
  it('lets a client that may manage start a group that is not active and not stop it', () => {
    expect(groupActions(undefined, undefined, true)).toEqual({
      active: false,
      canStart: true,
      canStop: false,
      lastStatus: null,
      progress: null
    })
  })

  it('only stops a group that is active, however its last execution is recorded', () => {
    for (const status of ['running', 'done', 'failed'] as const) {
      expect(groupActions(active('running'), state(status), true)).toMatchObject({
        active: true,
        canStart: false,
        canStop: true,
        progress: '运行中 1/3'
      })
    }
    expect(groupActions(active('starting'), undefined, true).progress).toBe('启动中 1/3')
    expect(groupActions(active('degraded'), undefined, true).progress).toBe('异常 1/3')
  })

  it('shows how the last execution ended once nothing of the group runs', () => {
    expect(groupActions(undefined, state('failed'), true).lastStatus).toBe('上次运行：失败')
    expect(groupActions(undefined, state('stopped'), true).lastStatus).toBe('上次运行：已停止')
    expect(groupActions(undefined, state('done'), true).lastStatus).toBe('上次运行：已完成')
    expect(groupActions(undefined, state('running'), true).lastStatus).toBeNull()
  })

  it('lets a client without manage only watch', () => {
    expect(groupActions(undefined, undefined, false)).toMatchObject({
      canStart: false,
      canStop: false
    })
    expect(groupActions(active('running'), undefined, false)).toMatchObject({
      canStart: false,
      canStop: false
    })
  })
})

describe('describeGroupMode', () => {
  it('names both modes', () => {
    expect(describeGroupMode('parallel')).toBe('并行启动')
    expect(describeGroupMode('serial')).toBe('串行流水线')
  })
})
