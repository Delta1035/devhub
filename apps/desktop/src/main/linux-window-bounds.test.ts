import type { Rectangle } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installLinuxWindowBoundsGuard, type LinuxBoundsWindow } from './linux-window-bounds'

interface MockWindowController {
  window: LinuxBoundsWindow
  setBoundsSpy: ReturnType<typeof vi.fn<(bounds: Partial<Rectangle>) => void>>
  emit(event: string): void
  setVisible(visible: boolean): void
  setMinimized(minimized: boolean): void
  setMaximized(maximized: boolean): void
  setFullScreen(fullScreen: boolean): void
  setDestroyed(destroyed: boolean): void
  forceWmBounds(bounds: Rectangle): void
  getCurrentBounds(): Rectangle
}

function createMockWindow(
  initialBounds: Rectangle,
  options: { emitOnSetBounds?: boolean } = {}
): MockWindowController {
  let bounds = { ...initialBounds }
  let visible = false
  let minimized = false
  let maximized = false
  let fullScreen = false
  let destroyed = false
  const listeners = new Map<string, Array<() => void>>()

  const emit = (event: string): void => {
    for (const listener of listeners.get(event) ?? []) {
      listener()
    }
  }

  const setBoundsSpy = vi.fn((next: Partial<Rectangle>) => {
    bounds = {
      x: next.x ?? bounds.x,
      y: next.y ?? bounds.y,
      width: next.width ?? bounds.width,
      height: next.height ?? bounds.height
    }
    if (options.emitOnSetBounds) {
      emit('move')
      emit('resize')
    }
  })

  const window: LinuxBoundsWindow = {
    isDestroyed: () => destroyed,
    isVisible: () => visible,
    isMinimized: () => minimized,
    isMaximized: () => maximized,
    isFullScreen: () => fullScreen,
    getBounds: () => ({ ...bounds }),
    setBounds: setBoundsSpy,
    on: (event, listener) => {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return window
    }
  }

  return {
    window,
    setBoundsSpy,
    emit,
    setVisible: (value) => {
      visible = value
    },
    setMinimized: (value) => {
      minimized = value
    },
    setMaximized: (value) => {
      maximized = value
    },
    setFullScreen: (value) => {
      fullScreen = value
    },
    setDestroyed: (value) => {
      destroyed = value
    },
    forceWmBounds: (next) => {
      bounds = { ...next }
    },
    getCurrentBounds: () => ({ ...bounds })
  }
}

