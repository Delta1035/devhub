import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult
} from '@tanstack/react-query'
import type { ProjectConfigFile, ProjectConfigPatch } from '@devhub/shared'
import { api } from '@renderer/api'

const configKey = (projectId: string) => ['projects', projectId, 'config'] as const

/** The project's `.devhub.yaml` as it is on disk. */
export function useProjectConfig(projectId: string): UseQueryResult<ProjectConfigFile> {
  return useQuery({
    queryKey: configKey(projectId),
    queryFn: () => api.readProjectConfig(projectId),
    enabled: projectId !== ''
  })
}

/** Both writers show the saved file at once and rescan the scripts, which come from it. */
function useConfigWriter<T extends { projectId: string }>(
  write: (variables: T) => Promise<ProjectConfigFile>
): UseMutationResult<ProjectConfigFile, Error, T> {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: write,
    onSuccess: (file, { projectId }) => {
      queryClient.setQueryData(configKey(projectId), file)
      void queryClient.invalidateQueries({ queryKey: ['projects', projectId, 'scripts'] })
    }
  })
}

export interface WriteProjectConfigInput {
  projectId: string
  content: string
}

export function useWriteProjectConfig(): UseMutationResult<
  ProjectConfigFile,
  Error,
  WriteProjectConfigInput
> {
  return useConfigWriter(({ projectId, content }) => api.writeProjectConfig(projectId, content))
}

export interface PatchProjectConfigInput {
  projectId: string
  patch: ProjectConfigPatch
}

export function usePatchProjectConfig(): UseMutationResult<
  ProjectConfigFile,
  Error,
  PatchProjectConfigInput
> {
  return useConfigWriter(({ projectId, patch }) => api.patchProjectConfig(projectId, patch))
}
