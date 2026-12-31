import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult
} from '@tanstack/react-query'
import type {
  ListeningPort,
  StopPortRunResult,
  PortProcessSelection,
  PortProcessStopResult
} from '@devhub/shared'
import { api } from '@renderer/api'

const key = ['listening-ports'] as const

export function useListeningPorts(): UseQueryResult<ListeningPort[]> {
  return useQuery({
    queryKey: key,
    queryFn: () => api.listListeningPorts(),
    retry: false,
    refetchOnWindowFocus: false
  })
}

export function useStopPortProcesses(): UseMutationResult<
  PortProcessStopResult,
  Error,
  PortProcessSelection[]
> {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (selection) => api.stopPortProcesses(selection),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: key })
    }
  })
}

export function useReleaseListeningPort(): UseMutationResult<
  StopPortRunResult,
  Error,
  { snapshot: string; runId: string }
> {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ snapshot, runId }) => api.releaseListeningPort(snapshot, runId),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: key })
    }
  })
}
