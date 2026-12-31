import { execFile } from 'child_process'
import { readdir, readFile, readlink } from 'fs/promises'
import { join } from 'path'
import { promisify } from 'util'
import { DevhubError } from '@devhub/shared'
import {
  createPortProcessesReader,
  hasAncestor,
  type PortExecFile,
  type ReadPortProcesses
} from './port-processes'

export interface PortProtectionDeps {
  platform: NodeJS.Platform
  protectedPorts: () => Promise<number[]>
  readProcesses?: ReadPortProcesses
  execFile?: PortExecFile
  readdir?: (path: string) => Promise<string[]>
  readlink?: (path: string) => Promise<string>
  readFile?: (path: string) => Promise<string>
}

const execFileAsync = promisify(execFile)

/** Check the entire tree (and, for managed Linux runs, the whole PTY session). */
export function createPortProtectionGuard({
  platform,
  protectedPorts,
  readProcesses = createPortProcessesReader({ platform }),
  execFile: exec = (file, args) =>
    execFileAsync(file, args, { windowsHide: true, timeout: 15000, maxBuffer: 8 * 1024 * 1024 }),
  readdir: list = readdir,
  readlink: readLink = readlink,
  readFile: read = (path) => readFile(path, 'utf8')
}: PortProtectionDeps): (pid: number, session: boolean) => Promise<void> {
  return async (pid, session) => {
    const ports = await protectedPorts()
    if (!ports.length) return
    try {
      if (platform === 'linux') {
        const mount = (await read('/proc/self/mountinfo'))
          .split('\n')
          .find((line) => line.includes(' /proc ') && line.includes(' - proc '))
        if (!mount || /\bhidepid=(?:1|2|4|invisible|ptraceable)\b/.test(mount))
          throw new Error('无法查看全部目标进程')
      }
      const processes = new Map((await readProcesses()).map((row) => [row.pid, row]))
      const root = processes.get(pid)
      if (platform === 'linux' && session && root && root.sessionId !== pid)
        throw new Error('无法确认任务会话')
      const targets = [...processes.values()].filter(
        (row) =>
          hasAncestor(row.pid, pid, processes) ||
          (platform === 'linux' && session && row.sessionId === pid)
      )
      if (!targets.length) return
      if (platform === 'win32') {
        const safePorts = ports.filter(
          (port) => Number.isInteger(port) && port >= 1 && port <= 65535
        )
        if (safePorts.length !== ports.length) throw new Error('受保护端口配置无效')
        const script =
          `$ErrorActionPreference = 'Stop'; $ports = @(${safePorts.join(',')}); ` +
          '$tcp = @(Get-NetTCPConnection -ErrorAction Stop | Where-Object { $ports -contains [int]$_.LocalPort }); ' +
          '$udp = @(Get-NetUDPEndpoint -ErrorAction Stop | Where-Object { $ports -contains [int]$_.LocalPort }); ' +
          "if ($tcp.Count -gt 0 -or $udp.Count -gt 0) { 'occupied' } else { 'clear' }"
        const output = (
          await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script])
        ).stdout.trim()
        if (output === 'occupied') throw new Error('无法确认受保护端口的全部进程句柄')
        if (output !== 'clear') throw new Error('无法解析受保护端口状态')
        return
      }
      if (platform !== 'linux') throw new Error('当前平台无法核验端口保护')
      const namespace = await readLink('/proc/self/ns/net')
      for (const target of targets) {
        let targetNamespace: string
        try {
          targetNamespace = await readLink(join('/proc', String(target.pid), 'ns', 'net'))
        } catch (error) {
          if (['ENOENT', 'ESRCH'].includes((error as NodeJS.ErrnoException).code ?? '')) continue
          throw new Error(`无法核验 PID ${target.pid} 的网络命名空间`, { cause: error })
        }
        if (targetNamespace !== namespace)
          throw new Error(`PID ${target.pid} 位于不同网络命名空间，无法核验受保护端口`)
      }
      const [tcp, udp, unix, netlink, packet, raw, raw6, icmp, icmp6] = await Promise.all([
        exec('ss', ['-tanpeH']),
        exec('ss', ['-uanpeH']),
        read('/proc/net/unix'),
        read('/proc/net/netlink'),
        read('/proc/net/packet'),
        read('/proc/net/raw'),
        read('/proc/net/raw6'),
        read('/proc/net/icmp'),
        read('/proc/net/icmp6')
      ])
      const socketPorts = new Map<string, number>()
      const knownSockets = new Set<string>()
      for (const line of `${tcp.stdout}\n${udp.stdout}`
        .split(/\r?\n/)
        .filter((value) => value.trim())) {
        const match = /^\s*\S+\s+\d+\s+\d+\s+\S+:(\d+)\s+\S+/.exec(line)
        if (!match) throw new Error('无法解析受保护端口的监听状态')
        const port = Number(match[1])
        const inode = /\bino:(\d+)\b/.exec(line)?.[1]
        if (!inode) {
          if (ports.includes(port)) throw new Error(`无法核验端口 ${port} 的监听句柄`)
          continue
        }
        if (inode === '0') continue
        knownSockets.add(inode)
        if (ports.includes(port)) socketPorts.set(inode, port)
      }
      for (const [contents, column] of [
        [unix, 6],
        [netlink, -1],
        [packet, -1],
        [raw, 9],
        [raw6, 9],
        [icmp, 9],
        [icmp6, 9]
      ] as const) {
        for (const line of contents.split('\n').slice(1)) {
          const fields = line.trim().split(/\s+/)
          const inode = column === -1 ? fields.at(-1) : fields[column]
          if (inode && /^\d+$/.test(inode) && inode !== '0') knownSockets.add(inode)
        }
      }
      for (const target of targets) {
        const directory = join('/proc', String(target.pid), 'fd')
        let names: string[]
        try {
          names = await list(directory)
        } catch (error) {
          if (['ENOENT', 'ESRCH'].includes((error as NodeJS.ErrnoException).code ?? '')) continue
          throw new Error(`无法读取 PID ${target.pid} 的进程句柄`, { cause: error })
        }
        for (const name of names) {
          let link: string
          try {
            link = await readLink(join(directory, name))
          } catch (error) {
            if (['ENOENT', 'ESRCH'].includes((error as NodeJS.ErrnoException).code ?? '')) continue
            throw new Error(`无法核验 PID ${target.pid} 的进程句柄`, { cause: error })
          }
          const inode = /^socket:\[(\d+)\]$/.exec(link)?.[1]
          const port = inode ? socketPorts.get(inode) : undefined
          if (port !== undefined)
            throw new Error(`PID ${target.pid} 占用受保护端口 ${port}，请先取消保护`)
          if (inode && !knownSockets.has(inode))
            throw new Error(`无法核验 PID ${target.pid} 的套接字归属`)
        }
      }
      const verified = new Map((await readProcesses()).map((row) => [row.pid, row]))
      const verifiedTargets = [...verified.values()].filter(
        (row) => hasAncestor(row.pid, pid, verified) || (session && row.sessionId === pid)
      )
      if (
        verifiedTargets.length !== targets.length ||
        verifiedTargets.some((row) => processes.get(row.pid)?.identity !== row.identity)
      ) {
        throw new Error('目标进程树已变化，请重试')
      }
      for (const target of targets) {
        if (verified.get(target.pid)?.identity !== target.identity)
          throw new Error(`PID ${target.pid} 身份已变化，请重试`)
        const targetNamespace = await readLink(join('/proc', String(target.pid), 'ns', 'net'))
        if (targetNamespace !== namespace)
          throw new Error(`PID ${target.pid} 的网络命名空间已变化，请重试`)
      }
    } catch (error) {
      throw new DevhubError(
        'PORT_RELEASE_FAILED',
        `端口保护阻止停止：${error instanceof Error ? error.message : String(error)}`
      )
    }
  }
}
