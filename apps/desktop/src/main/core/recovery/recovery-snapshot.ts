import { z } from 'zod'
import {
  activeGroups,
  sessionRecoveryReasonSchema,
  shellIdSchema,
  type Group,
  type GroupRunState,
  type Project,
  type ProjectScripts,
  type RecoveryItem,
  type Run,
  type SessionRecoveryReason,
  type ShellInfo
} from '@devhub/shared'

const storedGroupSchema = z.object({
  groupId: z.string().min(1),
  name: z.string().min(1)
})

const storedScriptSchema = z.object({
  projectId: z.string().min(1),
  scriptId: z.string().min(1),
  title: z.string().min(1),
  command: z.string().min(1)
})

const storedShellSchema = z.object({
  runId: z.string().min(1),
  projectId: z.string().min(1),
  shellId: shellIdSchema,
  title: z.string().min(1),
  cwd: z.string().min(1).optional()
})

export const recoveryFileSchema = z.object({
  version: z.literal(1),
  reason: sessionRecoveryReasonSchema,
  appVersion: z.string(),
  savedAt: z.string(),
  groups: z.array(storedGroupSchema),
  scripts: z.array(storedScriptSchema),
  shells: z.array(storedShellSchema)
})
export type RecoveryFile = z.infer<typeof recoveryFileSchema>

export const emptyRecoveryFile = (): RecoveryFile => ({
  version: 1,
  reason: 'crash',
  appVersion: '',
  savedAt: '',
  groups: [],
  scripts: [],
  shells: []
})

export const isEmptySnapshot = (file: RecoveryFile): boolean =>
  file.groups.length === 0 && file.scripts.length === 0 && file.shells.length === 0

export function buildRecoverySnapshot(params: {
  reason: SessionRecoveryReason
  appVersion: string
  now: Date
  runs: Run[]
  groupStates: ReadonlyMap<string, GroupRunState>
  shellCwds?: ReadonlyMap<string, string>
}): RecoveryFile {
  const { reason, appVersion, now, runs, groupStates, shellCwds } = params
  const active = activeGroups([...groupStates.values()], runs)
  const coveredRunIds = new Set(active.flatMap((group) => group.runIds))

  const groups = active.map((group) => ({
    groupId: group.groupId,
    name: groupStates.get(group.groupId)?.group?.name ?? group.groupId
  }))

  const seenScripts = new Set<string>()
  const scripts: RecoveryFile['scripts'] = []
  const shells: RecoveryFile['shells'] = []

  for (const run of runs) {
    if (run.status === 'exited') continue
    if (run.kind === 'script') {
      if (coveredRunIds.has(run.id)) continue
      const key = `${run.projectId}:${run.scriptId}`
      if (seenScripts.has(key)) continue
      seenScripts.add(key)
      scripts.push({
        projectId: run.projectId,
        scriptId: run.scriptId,
        title: run.title,
        command: run.command
      })
    } else {
      const cwd = shellCwds?.get(run.id)
      shells.push({
        runId: run.id,
        projectId: run.projectId,
        shellId: run.shellId,
        title: run.title,
        ...(cwd ? { cwd } : {})
      })
    }
  }

  return {
    version: 1,
    reason,
    appVersion,
    savedAt: now.toISOString(),
    groups,
    scripts,
    shells
  }
}

export async function resolveRecoveryItems(
  snapshot: RecoveryFile,
  deps: {
    listProjects: () => Promise<Project[]>
    listScripts: (projectId: string) => Promise<ProjectScripts>
    listGroups: () => Promise<Group[]>
    listShells: () => Promise<ShellInfo[]>
    isDirectory: (path: string) => Promise<boolean>
  }
): Promise<RecoveryItem[]> {
  const [projects, groups, shells] = await Promise.all([
    deps.listProjects(),
    deps.listGroups(),
    deps.listShells()
  ])
  const projectMap = new Map(projects.map((project) => [project.id, project]))
  const groupMap = new Map(groups.map((group) => [group.id, group]))
  const shellIds = new Set(shells.map((shell) => shell.id))

  const items: RecoveryItem[] = []

  for (const entry of snapshot.groups) {
    const group = groupMap.get(entry.groupId)
    if (!group) continue
    items.push({
      id: `group:${group.id}`,
      kind: 'group',
      groupId: group.id,
      name: group.name
    })
  }

  const scriptProjectIds = [
    ...new Set(
      snapshot.scripts
        .map((entry) => entry.projectId)
        .filter((projectId) => projectMap.has(projectId))
    )
  ]
  const scriptsByProject = new Map<string, ProjectScripts['scripts']>()
  await Promise.all(
    scriptProjectIds.map(async (projectId) => {
      try {
        const result = await deps.listScripts(projectId)
        if (result.status === 'ok') scriptsByProject.set(projectId, result.scripts)
      } catch {
        // Ignore unreadable project directory during recovery filtering.
      }
    })
  )

  for (const entry of snapshot.scripts) {
    const project = projectMap.get(entry.projectId)
    if (!project) continue
    const script = scriptsByProject
      .get(entry.projectId)
      ?.find((candidate) => candidate.id === entry.scriptId)
    if (!script) continue
    items.push({
      id: `script:${project.id}:${script.id}`,
      kind: 'script',
      projectId: project.id,
      projectName: project.name,
      scriptId: script.id,
      title: script.name,
      command: script.command
    })
  }

  for (const entry of snapshot.shells) {
    const project = projectMap.get(entry.projectId)
    if (!project || !shellIds.has(entry.shellId)) continue
    const cwd = entry.cwd && (await deps.isDirectory(entry.cwd)) ? entry.cwd : undefined
    items.push({
      id: `shell:${entry.runId}`,
      kind: 'shell',
      projectId: project.id,
      projectName: project.name,
      shellId: entry.shellId,
      title: entry.title,
      ...(cwd ? { cwd } : {})
    })
  }

  return items
}
