import type {
  EditorId,
  EditorInfo,
  OrphanedRun,
  PortConflict,
  ProjectConfigFile,
  ProjectConfigPatch,
  ProjectConfigValidation,
  StartScriptOptions,
  Project,
  ProjectScripts,
  Run,
  ShellId,
  ShellInfo,
  SystemTerminalInfo
} from './domain'
import type { RunOutputSnapshot } from './events'
import type { Group, GroupInput, GroupRunState } from './groups'
import type { RunHealth } from './health'
import type {
  PromptDocument,
  PromptQuery,
  PromptView,
  PromptSyncConfigurationInput,
  PromptSyncState,
  PromptConflictSet,
  PromptConflictResolutionInput,
  PromptTransferInspection,
  ClientPromptStatus,
  PromptClient
} from './prompts'
import type { RunHistoryOutput, RunRecord } from './history'
import type {
  SkillBackup,
  SkillClient,
  SkillImportResult,
  SkillRepository,
  SkillView
} from './skills'
import type { McpClient, McpImportResult, McpServer, McpServerView } from './mcp'
import type { RemoteConfigPatch, RemoteState } from './remote'
import type {
  SessionRecoveryRestoreResult,
  SessionRecoverySelection,
  SessionRecoveryState
} from './recovery'
import type {
  RepositoryBindInput,
  RepositoryCloneInput,
  RepositoryConnection,
  RepositoryConnectionInput,
  RepositoryDetail,
  RepositoryQuery,
  RepositoryView,
  WorkItem
} from './repositories'
import type { Settings, SettingsPatch } from './settings'
import type { Schedule, ScheduleInput } from './schedules'
import type { WorkspacePatch, WorkspaceView } from './workspaces'
import type {
  ListeningPort,
  StopPortRunResult,
  PortProcessSelection,
  PortProcessStopResult
} from './ports'

/**
 * The contract between any UI (desktop renderer, future mobile/PWA) and the DevHub core.
 * Transports (Electron IPC today, HTTP + SSE later, ADR 0022) must implement exactly this interface.
 * Every method returns a Promise so the contract stays transport-agnostic.
 */
