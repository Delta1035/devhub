import { z } from 'zod'
import { DevhubError, type PortProcessStopResult } from '@devhub/shared'
import type { RunManager } from '../process/run-manager'
import type { Snapshot, ManagedRun } from './listening-port-service'
import type { ListenerRow } from './port-inventory'
import {
  hasAncestor,
  protectedPortPids,
  type PortProcess,
  type PortExecFile,
  type ReadPortProcesses
} from './port-processes'
import { createPortProcessTerminator } from './port-process-tree'
import type { PortProtectionCoordinator } from './port-protection-coordinator'

interface Deps {
  rawSelection: unknown
  snapshots: Map<string, Snapshot>
  capture: () => Promise<Snapshot[]>
  runs: Pick<RunManager, 'list' | 'stop'>
  readProcesses: ReadPortProcesses
  listListeners: () => Promise<ListenerRow[]>
  platform: NodeJS.Platform
  selfPid: number
  graceMs: () => number
  kill?: (pid: number, signal: NodeJS.Signals) => void
  execFile?: PortExecFile
  protection: PortProtectionCoordinator
}
interface Target {
  pid: number
  identity: string
  ports: Map<number, string[]>
  managed?: ManagedRun
}
const selectionSchema = z
  .array(
    z
      .object({ snapshot: z.string().uuid(), pid: z.number().int().positive().max(2147483647) })
      .strict()
  )
  .min(1)
  .max(100)

function listensFor(run: ManagedRun, pid: number): boolean {
  return run.listeners.some((item) => {
    const value: unknown = JSON.parse(item)
    return Array.isArray(value) && value[1] === pid
  })
}

