import { useCallback, useRef, useSyncExternalStore } from 'react'
import { api, events } from '@renderer/api'
import { StepOutput } from './step-output'

/** A run's output as plain text, live, for as long as the caller is subscribed. */
export function useStepOutput(runId: string): string {
  const output = useRef<StepOutput | null>(null)
  // Stable per run: a new function on every render would make React subscribe again, starting a
  // new store that replaces the one whose text is already shown.
  const subscribe = useCallback(
    (notify: () => void) => {
      const store = new StepOutput(
        {
          read: () => api.getRunOutput(runId),
          subscribe: (listener) =>
            events.subscribe((event) => {
              if (event.type === 'run-output' && event.runId === runId) {
                listener(event.offset, event.data)
              }
            })
        },
        notify
      )
      output.current = store
      return () => {
        store.dispose()
        output.current = null
      }
    },
    [runId]
  )
  const getSnapshot = useCallback(() => output.current?.text ?? '', [])
  return useSyncExternalStore(subscribe, getSnapshot)
}
