import { describe, expect, it } from 'vitest'
import type { PortConflict } from './domain'
import { portConflictNotice } from './ports'

const conflicts: PortConflict[] = [
  { port: 5173, pid: 4242, processName: 'node' },
  { port: 8080, pid: null, processName: null }
]

describe('portConflictNotice', () => {
  it('uses one title for both the system and the in-app notification', () => {
    expect(
      portConflictNotice({ reason: 'port-conflict', scriptName: 'web', conflicts }).title
    ).toBe('端口被占用')
  })

  it('lists every occupied port with its holder', () => {
    expect(portConflictNotice({ reason: 'port-conflict', scriptName: 'web', conflicts })).toEqual({
      title: '端口被占用',
      body: '无法启动 web：端口 5173 已被 node（PID 4242）占用；端口 8080 已被占用'
    })
  })

  it('says the automatic release failed rather than the port being busy', () => {
    expect(
      portConflictNotice({ reason: 'port-release-failed', scriptName: 'api', conflicts }).body
    ).toBe('api 端口释放失败：端口 5173 已被 node（PID 4242）占用；端口 8080 已被占用')
  })
})