export async function stopSelectedProcesses({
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
}: Deps): Promise<PortProcessStopResult> {
  const input = selectionSchema.safeParse(rawSelection)
  if (!input.success) throw new DevhubError('INVALID_INPUT', '请选择有效的监听进程')
  const selected = input.data
  if (new Set(selected.map(({ snapshot, pid }) => `${snapshot}:${pid}`)).size !== selected.length) {
    throw new DevhubError('INVALID_INPUT', '不能重复选择同一进程')
  }
  const original = selected.map(({ snapshot, pid }) => ({
    snapshot,
    pid,
    entry: snapshots.get(snapshot)
  }))
  if (original.some(({ entry }) => !entry))
    throw new DevhubError('PORT_RELEASE_FAILED', '端口快照已失效，请刷新后重新选择')
  for (const { snapshot } of original) snapshots.delete(snapshot)

  const targets = new Map<number, Target>()
  let initial: Map<number, PortProcess>
  try {
    const fresh = await capture()
    initial = new Map((await readProcesses()).map((row) => [row.pid, row]))
    const protectedPids = protectedPortPids(selfPid, initial, platform)
    for (const { entry, pid } of original) {
      const expected = entry!
      const oldOwner = expected.owners.find((owner) => owner.pid === pid)
      const current = fresh.find((row) => row.port === expected.port)
      const owner = current?.owners.find((candidate) => candidate.pid === pid)
      if (
        !oldOwner?.canStop ||
        !oldOwner.identity ||
        !owner?.canStop ||
        owner.identity !== oldOwner.identity ||
        JSON.stringify(owner.listeners) !== JSON.stringify(oldOwner.listeners) ||
        initial.get(pid)?.identity !== oldOwner.identity
      ) {
        throw new Error(`PID ${pid} 的监听状态或身份已变化，请刷新列表`)
      }
      const managed = expected.managedRuns.filter((run) => listensFor(run, pid))
      const currentManaged = current!.managedRuns.filter((run) => listensFor(run, pid))
      if (
        managed.length > 1 ||
        currentManaged.length !== managed.length ||
        managed.some(
          (run) =>
            !currentManaged.some(
              (next) => next.runId === run.runId && next.identity === run.identity
            )
        )
      ) {
        throw new Error(`PID ${pid} 的受管状态已变化，请刷新列表`)
      }
      const run = managed[0]
      if (
        !run &&
        runs
          .list()
          .some(
            (item) =>
              item.status !== 'exited' &&
              (hasAncestor(pid, item.pid, initial) || hasAncestor(item.pid, pid, initial))
          )
      ) {
        throw new Error(`PID ${pid} 涉及受管任务但无法确认归属，请从运行中页面停止任务`)
      }
      const rootPid = run?.pid ?? pid
      await protection.run(() => protection.check(rootPid, Boolean(run)))
      for (const process of initial.values()) {
        if (!hasAncestor(process.pid, rootPid, initial)) continue
        if (protectedPids.has(process.pid) || !process.identity)
          throw new Error(`PID ${pid} 的进程树包含受保护或无法核验的进程`)
      }
      const existing = targets.get(pid)
      if (
        existing &&
        (existing.identity !== oldOwner.identity || existing.managed?.runId !== run?.runId)
      )
        throw new Error(`PID ${pid} 的快照不一致，请刷新列表`)
      const target = existing ?? {
        pid,
        identity: oldOwner.identity,
        ports: new Map<number, string[]>(),
        ...(run ? { managed: run } : {})
      }
      target.ports.set(expected.port, oldOwner.listeners)
      targets.set(pid, target)
    }
  } catch (error) {
    throw new DevhubError(
      'PORT_RELEASE_FAILED',
      `无法确认所选进程：${error instanceof Error ? error.message : String(error)}`
    )
  }

  const verify = async (target: Target): Promise<boolean> => {
    const processes = new Map((await readProcesses()).map((row) => [row.pid, row]))
    const current = processes.get(target.pid)
    if (!current) return false
    if (current.identity !== target.identity) throw new Error(`PID ${target.pid} 的身份已变化`)
    const rows = await listListeners()
    for (const [port, addresses] of target.ports) {
      const actual = rows
        .filter((row) => row.port === port && row.owners.some((owner) => owner.pid === target.pid))
        .map((row) => row.address)
        .sort()
      if (JSON.stringify(actual) !== JSON.stringify(addresses))
        throw new Error(`PID ${target.pid} 的端口监听已变化，请刷新列表`)
    }
    if (
      target.managed &&
      (processes.get(target.managed.pid)?.identity !== target.managed.identity ||
        !runs
          .list()
          .some(
            (run) =>
              run.id === target.managed!.runId &&
              run.pid === target.managed!.pid &&
              run.status === 'running'
          ))
    ) {
      throw new Error(`PID ${target.pid} 的受管任务已变化，请刷新列表`)
    }
    return true
  }

  const results: PortProcessStopResult['processes'] = []
  const completedRuns = new Set<string>()
  const completedRoots: number[] = []
  let failed = false
  for (const target of targets.values()) {
    if (failed) {
      results.push({
        pid: target.pid,
        status: 'skipped',
        message: '前一个进程处理失败，请刷新后重试'
      })
      continue
    }
    if (
      (target.managed && completedRuns.has(target.managed.runId)) ||
      completedRoots.some((root) => hasAncestor(target.pid, root, initial))
    ) {
      results.push({ pid: target.pid, status: 'stopped', message: '随所选进程树一同结束' })
      continue
    }
    try {
      if (!(await verify(target))) {
        results.push({ pid: target.pid, status: 'skipped', message: '进程已退出' })
        continue
      }
      if (target.managed) {
        await runs.stop(target.managed.runId)
        completedRuns.add(target.managed.runId)
      } else {
        let signalStarted = false
        const terminate = createPortProcessTerminator({
          platform,
          readProcesses,
          graceMs: graceMs(),
          selfPid,
          kill,
          execFile,
          beforeSignal: async (signalPid) => {
            await protection.check(target.pid, false)
            if (signalPid !== target.pid) await protection.check(signalPid, false)
            if (!signalStarted) {
              if (!(await verify(target))) throw new Error(`PID ${target.pid} 已退出`)
              signalStarted = true
              return
            }
            const current = (await readProcesses()).find((row) => row.pid === target.pid)
            if (current && current.identity !== target.identity)
              throw new Error(`PID ${target.pid} 的身份已变化`)
          }
        })
        await protection.run(() => terminate([initial.get(target.pid)!]))
        completedRoots.push(target.pid)
      }
      results.push({ pid: target.pid, status: 'stopped' })
    } catch (error) {
      failed = true
      const detail = error instanceof Error ? error.message : String(error)
      const denied = ['EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')
      results.push({
        pid: target.pid,
        status: 'failed',
        message: denied ? `权限不足（${detail}）` : detail
      })
    }
  }
  const allPorts = [...new Set([...targets.values()].flatMap((target) => [...target.ports.keys()]))]
  let remaining: ListenerRow[] | null = null
  try {
    remaining = await listListeners()
  } catch {
    /* Report unknown rather than claiming release. */
  }
  return {
    processes: results,
    ports: allPorts.map((port) => ({
      port,
      state:
        remaining === null
          ? 'unknown'
          : remaining.some((row) => row.port === port)
            ? 'occupied'
            : 'free'
    }))
  }
}
