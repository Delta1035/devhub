import { execFile } from 'child_process'
import { readlink } from 'fs/promises'
import path from 'path'
import { promisify } from 'util'

export type ReadProcessCwds = (pids: number[]) => Promise<Map<number, string>>

export interface ProcessCwdDeps {
  platform: NodeJS.Platform
  readlink?: (targetPath: string) => Promise<string>
  execFile?: (file: string, args: string[], timeoutMs: number) => Promise<{ stdout: string }>
}

const execFileAsync = promisify(execFile)

const WINDOWS_CWD_SCRIPT = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class DevHubProcCwd {
  [StructLayout(LayoutKind.Sequential)]
  private struct PROCESS_BASIC_INFORMATION {
    public IntPtr Reserved1;
    public IntPtr PebBaseAddress;
    public IntPtr Reserved2_0;
    public IntPtr Reserved2_1;
    public IntPtr UniqueProcessId;
    public IntPtr Reserved3;
  }

  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);

  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern bool CloseHandle(IntPtr handle);

  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern bool ReadProcessMemory(
    IntPtr process, IntPtr baseAddress, byte[] buffer, int size, out int read);

  [DllImport("ntdll.dll")]
  private static extern int NtQueryInformationProcess(
    IntPtr process, int infoClass, ref PROCESS_BASIC_INFORMATION info, int length, out int retLen);

  public static string GetCwd(int pid) {
    IntPtr handle = OpenProcess(0x0410, false, pid); // QUERY_INFORMATION | VM_READ
    if (handle == IntPtr.Zero) return null;
    try {
      PROCESS_BASIC_INFORMATION pbi = new PROCESS_BASIC_INFORMATION();
      int retLen;
      if (NtQueryInformationProcess(handle, 0, ref pbi, Marshal.SizeOf(pbi), out retLen) != 0) return null;
      if (pbi.PebBaseAddress == IntPtr.Zero) return null;

      byte[] ptrBuf = new byte[8];
      int read;
      // 64-bit PEB: ProcessParameters at +0x20
      if (!ReadProcessMemory(handle, IntPtr.Add(pbi.PebBaseAddress, 0x20), ptrBuf, 8, out read) || read != 8) return null;
      IntPtr procParams = new IntPtr(BitConverter.ToInt64(ptrBuf, 0));
      if (procParams == IntPtr.Zero) return null;

      // RTL_USER_PROCESS_PARAMETERS: CurrentDirectory.DosPath (UNICODE_STRING) at +0x38
      byte[] usBuf = new byte[16];
      if (!ReadProcessMemory(handle, IntPtr.Add(procParams, 0x38), usBuf, 16, out read) || read != 16) return null;
      ushort length = BitConverter.ToUInt16(usBuf, 0);
      IntPtr strPtr = new IntPtr(BitConverter.ToInt64(usBuf, 8));
      if (length == 0 || strPtr == IntPtr.Zero || length > 65534) return null;

      byte[] strBuf = new byte[length];
      if (!ReadProcessMemory(handle, strPtr, strBuf, length, out read) || read != length) return null;
      return Encoding.Unicode.GetString(strBuf);
    } catch {
      return null;
    } finally {
      CloseHandle(handle);
    }
  }
}
"@
`

export function parseWindowsCwdOutput(stdout: string): Map<number, string> {
  const result = new Map<number, string>()
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trimEnd()
    if (!line) continue
    const tabIndex = line.indexOf('\t')
    if (tabIndex <= 0) continue
    const pidText = line.slice(0, tabIndex).trim()
    const cwd = line.slice(tabIndex + 1).trim()
    if (!/^\d+$/.test(pidText) || !cwd) continue
    result.set(Number(pidText), path.win32.normalize(cwd))
  }
  return result
}

export function createProcessCwdReader({
  platform,
  readlink: readLinkFn = readlink,
  execFile: exec = (file, args, timeoutMs) =>
    execFileAsync(file, args, { windowsHide: true, timeout: timeoutMs })
}: ProcessCwdDeps): ReadProcessCwds {
  if (platform === 'linux') {
    return async (pids) => {
      const result = new Map<number, string>()
      await Promise.all(
        pids
          .filter((pid) => Number.isInteger(pid) && pid > 0)
          .map(async (pid) => {
            const cwd = await readLinkFn(`/proc/${pid}/cwd`).catch(() => '')
            if (cwd) result.set(pid, cwd)
          })
      )
      return result
    }
  }

  if (platform === 'win32') {
    return async (pids) => {
      const ids = pids.filter((pid) => Number.isInteger(pid) && pid > 0)
      if (ids.length === 0) return new Map()
      const script =
        `${WINDOWS_CWD_SCRIPT}\n` +
        `foreach ($id in @(${ids.join(',')})) {\n` +
        `  $cwd = [DevHubProcCwd]::GetCwd($id)\n` +
        `  if ($cwd) { Write-Output "$id\`t$cwd" }\n` +
        `}\n` +
        `exit 0`
      const { stdout } = await exec(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', script],
        5000
      ).catch(() => ({ stdout: '' }))
      return parseWindowsCwdOutput(stdout)
    }
  }

  return async () => new Map()
}

const OSC7_PREFIX = '\u001b]7;file://'
const BEL = '\u0007'
const ST = '\u001b\\'

/** Converts a file:// URI host + path from an OSC 7 sequence into a local directory path. */
export function normalizeOsc7Path(
  host: string,
  rawPath: string,
  platform: NodeJS.Platform
): string | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(rawPath)
  } catch {
    return null
  }
  if (!decoded) return null

  if (platform === 'win32') {
    if (host && host.toLowerCase() !== 'localhost') {
      return path.win32.normalize(`\\\\${host}${decoded.replace(/\//g, '\\')}`)
    }
    const driveWithColon = /^\/([a-zA-Z]:(?:\/.*)?)$/.exec(decoded)
    if (driveWithColon?.[1]) {
      return path.win32.normalize(driveWithColon[1])
    }
    const msysDrive = /^\/([a-zA-Z])(?:\/(.*))?$/.exec(decoded)
    if (msysDrive?.[1]) {
      const rest = msysDrive[2] ?? ''
      return path.win32.normalize(`${msysDrive[1].toUpperCase()}:/${rest}`)
    }
    return path.win32.normalize(decoded)
  }

  return path.posix.normalize(decoded)
}

