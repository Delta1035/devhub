import type { Rectangle } from 'electron'

export interface LinuxBoundsWindow {
  isDestroyed(): boolean
  isVisible(): boolean
  isMinimized(): boolean
  isMaximized(): boolean
  isFullScreen(): boolean
  getBounds(): Rectangle
  setBounds(bounds: Partial<Rectangle>): void
  on(event: string, listener: () => void): unknown
}

export interface LinuxWindowBoundsOptions {
  platform?: NodeJS.Platform
  stabilizeWindowMs?: number
  followUpDelaysMs?: readonly number[]
  maxRestoresPerCycle?: number
  now?: () => number
}

const DEFAULT_STABILIZE_WINDOW_MS = 250
const DEFAULT_FOLLOW_UP_DELAYS_MS = [30, 120] as const
const DEFAULT_MAX_RESTORES_PER_CYCLE = 3

function cloneBounds(bounds: Rectangle): Rectangle {
  return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
}

function boundsEqual(a: Rectangle, b: Rectangle): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

function isNormalState(window: LinuxBoundsWindow): boolean {
  return (
    !window.isDestroyed() &&
    !window.isMinimized() &&
    !window.isMaximized() &&
    !window.isFullScreen()
  )
}

/**
 * Guards against GNOME/Mutter X11 `_GTK_FRAME_EXTENTS` geometry jumps (+32/+42 at 1× scale)
 * when a frameless window is shown or restored from minimize/tray.
 *
 * Tracks the last known normal-state bounds while idle, ignores WM-induced `move`/`resize`
 * events during a brief post-show/restore stabilization window so the jump cannot poison the
 * saved bounds, and restores the saved bounds if they diverge.
 */
export function installLinuxWindowBoundsGuard(
  window: LinuxBoundsWindow,
  options: LinuxWindowBoundsOptions = {}
): void {
  const platform = options.platform ?? process.platform
  if (platform !== 'linux') return

  const stabilizeWindowMs = options.stabilizeWindowMs ?? DEFAULT_STABILIZE_WINDOW_MS
  const followUpDelaysMs = options.followUpDelaysMs ?? DEFAULT_FOLLOW_UP_DELAYS_MS
  const maxRestoresPerCycle = options.maxRestoresPerCycle ?? DEFAULT_MAX_RESTORES_PER_CYCLE
  const now = options.now ?? (() => Date.now())

  let normalBounds: Rectangle | null = null
  let hasShownOnce = false
  let stabilizeUntil = 0
  let restoreAttempts = 0
  let applyingBounds = false
  let pendingTimers: ReturnType<typeof setTimeout>[] = []

  const clearPendingTimers = (): void => {
    for (const timer of pendingTimers) {
      clearTimeout(timer)
    }
    pendingTimers = []
  }

  const cancelStabilization = (): void => {
    stabilizeUntil = 0
    restoreAttempts = 0
    clearPendingTimers()
  }

  const isStabilizing = (): boolean => now() < stabilizeUntil

  const recordNormalBounds = (): void => {
    if (applyingBounds || isStabilizing()) return
    if (!window.isVisible() || !isNormalState(window)) return
    normalBounds = cloneBounds(window.getBounds())
  }

  const restoreBoundsIfNeeded = (): void => {
    if (applyingBounds || !normalBounds || restoreAttempts >= maxRestoresPerCycle) return
    if (!window.isVisible() || !isNormalState(window)) return

    const current = window.getBounds()
    if (boundsEqual(current, normalBounds)) return

    restoreAttempts += 1
    applyingBounds = true
    try {
      window.setBounds(cloneBounds(normalBounds))
    } finally {
      applyingBounds = false
    }
  }

  const beginStabilization = (): void => {
    if (window.isDestroyed()) return
    if (window.isMinimized() || window.isMaximized() || window.isFullScreen()) {
      cancelStabilization()
      return
    }

    if (!normalBounds) {
      normalBounds = cloneBounds(window.getBounds())
      return
    }

    clearPendingTimers()
    stabilizeUntil = now() + stabilizeWindowMs
    restoreAttempts = 0
    restoreBoundsIfNeeded()

    for (const delay of followUpDelaysMs) {
      const timer = setTimeout(() => {
        if (window.isDestroyed() || !isStabilizing()) return
        restoreBoundsIfNeeded()
      }, delay)
      pendingTimers.push(timer)
    }
  }

  const handleGeometryChange = (): void => {
    if (isStabilizing()) {
      restoreBoundsIfNeeded()
      return
    }
    recordNormalBounds()
  }

  window.on('ready-to-show', () => {
    if (!normalBounds && isNormalState(window)) {
      normalBounds = cloneBounds(window.getBounds())
    }
  })

  window.on('show', () => {
    if (!hasShownOnce) {
      hasShownOnce = true
      if (window.isVisible() && isNormalState(window)) {
        normalBounds = cloneBounds(window.getBounds())
      }
      return
    }
    beginStabilization()
  })

  window.on('restore', () => {
    hasShownOnce = true
    beginStabilization()
  })

  window.on('resize', handleGeometryChange)
  window.on('move', handleGeometryChange)

  window.on('maximize', cancelStabilization)
  window.on('enter-full-screen', cancelStabilization)
  window.on('minimize', cancelStabilization)
  window.on('hide', cancelStabilization)
  window.on('closed', cancelStabilization)
}
