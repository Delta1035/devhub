import { randomUUID } from 'crypto'
import { z } from 'zod'
import {
  DevhubError,
  type ListeningPort,
  type Run,
  type StopPortRunResult,
  type PortProcessSelection,
  type PortProcessStopResult
} from '@devhub/shared'
import type { ProjectService } from '../projects/project-service'
import type { ScriptService } from '../scripts/script-service'
import type { RunManager } from '../process/run-manager'
import { createListenerEnumerator, type ListenerRow } from './port-inventory'
import {
  createPortProcessesReader,
  hasAncestor,
  isProtectedPortProcessName,
  protectedPortPids,
  type PortProcess,
  type PortExecFile,
  type ReadPortProcesses
} from './port-processes'
import { stopSelectedProcesses } from './port-selection-service'
import {
  createPortProtectionCoordinator,
  type PortProtectionCoordinator
} from './port-protection-coordinator'

type Task = ListeningPort['tasks'][number]
export type ManagedRun = ListeningPort['managedRuns'][number] & {
  identity: string
  listeners: string[]
}
type Owner = ListeningPort['owners'][number] & { identity: string | null; listeners: string[] }
export interface Snapshot {
  port: number
  tasks: Task[]
  addresses: string[]
  owners: Owner[]
  managedRuns: ManagedRun[]
}

function hasVerifiedAncestry(
  pid: number,
  ancestor: number,
  processes: Map<number, PortProcess>
): boolean {
  const seen = new Set<number>()
  while (pid > 0 && !seen.has(pid)) {
    seen.add(pid)
    const child = processes.get(pid)
    if (!child?.identity) return false
    if (pid === ancestor) return true
    const parent = processes.get(child.parentPid)
    if (!parent?.identity) return false
    const childMatch = /^(?:(.*):)?(\d+)$/.exec(child.identity)
    const parentMatch = /^(?:(.*):)?(\d+)$/.exec(parent.identity)
    if (
      !childMatch ||
      !parentMatch ||
      childMatch[1] !== parentMatch[1] ||
      BigInt(childMatch[2]!) < BigInt(parentMatch[2]!)
    )
      return false
    pid = child.parentPid
  }
  return false
}

export interface ListeningPortServiceDeps {
  platform: NodeJS.Platform
  projects: Pick<ProjectService, 'list'>
  scripts: Pick<ScriptService, 'list'>
  runs: Pick<RunManager, 'list' | 'stop'>
  listListeners?: () => Promise<ListenerRow[]>
  readProcesses?: ReadPortProcesses
  selfPid?: number
  graceMs?: () => number
  kill?: (pid: number, signal: NodeJS.Signals) => void
  execFile?: PortExecFile
  protection?: PortProtectionCoordinator
}

export interface ListeningPortService {
  listListeningPorts(): Promise<ListeningPort[]>
  releaseListeningPort(snapshot: string, runId: string): Promise<StopPortRunResult>
  stopPortProcesses(selection: PortProcessSelection[]): Promise<PortProcessStopResult>
}

function identifyManagedRuns(
  rows: ListenerRow[],
  runs: Run[],
  before: Map<number, PortProcess>,
  after: Map<number, PortProcess>
): ManagedRun[] {
  return runs.flatMap((run) => {
    if (run.kind !== 'script' || run.status !== 'running') return []
    const identity = after.get(run.pid)?.identity
    if (!identity || before.get(run.pid)?.identity !== identity) return []
    const listeners = rows
      .flatMap((row) =>
        row.owners.flatMap((owner) => {
          const ownerIdentity = after.get(owner.pid)?.identity
          if (
            !ownerIdentity ||
            before.get(owner.pid)?.identity !== ownerIdentity ||
            !hasVerifiedAncestry(owner.pid, run.pid, after)
          )
            return []
          return [JSON.stringify([row.address, owner.pid, ownerIdentity])]
        })
      )
      .sort()
    return listeners.length
      ? [{ runId: run.id, title: run.title, pid: run.pid, identity, listeners }]
      : []
  })
}

