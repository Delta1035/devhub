import { useEffect } from 'react'
import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult
} from '@tanstack/react-query'
import type {
  RepositoryBindInput,
  RepositoryCloneInput,
  RepositoryConnection,
  RepositoryConnectionInput,
  RepositoryDetail,
  RepositoryQuery,
  RepositoryView,
  WorkItem
} from '@devhub/shared'
import { api, events } from '@renderer/api'

export const repositoryKeys = {
  all: ['repositories'] as const,
  connections: () => [...repositoryKeys.all, 'connections'] as const,
  list: (query: RepositoryQuery) => [...repositoryKeys.all, 'list', query] as const,
  detail: (id: string) => [...repositoryKeys.all, 'detail', id] as const,
  workItems: () => [...repositoryKeys.all, 'work-items'] as const
}

export function useRepositoryConnections(): UseQueryResult<RepositoryConnection[]> {
  return useQuery({
    queryKey: repositoryKeys.connections(),
    queryFn: () => api.listRepositoryConnections()
  })
}

export function useRepositories(query: RepositoryQuery): UseQueryResult<RepositoryView[]> {
  return useQuery({
    queryKey: repositoryKeys.list(query),
    queryFn: () => api.listRepositories(query)
  })
}

export function useRepositoryDetail(repositoryId: string | null): UseQueryResult<RepositoryDetail> {
  return useQuery({
    queryKey: repositoryKeys.detail(repositoryId ?? ''),
    queryFn: () => api.getRepositoryDetail(repositoryId!),
    enabled: Boolean(repositoryId)
  })
}

export function useRepositoryWorkItems(): UseQueryResult<WorkItem[]> {
  return useQuery({
    queryKey: repositoryKeys.workItems(),
    queryFn: () => api.listRepositoryWorkItems()
  })
}

/** Mounted once by the repository workspace; every repository mutation pushes this event. */
export function useRepositoryEventsSync(): void {
  const queryClient = useQueryClient()
  useEffect(
    () =>
      events.subscribe((event) => {
        if (event.type !== 'repositories-updated') return
        void queryClient.invalidateQueries({ queryKey: repositoryKeys.all })
        void queryClient.invalidateQueries({ queryKey: ['projects'] })
      }),
    [queryClient]
  )
}

function useRepositoryMutation<T, V>(
  mutationFn: (value: V) => Promise<T>
): UseMutationResult<T, Error, V> {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: repositoryKeys.all })
      void queryClient.invalidateQueries({ queryKey: ['projects'] })
    }
  })
}

export function useConnectRepository(): UseMutationResult<
  RepositoryConnection,
  Error,
  RepositoryConnectionInput
> {
  return useRepositoryMutation<RepositoryConnection, RepositoryConnectionInput>((input) =>
    api.connectRepositoryAccount(input)
  )
}

export function useDisconnectRepository(): UseMutationResult<void, Error, string> {
  return useRepositoryMutation<void, string>((connectionId) =>
    api.disconnectRepositoryAccount(connectionId)
  )
}

export function useSyncRepository(): UseMutationResult<RepositoryConnection, Error, string> {
  return useRepositoryMutation<RepositoryConnection, string>((connectionId) =>
    api.syncRepositoryAccount(connectionId)
  )
}

export function useCloneRepository(): UseMutationResult<
  RepositoryView,
  Error,
  RepositoryCloneInput
> {
  return useRepositoryMutation<RepositoryView, RepositoryCloneInput>((input) =>
    api.cloneRepository(input)
  )
}

export function useBindRepository(): UseMutationResult<RepositoryView, Error, RepositoryBindInput> {
  return useRepositoryMutation<RepositoryView, RepositoryBindInput>((input) =>
    api.bindRepository(input)
  )
}

export function useUnbindRepository(): UseMutationResult<void, Error, string> {
  return useRepositoryMutation<void, string>((repositoryId) => api.unbindRepository(repositoryId))
}