export interface DevhubApi {
  getAppInfo(): Promise<AppInfo>
  listProjects(): Promise<Project[]>
  /** Registers an existing local directory. `path` must be absolute. */
  addProject(path: string): Promise<Project>
  /** Pins or unpins a project in every client sharing this host. */
  setProjectPinned(projectId: string, pinned: boolean): Promise<Project>
  /** A project discovered in a workspace is also excluded there, so rescans do not re-add it. */
  removeProject(projectId: string): Promise<void>
  /** The project's `.devhub.yaml` as it is on disk (ADR 0008). */
  readProjectConfig(projectId: string): Promise<ProjectConfigFile>
  /** Checks YAML text against the config format without touching any file. */
  validateProjectConfig(content: string): Promise<ProjectConfigValidation>
  /** Replaces the project's `.devhub.yaml`; invalid text is refused and nothing is written. */
  writeProjectConfig(projectId: string, content: string): Promise<ProjectConfigFile>
  /** Changes `start` or `env` in the file, keeping comments and everything else as written. */
  patchProjectConfig(projectId: string, patch: ProjectConfigPatch): Promise<ProjectConfigFile>
  listWorkspaces(): Promise<WorkspaceView[]>
  /** Registers a directory and adds the projects found in it (direct children by default). */
  addWorkspace(path: string, depth?: number): Promise<WorkspaceView>
  /** Changes the scan depth or the excluded paths, then rescans. */
  updateWorkspace(workspaceId: string, patch: WorkspacePatch): Promise<WorkspaceView>
  /** Removes the workspace together with the projects discovered in it. */
  removeWorkspace(workspaceId: string): Promise<void>
  /** Rescans workspaces and removes confirmed-missing hand-added projects. */
  rescanWorkspaces(): Promise<WorkspaceView[]>
  /** Scans the project directory for runnable scripts. Never cached: reflects the files on disk. */
  listScripts(projectId: string): Promise<ProjectScripts>
  /** Starts a detected script. The core resolves the command itself; the UI only sends ids. */
  startScript(projectId: string, scriptId: string, options?: StartScriptOptions): Promise<Run>
  /** Ports the script needs that are already in use; empty when it can start. */
  checkScriptPorts(projectId: string, scriptId: string): Promise<PortConflict[]>
  listListeningPorts(): Promise<ListeningPort[]>
  releaseListeningPort(snapshot: string, runId: string): Promise<StopPortRunResult>
  stopPortProcesses(selection: PortProcessSelection[]): Promise<PortProcessStopResult>
  /**
   * Reports a start the client refused in its own pre-flight, so the host re-checks the ports
   * and notifies whoever owns the machine (`run-blocked`). Silent if the ports are free by then.
   */
  reportPortConflict(projectId: string, scriptId: string): Promise<void>
  /** Shells installed on this machine; the first one is the default. */
  listShells(): Promise<ShellInfo[]>
  /** Opens an interactive shell in the project directory (the default shell when omitted). */
  startShell(projectId: string, shellId?: ShellId): Promise<Run>
  /** Stops the whole process tree; resolves once the process has exited. */
  stopRun(runId: string): Promise<void>
  restartRun(runId: string): Promise<Run>
  /** Processes left running by a previous session that ended abnormally. */
  listOrphanedRuns(): Promise<OrphanedRun[]>
  /** Stops every orphaned process tree and forgets them. */
  killOrphanedRuns(): Promise<void>
  /** Forgets the orphaned processes without stopping them. */
  dismissOrphanedRuns(): Promise<void>
  /** Tasks from the previous session (after update, crash, or restart) eligible for restoration. */
  getSessionRecovery(): Promise<SessionRecoveryState | null>
  /** Re-runs selected groups, scripts, and shells from the previous session (stopping crash orphans first). */
  restoreSessionRecovery(
    selection?: SessionRecoverySelection
  ): Promise<SessionRecoveryRestoreResult>
  /** Dismisses the previous session recovery prompt without restoring. */
  dismissSessionRecovery(): Promise<void>
  /** Active runs plus the latest exited run of each script. */
  listRuns(): Promise<Run[]>
  /** Finished runs of a script, newest first (at most `runHistoryLimit`). */
  listRunHistory(projectId: string, scriptId: string): Promise<RunRecord[]>
  /** Removes ended history and its logs, without affecting a current execution. */
  clearRunHistory(projectId: string, scriptId: string): Promise<void>
  /** Persisted log of a specific history entry; null for old or unavailable logs. */
  getRunHistoryOutput(
    projectId: string,
    scriptId: string,
    runId: string
  ): Promise<RunHistoryOutput | null>
  /** Readiness of every checked run; later changes arrive as `run-health` events. */
  listRunHealth(): Promise<RunHealth[]>
  /** Recent output; combine with `run-output` events through `OutputCursor`. */
  getRunOutput(runId: string): Promise<RunOutputSnapshot>
  /** Sends terminal input (keystrokes) to an active run. */
  writeRunInput(runId: string, data: string): Promise<void>
  /** Resizes the run's pseudo-terminal; ignored once the run has exited. */
  resizeRun(runId: string, cols: number, rows: number): Promise<void>
  /** Forgets an exited run (closes its terminal tab). */
  removeRun(runId: string): Promise<void>
  getSettings(): Promise<Settings>
  /** Validates and applies a partial update; takes effect immediately. */
  updateSettings(patch: SettingsPatch): Promise<Settings>
  listGroups(): Promise<Group[]>
  /** Creates a group (input without id) or replaces an existing one. */
  saveGroup(input: GroupInput): Promise<Group>
  /** Pins or unpins a group in every client sharing this host. */
  setGroupPinned(groupId: string, pinned: boolean): Promise<Group>
  deleteGroup(groupId: string): Promise<void>
  /** Starts every step (parallel) or the first one (serial); progress arrives as events. */
  startGroup(groupId: string): Promise<GroupRunState>
  /** Cancels a running sequence and stops every script of the group. */
  stopGroup(groupId: string): Promise<void>
  /** Latest execution state of each group that has run since DevHub started. */
  listGroupStates(): Promise<GroupRunState[]>
  listSchedules(): Promise<Schedule[]>
  saveSchedule(input: ScheduleInput): Promise<Schedule>
  setScheduleEnabled(scheduleId: string, enabled: boolean): Promise<Schedule>
  deleteSchedule(scheduleId: string): Promise<void>
  runScheduleNow(scheduleId: string): Promise<Schedule>
  /** Editors DevHub knows about and whether each is installed. */
  listEditors(): Promise<EditorInfo[]>
  /** Opens the project directory in the editor, as a separate process DevHub does not manage. */
  openInEditor(projectId: string, editor: EditorId): Promise<void>
  /** The system terminal detected on this machine; null when none was found. */
  getSystemTerminal(): Promise<SystemTerminalInfo | null>
  /** Opens a system terminal window in the project directory, not managed by DevHub. */
  openInSystemTerminal(projectId: string): Promise<void>
  /** Remote access configuration, token and server status (ADR 0022). Never remote. */
  getRemoteState(): Promise<RemoteState>
  /** Saves the change and restarts the remote server. */
  updateRemoteConfig(patch: RemoteConfigPatch): Promise<RemoteState>
  /** Replaces the token; connected devices are disconnected and must reconnect with the new one. */
  regenerateRemoteToken(): Promise<RemoteState>
  listRepositoryConnections(): Promise<RepositoryConnection[]>
  connectRepositoryAccount(input: RepositoryConnectionInput): Promise<RepositoryConnection>
  disconnectRepositoryAccount(connectionId: string): Promise<void>
  syncRepositoryAccount(connectionId: string): Promise<RepositoryConnection>
  listRepositories(query?: RepositoryQuery): Promise<RepositoryView[]>
  getRepositoryDetail(repositoryId: string): Promise<RepositoryDetail>
  listRepositoryWorkItems(connectionId?: string): Promise<WorkItem[]>
  cloneRepository(input: RepositoryCloneInput): Promise<RepositoryView>
  bindRepository(input: RepositoryBindInput): Promise<RepositoryView>
  unbindRepository(repositoryId: string): Promise<void>
  listPrompts(query?: PromptQuery): Promise<PromptView[]>
  savePrompt(input: PromptDocument, expected?: PromptDocument | null): Promise<PromptDocument>
  deletePrompt(id: string, expected?: PromptDocument): Promise<void>
  recordPromptUse(id: string): Promise<void>
  listPromptClients(): Promise<ClientPromptStatus[]>
  importClientPrompt(client: PromptClient): Promise<PromptDocument>
  activateClientPrompt(
    client: PromptClient,
    id: string,
    values: Record<string, string>
  ): Promise<void>
  deactivateClientPrompt(client: PromptClient): Promise<void>
  releaseClientPrompt(client: PromptClient): Promise<void>
  listMcpServers(): Promise<McpServerView[]>
  saveMcpServer(server: McpServer, expected: McpServer | null): Promise<void>
  deleteMcpServer(name: string): Promise<void>
  importMcpServers(client: McpClient): Promise<McpImportResult>
  setMcpServerEnabled(name: string, client: McpClient, enabled: boolean): Promise<void>
  releaseMcpServer(name: string, client: McpClient): Promise<void>
  listSkills(): Promise<SkillView[]>
  importSkills(client: SkillClient): Promise<SkillImportResult>
  installSkill(name: string, source: SkillRepository): Promise<void>
  setSkillEnabled(name: string, client: SkillClient, enabled: boolean): Promise<void>
  releaseSkill(name: string, client: SkillClient): Promise<void>
  updateSkill(name: string): Promise<string>
  uninstallSkill(name: string): Promise<string>
  listSkillBackups(): Promise<SkillBackup[]>
  restoreSkillBackup(id: string): Promise<void>
  getPromptSyncState(): Promise<PromptSyncState>
  configurePromptSync(input: PromptSyncConfigurationInput): Promise<PromptSyncState>
  syncPromptVault(options?: {
    allowCreateBranch?: boolean
    allowLikelySecrets?: boolean
  }): Promise<PromptSyncState>
  archivePromptSyncConflict(): Promise<string>
  listPromptSyncConflicts(): Promise<PromptConflictSet>
  resolvePromptSyncConflicts(input: PromptConflictResolutionInput): Promise<PromptSyncState>
  inspectPromptImport(directory: string): Promise<PromptTransferInspection>
  importPromptVault(directory: string, allowLikelySecrets?: boolean): Promise<number>
  exportPromptVault(parent: string): Promise<string>
}