/** Extracts the latest OSC 7 working directory from terminal output chunks. */
export class Osc7CwdTracker {
  private tail = ''
  private cwd: string | undefined

  constructor(private readonly platform: NodeJS.Platform) {}

  feed(chunk: string): void {
    const combined = this.tail + chunk
    this.tail = ''

    let searchFrom = 0
    while (true) {
      const start = combined.indexOf(OSC7_PREFIX, searchFrom)
      if (start === -1) break

      const bodyStart = start + OSC7_PREFIX.length
      const belIndex = combined.indexOf(BEL, bodyStart)
      const stIndex = combined.indexOf(ST, bodyStart)
      let end = -1
      let nextPos = -1
      if (belIndex !== -1 && (stIndex === -1 || belIndex < stIndex)) {
        end = belIndex
        nextPos = belIndex + BEL.length
      } else if (stIndex !== -1) {
        end = stIndex
        nextPos = stIndex + ST.length
      }

      if (end === -1) {
        if (combined.length - start < 1024) {
          this.tail = combined.slice(start)
        }
        break
      }

      const payload = combined.slice(bodyStart, end)
      const slashIndex = payload.indexOf('/')
      if (slashIndex !== -1) {
        const host = payload.slice(0, slashIndex)
        const rawPath = payload.slice(slashIndex)
        const next = normalizeOsc7Path(host, rawPath, this.platform)
        if (next) this.cwd = next
      }
      searchFrom = nextPos
    }
  }

  getCwd(): string | undefined {
    return this.cwd
  }
}
