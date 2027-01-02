import { useEffect } from 'react'
import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult
} from '@tanstack/react-query'
import {
  portConflictNotice,
  startScriptWithPortPolicy,
  type Run,
  type StartScriptInput
} from '@devhub/shared'
import { api, events } from '@renderer/api'
import { notify } from '@renderer/lib/notifications'
import { applyHealthEvent } from './use-run-health'
import { refreshHistory } from './use-run-history'
export { PortConflictError, type StartScriptInput } from '@devhub/shared'

const runsKey = ['runs'] as const

export function useRuns(): UseQueryResult<Run[]> {
  return useQuery({ queryKey: runsKey, queryFn: () => api.listRuns() })
}

/** Keeps the runs cache in sync with pushed events. Mount once, near the app root. */
export function useRunEventsSync(): void {
  const queryClient = useQueryClient()

  useEffect(
    () =>
      events.subscribe((event) => {
        if (event.type === 'run-updated') {
          queryClient.setQueryData<Run[]>(runsKey, (runs = []) => {
            const others = runs.filter((run) => run.id !== event.run.id)
            return [...others, event.run]
          })
        } else if (event.type === 'history-updated') {
          refreshHistory(queryClient, event.projectId, event.scriptId)
        } else if (event.type === 'run-removed') {
          queryClient.setQueryData<Run[]>(runsKey, (runs = []) =>
            runs.filter((run) => run.id !== event.runId)
          )
        } else if (event.type === 'run-health') {
          applyHealthEvent(queryClient, event)
        } else if (event.type === 'run-blocked') {
          // No toast: the script row already shows the conflict inline, and the host raises the
          // system notification. This only leaves a record in the title-bar bell.
          const notice = portConflictNotice(event)
          notify.warning(notice.body, notice.title, false)
        } else if (event.type === 'session-recovery-updated') {
          void queryClient.invalidateQueries({ queryKey: ['session-recovery'] })
          void queryClient.invalidateQueries({ queryKey: ['orphaned-runs'] })
        }
      }),
    [queryClient]
  )
}

// Mutations need no cache updates: the core pushes run-updated / run-removed events.

export function useStartScript(): UseMutationResult<Run, Error, StartScriptInput> {
  return useMutation({
    mutationFn: (input) => startScriptWithPortPolicy(api, input)
  })
}

export function useStopRun(): UseMutationResult<void, Error, string> {
  return useMutation({ mutationFn: (runId) => api.stopRun(runId) })
}

export function useRestartRun(): UseMutationResult<Run, Error, string> {
  return useMutation({ mutationFn: (runId) => api.restartRun(runId) })
}

export function useRemoveRun(): UseMutationResult<void, Error, string> {
  return useMutation({ mutationFn: (runId) => api.removeRun(runId) })
}
