import { execFile } from 'child_process'
import { promisify } from 'util'
import { z } from 'zod'
import { parseSsOwners } from './port-owner'
import type { PortExecFile } from './port-processes'

export interface ListenerRow {
  port: number
  address: string
  owners: { pid: number; name: string | null }[]
  complete: boolean
}

const execFileAsync = promisify(execFile)

const windowsRows = z.array(
  z
    .object({
      port: z.number().int().min(1).max(65535),
      address: z.string().min(1),
      pid: z.number().int().nonnegative().max(2147483647),
      name: z.string().nullable()
    })
    .strict()
)

/** Parse every row, retaining visible owners even if another owner is hidden. */
export function parseSsListeners(stdout: string): ListenerRow[] {
  return stdout
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => {
      const match = /^\s*LISTEN\s+\d+\s+\d+\s+(\S+):(\d+)\s+\S+(?:\s+.*)?$/.exec(line)
      if (!match) throw new Error('无法解析系统返回的 TCP 监听列表')
      const port = Number(match[2])
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('系统返回了无效端口')
      let complete = true
      let owners: ListenerRow['owners']
      try {
        owners = parseSsOwners(line)
      } catch {
        complete = false
        owners = [...line.matchAll(/\("((?:[^"\\]|\\.)+)",pid=(\d+),fd=\d+\)/g)].flatMap((item) => {
          try {
            const pid = Number(item[2])
            const name: unknown = JSON.parse(`"${item[1]}"`)
            return Number.isInteger(pid) && pid > 0 && pid <= 2147483647 && typeof name === 'string'
              ? [{ pid, name }]
              : []
          } catch {
            return []
          }
        })
      }
      return { port, address: match[1]!, owners, complete }
    })
}

export function parseWindowsListeners(stdout: string): ListenerRow[] {
  return windowsRows.parse(JSON.parse(stdout)).map((row) => ({
    port: row.port,
    address: row.address,
    owners: row.pid > 0 ? [{ pid: row.pid, name: row.name || null }] : [],
    complete: row.pid > 0 && Boolean(row.name)
  }))
}

export function createListenerEnumerator(
  platform: NodeJS.Platform,
  exec: PortExecFile = (file, args) =>
    execFileAsync(file, args, { windowsHide: true, timeout: 15000, maxBuffer: 8 * 1024 * 1024 })
): () => Promise<ListenerRow[]> {
  return async () => {
    if (platform === 'linux') {
      return parseSsListeners((await exec('ss', ['-ltnpH'])).stdout)
    }
    if (platform === 'win32') {
      const script =
        "$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); " +
        "$rows = @(Get-NetTCPConnection -ErrorAction Stop | Where-Object { $_.State -eq 'Listen' } | ForEach-Object { " +
        '$p = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue; ' +
        '[pscustomobject]@{ port = [int]$_.LocalPort; address = [string]$_.LocalAddress; pid = [int]$_.OwningProcess; name = if ($p) { [string]$p.ProcessName } else { $null } } }); ' +
        'ConvertTo-Json -InputObject $rows -Compress'
      // OwningProcess does not establish whether a socket was duplicated into another process.
      return parseWindowsListeners(
        (await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script])).stdout
      ).map((row) => ({ ...row, complete: false }))
    }
    throw new Error(`不支持的平台：${platform}`)
  }
}