describe('installLinuxWindowBoundsGuard', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('does nothing outside Linux', () => {
    const mock = createMockWindow({ x: 100, y: 100, width: 1100, height: 720 })
    const onSpy = vi.spyOn(mock.window, 'on')

    installLinuxWindowBoundsGuard(mock.window, { platform: 'win32' })
    installLinuxWindowBoundsGuard(mock.window, { platform: 'darwin' })

    expect(onSpy).not.toHaveBeenCalled()
  })

  it('respects initial placement on first show without calling setBounds', () => {
    const mock = createMockWindow({ x: 0, y: 0, width: 1100, height: 720 })
    installLinuxWindowBoundsGuard(mock.window, { platform: 'linux' })

    mock.emit('ready-to-show')
    mock.forceWmBounds({ x: 2155, y: 333, width: 1100, height: 720 })
    mock.setVisible(true)
    mock.emit('show')

    expect(mock.setBoundsSpy).not.toHaveBeenCalled()

    // Subsequent minimize -> restore preserves the placed initial bounds.
    mock.setMinimized(true)
    mock.emit('minimize')
    mock.setMinimized(false)
    mock.forceWmBounds({ x: 2139, y: 323, width: 1132, height: 762 })
    mock.emit('restore')

    expect(mock.setBoundsSpy).toHaveBeenCalledWith({ x: 2155, y: 333, width: 1100, height: 720 })
    expect(mock.getCurrentBounds()).toEqual({ x: 2155, y: 333, width: 1100, height: 720 })
  })

  it('tracks user move and resize and restores after delayed WM jump across cycles', () => {
    const mock = createMockWindow({ x: 2155, y: 333, width: 1100, height: 720 })
    installLinuxWindowBoundsGuard(mock.window, { platform: 'linux' })

    mock.emit('ready-to-show')
    mock.setVisible(true)
    mock.emit('show')

    // User resizes and moves window once idle.
    mock.forceWmBounds({ x: 2200, y: 300, width: 1000, height: 600 })
    mock.emit('move')
    mock.emit('resize')
    expect(mock.setBoundsSpy).not.toHaveBeenCalled()

    // Cycle 1: minimize then restore; window initially maps at 1000x600 then jumps asynchronously (+64/+84 at 2x).
    mock.setMinimized(true)
    mock.emit('minimize')
    mock.setMinimized(false)
    mock.emit('restore')
    expect(mock.setBoundsSpy).not.toHaveBeenCalled()

    vi.advanceTimersByTime(16)
    mock.forceWmBounds({ x: 2168, y: 280, width: 1064, height: 684 })
    mock.emit('move')
    mock.emit('resize')

    expect(mock.setBoundsSpy).toHaveBeenCalledWith({ x: 2200, y: 300, width: 1000, height: 600 })
    expect(mock.getCurrentBounds()).toEqual({ x: 2200, y: 300, width: 1000, height: 600 })

    // Even if WM jumps silently without emitting move/resize before follow-up timer, timer restores it.
    vi.advanceTimersByTime(20)
    mock.forceWmBounds({ x: 2184, y: 290, width: 1032, height: 642 })
    vi.advanceTimersByTime(100)
    expect(mock.getCurrentBounds()).toEqual({ x: 2200, y: 300, width: 1000, height: 600 })

    // Stabilization ends; Cycle 2 still remembers 1000x600 @ (2200,300), not the jumped bounds.
    vi.advanceTimersByTime(300)
    mock.setVisible(false)
    mock.emit('hide')

    mock.setVisible(true)
    mock.forceWmBounds({ x: 2184, y: 290, width: 1032, height: 642 })
    mock.emit('show')

    expect(mock.getCurrentBounds()).toEqual({ x: 2200, y: 300, width: 1000, height: 600 })
  })

  it('does not override maximized or fullscreen windows on restore', () => {
    const mock = createMockWindow({ x: 100, y: 100, width: 1100, height: 720 })
    installLinuxWindowBoundsGuard(mock.window, { platform: 'linux' })

    mock.emit('ready-to-show')
    mock.setVisible(true)
    mock.emit('show')

    // Maximize -> minimize -> restore as maximized.
    mock.setMaximized(true)
    mock.emit('maximize')
    mock.forceWmBounds({ x: 0, y: 27, width: 1920, height: 1053 })
    mock.emit('resize')

    mock.setMinimized(true)
    mock.emit('minimize')
    mock.setMinimized(false)
    mock.emit('restore')
    vi.advanceTimersByTime(300)

    expect(mock.setBoundsSpy).not.toHaveBeenCalled()
    expect(mock.getCurrentBounds()).toEqual({ x: 0, y: 27, width: 1920, height: 1053 })

    // Fullscreen also cancels stabilization immediately.
    mock.setMaximized(false)
    mock.emit('unmaximize')
    mock.setFullScreen(true)
    mock.emit('enter-full-screen')
    mock.forceWmBounds({ x: 0, y: 0, width: 1920, height: 1080 })
    mock.emit('show')
    vi.advanceTimersByTime(300)

    expect(mock.setBoundsSpy).not.toHaveBeenCalled()
  })

  it('caps setBounds retries when WM clamps geometry and handles synchronous setBounds events', () => {
    const mock = createMockWindow(
      { x: 100, y: 100, width: 1100, height: 720 },
      { emitOnSetBounds: true }
    )
    installLinuxWindowBoundsGuard(mock.window, {
      platform: 'linux',
      maxRestoresPerCycle: 3
    })

    mock.emit('ready-to-show')
    mock.setVisible(true)
    mock.emit('show')

    mock.setVisible(false)
    mock.emit('hide')

    // Override setBounds to simulate a WM that clamps x to 105 every time.
    mock.setBoundsSpy.mockImplementation((next) => {
      mock.forceWmBounds({
        x: 105,
        y: next.y ?? 100,
        width: next.width ?? 1100,
        height: next.height ?? 720
      })
      mock.emit('move')
    })

    mock.setVisible(true)
    mock.forceWmBounds({ x: 84, y: 90, width: 1132, height: 762 })
    mock.emit('show')
    vi.advanceTimersByTime(300)

    expect(mock.setBoundsSpy).toHaveBeenCalledTimes(3)
  })

  it('clears pending timers on hide, minimize, and closed', () => {
    const mock = createMockWindow({ x: 100, y: 100, width: 1100, height: 720 })
    installLinuxWindowBoundsGuard(mock.window, { platform: 'linux' })

    mock.emit('ready-to-show')
    mock.setVisible(true)
    mock.emit('show')

    mock.setVisible(false)
    mock.emit('hide')

    mock.setVisible(true)
    mock.emit('show')
    expect(vi.getTimerCount()).toBeGreaterThan(0)

    mock.setVisible(false)
    mock.emit('hide')
    expect(vi.getTimerCount()).toBe(0)

    mock.setVisible(true)
    mock.emit('show')
    expect(vi.getTimerCount()).toBeGreaterThan(0)

    mock.setDestroyed(true)
    mock.emit('closed')
    expect(vi.getTimerCount()).toBe(0)
  })
})
