import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DevhubEvent } from '@devhub/shared'

interface FakeNotificationRecord {
  notice: { title: string; body: string }
  show: ReturnType<typeof vi.fn>
  emit: (event: string, ...args: unknown[]) => boolean
}

const mockState = vi.hoisted(() => ({
  instances: [] as FakeNotificationRecord[],
  supported: true
}))

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  class FakeNotification extends EventEmitter {
    static isSupported(): boolean {
      return mockState.supported
    }
    show = vi.fn()
    constructor(readonly notice: { title: string; body: string }) {
      super()
      mockState.instances.push({
        notice,
        show: this.show,
        emit: (event, ...args) => this.emit(event, ...args)
      })
    }
  }
  return { Notification: FakeNotification }
})

import {
  createRunBlockedNotifier,
  dedupeWindowMs,
  subscribeSystemNotifications
} from './system-notifications'

const blocked = (
  overrides: Partial<Extract<DevhubEvent, { type: 'run-blocked' }>> = {}
): DevhubEvent => ({
  type: 'run-blocked',
  reason: 'port-conflict',
  projectId: 'p1',
  scriptId: 'custom:web',
  scriptName: 'web',
  conflicts: [{ port: 5173, pid: 4242, processName: 'node' }],
  ...overrides
})

function harness(options: { supported?: boolean } = {}) {
  let clock = 1_000_000
  const shown: { title: string; body: string; onClick: () => void }[] = []
  const onActivate = vi.fn()
  const onEvent = createRunBlockedNotifier({
    show: (notice, onClick) => shown.push({ ...notice, onClick }),
    isSupported: () => options.supported ?? true,
    onActivate,
    now: () => clock
  })
  return {
    shown,
    onActivate,
    onEvent,
    advance: (ms: number) => {
      clock += ms
    }
  }
}

describe('createRunBlockedNotifier', () => {
  it('shows the conflict text and focuses the window when clicked', () => {
    const h = harness()
    h.onEvent(blocked())
    expect(h.shown).toHaveLength(1)
    expect(h.shown[0]).toMatchObject({
      title: '端口被占用',
      body: '无法启动 web：端口 5173 已被 node（PID 4242）占用'
    })
    h.shown[0]?.onClick()
    expect(h.onActivate).toHaveBeenCalledOnce()
  })

  it('names a failed release differently from a plain conflict', () => {
    const h = harness()
    h.onEvent(blocked({ reason: 'port-release-failed' }))
    expect(h.shown[0]?.body).toBe('web 端口释放失败：端口 5173 已被 node（PID 4242）占用')
  })

  it('collapses repeated blocks of the same script within the dedupe window', () => {
    const h = harness()
    h.onEvent(blocked())
    h.advance(dedupeWindowMs - 1)
    h.onEvent(blocked())
    expect(h.shown).toHaveLength(1)
    h.advance(2)
    h.onEvent(blocked())
    expect(h.shown).toHaveLength(2)
  })

  it('keeps other scripts independent', () => {
    const h = harness()
    h.onEvent(blocked())
    h.onEvent(blocked({ scriptId: 'custom:api', scriptName: 'api' }))
    expect(h.shown).toHaveLength(2)
  })

  it('ignores every other event', () => {
    const h = harness()
    h.onEvent({ type: 'projects-updated' })
    h.onEvent({ type: 'history-updated', projectId: 'p1', scriptId: 'custom:web' })
    expect(h.shown).toHaveLength(0)
  })

  it('degrades to nothing without a notification daemon', () => {
    const h = harness({ supported: false })
    h.onEvent(blocked())
    expect(h.shown).toHaveLength(0)
  })
})

describe('subscribeSystemNotifications', () => {
  beforeEach(() => {
    mockState.instances.length = 0
    mockState.supported = true
  })

  function mount(onActivate = vi.fn()) {
    const listeners = new Set<(event: DevhubEvent) => void>()
    const unsubscribe = vi.fn()
    const detach = subscribeSystemNotifications((cb) => {
      listeners.add(cb)
      return unsubscribe
    }, onActivate)
    return {
      onActivate,
      unsubscribe,
      detach,
      emit: (event: DevhubEvent) => listeners.forEach((cb) => cb(event))
    }
  }

  it('shows a native notification and forwards clicks to onActivate', () => {
    const h = mount()
    h.emit(blocked())
    expect(mockState.instances).toHaveLength(1)
    expect(mockState.instances[0]?.show).toHaveBeenCalledOnce()
    mockState.instances[0]?.emit('click')
    expect(h.onActivate).toHaveBeenCalledOnce()

    h.detach()
    expect(h.unsubscribe).toHaveBeenCalledOnce()
  })

  it('logs a warning when Electron fails to display the notification', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const h = mount()
    h.emit(blocked())
    mockState.instances[0]?.emit('failed', {}, 'toast disabled')
    expect(warn).toHaveBeenCalledWith(
      '[notifications] failed to show system notification:',
      'toast disabled'
    )
    warn.mockRestore()
  })
})