export interface AppInfo {
  version: string
  platform: string
}

export type DevhubApiMethod = keyof DevhubApi

/** Runtime list of API methods; the type assertion below keeps it in sync with the interface. */
export const devhubApiMethods = [
  'getAppInfo',
  'listProjects',
  'addProject',
  'setProjectPinned',
  'removeProject',
  'readProjectConfig',
  'validateProjectConfig',
  'writeProjectConfig',
  'patchProjectConfig',
  'listWorkspaces',
  'addWorkspace',
  'updateWorkspace',
  'removeWorkspace',
  'rescanWorkspaces',
  'listScripts',
  'startScript',
  'checkScriptPorts',
  'listListeningPorts',
  'releaseListeningPort',
  'stopPortProcesses',
  'reportPortConflict',
  'listShells',
  'startShell',
  'stopRun',
  'restartRun',
  'listRuns',
  'listOrphanedRuns',
  'killOrphanedRuns',
  'dismissOrphanedRuns',
  'getSessionRecovery',
  'restoreSessionRecovery',
  'dismissSessionRecovery',
  'listRunHistory',
  'clearRunHistory',
  'getRunHistoryOutput',
  'listRunHealth',
  'getRunOutput',
  'writeRunInput',
  'resizeRun',
  'removeRun',
  'getSettings',
  'updateSettings',
  'listGroups',
  'saveGroup',
  'setGroupPinned',
  'deleteGroup',
  'startGroup',
  'stopGroup',
  'listGroupStates',
  'listSchedules',
  'saveSchedule',
  'setScheduleEnabled',
  'deleteSchedule',
  'runScheduleNow',
  'listEditors',
  'openInEditor',
  'getSystemTerminal',
  'openInSystemTerminal',
  'getRemoteState',
  'updateRemoteConfig',
  'regenerateRemoteToken',
  'listRepositoryConnections',
  'connectRepositoryAccount',
  'disconnectRepositoryAccount',
  'syncRepositoryAccount',
  'listRepositories',
  'getRepositoryDetail',
  'listRepositoryWorkItems',
  'cloneRepository',
  'bindRepository',
  'unbindRepository',
  'listPrompts',
  'savePrompt',
  'deletePrompt',
  'recordPromptUse',
  'listPromptClients',
  'importClientPrompt',
  'activateClientPrompt',
  'deactivateClientPrompt',
  'releaseClientPrompt',
  'listMcpServers',
  'saveMcpServer',
  'deleteMcpServer',
  'importMcpServers',
  'setMcpServerEnabled',
  'releaseMcpServer',
  'listSkills',
  'importSkills',
  'installSkill',
  'setSkillEnabled',
  'releaseSkill',
  'updateSkill',
  'uninstallSkill',
  'listSkillBackups',
  'restoreSkillBackup',
  'getPromptSyncState',
  'configurePromptSync',
  'syncPromptVault',
  'archivePromptSyncConflict',
  'listPromptSyncConflicts',
  'resolvePromptSyncConflicts',
  'inspectPromptImport',
  'importPromptVault',
  'exportPromptVault'
] as const satisfies readonly DevhubApiMethod[]

