import { homedir } from 'node:os'
import { DevhubError, type DevhubApi } from '@devhub/shared'
import { createMcpService } from '../mcp/mcp-service'
import { createMcpAdapter, type McpCommandRunner } from '../mcp/mcp-adapters'

export function createMcpApi(
  dataDir: string,
  homeDir = homedir(),
  resolveEnv?: () => Promise<NodeJS.ProcessEnv>,
  runCommand?: McpCommandRunner
): Pick<
  DevhubApi,
  | 'listMcpServers'
  | 'saveMcpServer'
  | 'deleteMcpServer'
  | 'importMcpServers'
  | 'setMcpServerEnabled'
  | 'releaseMcpServer'
> {
  const service = createMcpService(
    dataDir,
    homeDir,
    createMcpAdapter(homeDir, resolveEnv, runCommand)
  )
  return {
    listMcpServers: () => safe(() => service.list()),
    saveMcpServer: (server, expected) => safe(() => service.save(server, expected)),
    deleteMcpServer: (name) => safe(() => service.delete(name)),
    importMcpServers: (client) => safe(() => service.import(client)),
    setMcpServerEnabled: (name, client, enabled) =>
      safe(() => service.enable(name, client, enabled)),
    releaseMcpServer: (name, client) => safe(() => service.release(name, client))
  }
}

async function safe<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    if (error instanceof DevhubError) throw error
    const code = error instanceof Error ? error.message : ''
    const messages: Record<string, string> = {
      MCP_CONFIG_UNSAFE: '客户端配置不是安全的普通文件，未进行修改',
      MCP_CONFIG_CHANGED: '客户端的同名配置已存在或发生变化，未覆盖',
      MCP_CONFIG_INVALID: '客户端配置无效，未进行修改',
      MCP_LIBRARY_CHANGED: 'MCP 服务已存在或发生变化，请刷新后重试',
      MCP_PENDING_OPERATION: '上次操作结果不明确，请保留客户端配置并解除管理后重新导入',
      MCP_CODEX_CLI_FAILED: '无法使用 Codex CLI 读取或修改配置，请检查安装与配置',
      MCP_CODEX_SSE_UNSUPPORTED: 'Codex 不支持 SSE 类型的 MCP 服务',
      MCP_DISABLE_BEFORE_EDIT: '请先在所有客户端停用此服务，再编辑配置',
      MCP_DISABLE_BEFORE_DELETE: '请先在所有客户端停用此服务，再删除',
      MCP_NOT_FOUND: 'MCP 服务不存在'
    }
    const message = Object.hasOwn(messages, code) ? messages[code] : undefined
    throw new DevhubError(
      'INVALID_INPUT',
      message ?? 'MCP 操作失败，请检查输入和客户端配置；未记录配置内容'
    )
  }
}
