import type { DevhubApi, McpServerView } from '@devhub/shared'

export function createMockMcpApi(): Pick<
  DevhubApi,
  | 'listMcpServers'
  | 'saveMcpServer'
  | 'deleteMcpServer'
  | 'importMcpServers'
  | 'setMcpServerEnabled'
  | 'releaseMcpServer'
> {
  const rows: McpServerView[] = []
  return {
    async listMcpServers() {
      return structuredClone(rows)
    },
    async saveMcpServer(server) {
      const existing = rows.find((row) => row.server.name === server.name)
      if (existing) existing.server = server
      else rows.push({ server, enabled: { claude: false, codex: false }, attention: null })
    },
    async deleteMcpServer(name) {
      const index = rows.findIndex((row) => row.server.name === name)
      if (index >= 0) rows.splice(index, 1)
    },
    async importMcpServers() {
      return { imported: 0, skipped: 0 }
    },
    async setMcpServerEnabled(name, client, enabled) {
      const row = rows.find((item) => item.server.name === name)
      if (row) row.enabled[client] = enabled
    },
    async releaseMcpServer(name, client) {
      const row = rows.find((item) => item.server.name === name)
      if (row) {
        row.enabled[client] = false
        row.attention = null
      }
    }
  }
}