type MissingMethods = Exclude<DevhubApiMethod, (typeof devhubApiMethods)[number]>
const assertAllMethodsListed: MissingMethods extends never ? true : MissingMethods = true
void assertAllMethodsListed

export const ipcChannel = (method: DevhubApiMethod): string => `devhub:${method}`

/**
 * Envelope used on the IPC wire. Electron prefixes thrown error messages, so handlers
 * return this instead and the preload re-throws a clean Error on the renderer side.
 */
export type IpcResult<T> =
  { ok: true; value: T } | { ok: false; error: { code: string; message: string } }

/**
 * Capabilities of the local desktop host that make no sense remotely (e.g. native dialogs).
 * Not part of DevhubApi: a mobile client simply does not have a shell.
 */
export interface ShellApi {
  /** Opens a native folder picker; resolves to null when cancelled. */
  pickDirectory(): Promise<string | null>
  /** Opens a native file picker; resolves to null when cancelled. */
  pickFile(title: string): Promise<string | null>
  /** Opens an http(s) URL in the default browser; other protocols are rejected. */
  openExternal(url: string): Promise<void>
  /** Shows the project directory in the system file manager. */
  openProjectFolder(projectId: string): Promise<void>
  getUpdateStatus(): Promise<UpdateStatus>
  /** Looks for a newer release; the result arrives as a status change. */
  checkForUpdates(): Promise<void>
  downloadUpdate(): Promise<void>
  /** Quits (stopping every run, as on a normal quit) and installs the downloaded update. */
  installUpdate(): Promise<void>
  /** Called on every status change; returns a function that unsubscribes. */
  onUpdateStatus(listener: (status: UpdateStatus) => void): () => void
  /** The window draws its own title bar (ADR 0010); these back its buttons. */
  getWindowState(): Promise<WindowState>
  /** Called when the window is maximized, restored or enters / leaves full screen. */
  onWindowState(listener: (state: WindowState) => void): () => void
  minimizeWindow(): Promise<void>
  toggleMaximizeWindow(): Promise<void>
  /** Same as the system close button: hides to the tray or quits, per settings. */
  closeWindow(): Promise<void>
  /** Sets the runtime window and taskbar / Dock icon according to current theme ('light' | 'dark'). */
  setWindowTheme(theme: 'light' | 'dark'): Promise<void>
  /** Updates the Windows desktop shortcut icon to light or dark style. */
  setDesktopShortcutStyle(style: 'light' | 'dark'): Promise<DesktopShortcutResult>
}

