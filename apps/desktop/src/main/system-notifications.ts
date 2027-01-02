import { Notification } from 'electron'
import { portConflictNotice, type DevhubEvent } from '@devhub/shared'

/** A script blocked repeatedly (a batch step retrying, a scheduled task) is one notification. */
export const dedupeWindowMs = 15_000

export interface RunBlockedNotifierDeps {
  /** Raises one notification; clicking it focuses the window. */
  show: (notice: { title: string; body: string }, onClick: () => void) => void
  /** False on a desktop session without a notification daemon (Ubuntu with no notifier). */
  isSupported: () => boolean
  onActivate: () => void
  now?: () => number
}

/**
 * Turns `run-blocked` core events into system notifications. The core emits the event whoever
 * asked for the start, so a phone or PWA that hits a conflict still notifies this machine.
 * The in-app notification centre is fed separately by the renderer.
 */
export function createRunBlockedNotifier(
  deps: RunBlockedNotifierDeps
): (event: DevhubEvent) => void {
  const lastShownAt = new Map<string, number>()
  const now = deps.now ?? Date.now
  return (event) => {
    if (event.type !== 'run-blocked' || !deps.isSupported()) return
    const key = `${event.projectId}:${event.scriptId}`
    const previous = lastShownAt.get(key)
    if (previous !== undefined && now() - previous < dedupeWindowMs) return
    lastShownAt.set(key, now())
    deps.show(portConflictNotice(event), deps.onActivate)
  }
}

/** Mounts the notifier on the core event stream; returns a function that detaches it again. */
export function subscribeSystemNotifications(
  subscribe: (listener: (event: DevhubEvent) => void) => () => void,
  onActivate: () => void
): () => void {
  const onEvent = createRunBlockedNotifier({
    isSupported: () => Notification.isSupported(),
    show: (notice, onClick) => {
      const notification = new Notification(notice)
      notification.once('click', onClick)
      notification.show()
    },
    onActivate
  })
  return subscribe(onEvent)
}
