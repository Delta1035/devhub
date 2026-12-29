import type { DevhubApi, SkillView } from '@devhub/shared'
export function createMockSkillApi(): Pick<
  DevhubApi,
  | 'listSkills'
  | 'importSkills'
  | 'installSkill'
  | 'setSkillEnabled'
  | 'releaseSkill'
  | 'updateSkill'
  | 'uninstallSkill'
  | 'listSkillBackups'
  | 'restoreSkillBackup'
> {
  const rows: SkillView[] = []
  return {
    async listSkills() {
      return structuredClone(rows)
    },
    async importSkills() {
      return { imported: 0, skipped: 0 }
    },
    async installSkill(name, source) {
      rows.push({ name, source, enabled: { claude: false, codex: false }, attention: null })
    },
    async setSkillEnabled(name, client, enabled) {
      const row = rows.find((item) => item.name === name)
      if (row) row.enabled[client] = enabled
    },
    async releaseSkill(name, client) {
      const row = rows.find((item) => item.name === name)
      if (row) {
        row.enabled[client] = false
        row.attention = null
      }
    },
    async listSkillBackups() {
      return []
    },
    async restoreSkillBackup() {
      return undefined
    },
    async updateSkill() {
      return 'backup'
    },
    async uninstallSkill(name) {
      const i = rows.findIndex((item) => item.name === name)
      if (i >= 0) rows.splice(i, 1)
      return 'backup'
    }
  }
}