export interface DesktopShortcutResult {
  success: boolean
  message: string
}

export interface WindowState {
  /** Host OS (`win32` / `linux` / `darwin`): macOS keeps its own traffic-light buttons. */
  platform: string
  maximized: boolean
  fullScreen: boolean
}

export type UpdateErrorPhase = 'check' | 'download' | 'install'

/**
 * Self-update of the installed app. `unsupported`: dev builds and unknown package formats,
 * where nothing is checked.
 */
export type UpdateStatus =
  | { state: 'unsupported'; reason: string }
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'up-to-date'; checkedAt: string }
  | { state: 'available'; version: string }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'downloaded'; version: string }
  | {
      state: 'error'
      message: string
      phase?: UpdateErrorPhase
      /** Optional recovery suggestion (for example, a manual `dpkg -i` command). */
      hint?: string
      /** Downloaded version that can be retried when `phase === 'install'`. */
      version?: string
    }

export const shellChannel = {
  pickDirectory: 'shell:pickDirectory',
  pickFile: 'shell:pickFile',
  getUpdateStatus: 'shell:getUpdateStatus',
  checkForUpdates: 'shell:checkForUpdates',
  downloadUpdate: 'shell:downloadUpdate',
  installUpdate: 'shell:installUpdate',
  /** Pushed from main to the renderer. */
  updateStatus: 'shell:updateStatus',
  openExternal: 'shell:openExternal',
  openProjectFolder: 'shell:openProjectFolder',
  getWindowState: 'shell:getWindowState',
  /** Pushed from main to the renderer. */
  windowState: 'shell:windowState',
  minimizeWindow: 'shell:minimizeWindow',
  toggleMaximizeWindow: 'shell:toggleMaximizeWindow',
  closeWindow: 'shell:closeWindow',
  setWindowTheme: 'shell:setWindowTheme',
  setDesktopShortcutStyle: 'shell:setDesktopShortcutStyle'
} as const
