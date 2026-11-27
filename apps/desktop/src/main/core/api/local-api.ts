import type { DevhubApi, DevhubEvent } from '@devhub/shared'
import type { ProjectService } from '../projects/project-service'
import type { WorkspaceService } from '../workspaces/workspace-service'
import type { EditorService } from '../editors/editor-service'
import type { SystemTerminalService } from '../terminals/terminal-service'
import type { ScheduleService } from '../schedules/schedule-service'

interface LocalApiDeps {
  projects: ProjectService
  workspaces: WorkspaceService
  editors: EditorService
  systemTerminal: SystemTerminalService
  schedules: ScheduleService
  events: { emit(event: DevhubEvent): void }
}

export function createLocalApi({
  projects,
  workspaces,
  editors,
  systemTerminal,
  schedules,
  events
}: LocalApiDeps): Pick<
  DevhubApi,
  | 'listProjects'
  | 'addProject'
  | 'setProjectPinned'
  | 'removeProject'
  | 'listWorkspaces'
  | 'addWorkspace'
  | 'updateWorkspace'
  | 'removeWorkspace'
  | 'rescanWorkspaces'
  | 'listEditors'
  | 'openInEditor'
  | 'getSystemTerminal'
  | 'openInSystemTerminal'
  | 'listSchedules'
  | 'saveSchedule'
  | 'setScheduleEnabled'
  | 'deleteSchedule'
  | 'runScheduleNow'
> {
  return {
    listProjects: () => projects.list(),
    addProject: (path) => projects.add(path),
    setProjectPinned: async (projectId, pinned) => {
      const project = await projects.setPinned(projectId, pinned)
      events.emit({ type: 'projects-updated' })
      return project
    },
    removeProject: (projectId) => workspaces.removeProject(projectId),
    listWorkspaces: () => workspaces.list(),
    addWorkspace: (path, depth) => workspaces.add(path, depth),
    updateWorkspace: (workspaceId, patch) => workspaces.update(workspaceId, patch),
    removeWorkspace: (workspaceId) => workspaces.remove(workspaceId),
    rescanWorkspaces: () => workspaces.rescanAll(),
    listEditors: () => editors.list(),
    openInEditor: (projectId, editor) => editors.open(projectId, editor),
    getSystemTerminal: () => systemTerminal.get(),
    openInSystemTerminal: (projectId) => systemTerminal.open(projectId),
    listSchedules: () => schedules.list(),
    saveSchedule: (input) => schedules.save(input),
    setScheduleEnabled: (scheduleId, enabled) => schedules.setEnabled(scheduleId, enabled),
    deleteSchedule: (scheduleId) => schedules.remove(scheduleId),
    runScheduleNow: (scheduleId) => schedules.runNow(scheduleId)
  }
}