export function createListeningPortService({
  platform,
  projects,
  scripts,
  runs,
  listListeners = createListenerEnumerator(platform),
  readProcesses = createPortProcessesReader({ platform }),
  selfPid = process.pid,
  graceMs = () => 5000,
  kill,
  execFile,
  protection = createPortProtectionCoordinator(async () => undefined)
}: ListeningPortServiceDeps): ListeningPortService {
  const snapshots = new Map<string, Snapshot>()

  const capture = async (): Promise<Snapshot[]> => {
    const projectList = await projects.list()
    const entries = await Promise.all(
      projectList.map(async (project) => ({ project, result: await scripts.list(project.id) }))
    )
    const targets = new Map<number, Task[]>()
    for (const { project, result } of entries) {
      for (const script of result.scripts) {
        for (const port of script.ports ?? []) {
          targets.set(port, [
            ...(targets.get(port) ?? []),
            {
              projectId: project.id,
              projectName: project.name,
              scriptId: script.id,
              scriptName: script.name
            }
          ])
        }
      }
    }
    if (!targets.size) return []
    const before = new Map((await readProcesses().catch(() => [])).map((row) => [row.pid, row]))
    const listeners = await listListeners()
    const after = new Map((await readProcesses().catch(() => [])).map((row) => [row.pid, row]))
    const activeRuns = runs.list()
    let protectedPids: Set<number> | null = null
    try {
      protectedPids = protectedPortPids(selfPid, after, platform)
    } catch {
      /* Refuse actions when ancestry is unavailable. */
    }
    return [...targets]
      .flatMap(([port, tasks]) => {
        const rows = listeners.filter((row) => row.port === port)
        if (!rows.length) return []
        const visibleOwners = [
          ...new Map(rows.flatMap((row) => row.owners).map((owner) => [owner.pid, owner])).values()
        ].sort((a, b) => a.pid - b.pid)
        const managedRuns = identifyManagedRuns(rows, activeRuns, before, after)
        const owners = visibleOwners.map((owner) => {
          const identity = after.get(owner.pid)?.identity ?? null
          const stable = Boolean(identity) && before.get(owner.pid)?.identity === identity
          const name = owner.name ?? after.get(owner.pid)?.name ?? null
          const matchingRuns = managedRuns.filter((run) =>
            run.listeners.some((item) => {
              const value: unknown = JSON.parse(item)
              return Array.isArray(value) && value[1] === owner.pid
            })
          )
          return {
            ...owner,
            name,
            identity: stable ? identity : null,
            canStop: Boolean(
              stable &&
              name &&
              protectedPids &&
              !protectedPids.has(owner.pid) &&
              !isProtectedPortProcessName(name) &&
              matchingRuns.length < 2
            ),
            ...(matchingRuns[0]
              ? { managedTask: { title: matchingRuns[0].title, pid: matchingRuns[0].pid } }
              : {}),
            listeners: rows
              .filter((row) => row.owners.some((item) => item.pid === owner.pid))
              .map((row) => row.address)
              .sort()
          }
        })
        return [
          {
            port,
            tasks,
            addresses: [...new Set(rows.map((row) => row.address))].sort(),
            owners,
            managedRuns
          }
        ]
      })
      .sort((a, b) => a.port - b.port)
  }

  return {
    async listListeningPorts() {
      let current: Snapshot[]
      try {
        current = await capture()
      } catch (error) {
        throw new DevhubError(
          'INTERNAL',
          `无法读取项目端口：${error instanceof Error ? error.message : String(error)}`
        )
      }
      snapshots.clear()
      return current.map((entry) => {
        const snapshot = randomUUID()
        snapshots.set(snapshot, entry)
        return {
          port: entry.port,
          tasks: entry.tasks,
          addresses: entry.addresses,
          snapshot,
          owners: entry.owners.map(({ pid, name, canStop, managedTask }) => ({
            pid,
            name,
            canStop,
            ...(managedTask ? { managedTask } : {})
          })),
          managedRuns: entry.managedRuns.map(({ runId, title, pid }) => ({ runId, title, pid }))
        }
      })
    },
    async releaseListeningPort(rawSnapshot, rawRunId) {
      const token = z.string().uuid().safeParse(rawSnapshot)
      const runId = z.string().min(1).max(200).safeParse(rawRunId)
      const tokenValue = token.success ? token.data : ''
      const expected = snapshots.get(tokenValue)
      if (!expected || !runId.success)
        throw new DevhubError('PORT_RELEASE_FAILED', '端口快照已失效，请刷新列表后重试')
      snapshots.delete(tokenValue)
      const selected = expected.managedRuns.find((run) => run.runId === runId.data)
      if (!selected)
        throw new DevhubError('PORT_RELEASE_FAILED', '只能停止当前实例已确认的运行，请刷新列表')
      try {
        const current = (await capture()).find((row) => row.port === expected.port)
        const actual = current?.managedRuns.find((run) => run.runId === selected.runId)
        if (
          !actual ||
          actual.pid !== selected.pid ||
          actual.identity !== selected.identity ||
          JSON.stringify(actual.listeners) !== JSON.stringify(selected.listeners)
        ) {
          throw new Error('端口监听者或运行身份已变化，请刷新列表')
        }
        const processes = new Map((await readProcesses()).map((row) => [row.pid, row]))
        const protectedPids = protectedPortPids(selfPid, processes, platform)
        for (const process of processes.values()) {
          if (!hasAncestor(process.pid, selected.pid, processes)) continue
          if (protectedPids.has(process.pid) || !process.identity)
            throw new Error('运行包含受保护或无法核验的进程，拒绝停止')
        }
        if (
          processes.get(selected.pid)?.identity !== selected.identity ||
          !runs
            .list()
            .some(
              (run) =>
                run.id === selected.runId && run.pid === selected.pid && run.status !== 'exited'
            )
        ) {
          throw new Error('运行身份已变化，请刷新列表')
        }
        await runs.stop(selected.runId)
        let remaining: ListenerRow[]
        try {
          remaining = await listListeners()
        } catch {
          throw new Error('任务已停止，但无法确认端口是否释放，请刷新重试')
        }
        return { stillInUse: remaining.some((row) => row.port === expected.port) }
      } catch (error) {
        throw new DevhubError(
          'PORT_RELEASE_FAILED',
          `无法完成端口 ${expected.port} 的处理：${error instanceof Error ? error.message : String(error)}`
        )
      }
    },
    async stopPortProcesses(rawSelection) {
      return stopSelectedProcesses({
        rawSelection,
        snapshots,
        capture,
        runs,
        readProcesses,
        listListeners,
        platform,
        selfPid,
        graceMs,
        kill,
        execFile,
        protection
      })
    }
  }
}
