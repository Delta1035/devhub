import { homedir } from 'node:os'
import { DevhubError, type DevhubApi } from '@devhub/shared'
import type { PromptGitRunner } from '../prompts/prompt-git-runner'
import { createSkillService } from '../skills/skill-service'

export function createSkillApi(
  dataDir: string,
  git: PromptGitRunner,
  home = homedir()
): Pick<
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
  const service = createSkillService(dataDir, home, git)
  return {
    listSkills: () => safe(() => service.list()),
    importSkills: (client) => safe(() => service.import(client)),
    installSkill: (name, source) => safe(() => service.install(name, source)),
    setSkillEnabled: (name, client, enabled) => safe(() => service.toggle(name, client, enabled)),
    releaseSkill: (name, client) => safe(() => service.release(name, client)),
    updateSkill: (name) => safe(() => service.update(name)),
    uninstallSkill: (name) => safe(() => service.uninstall(name)),
    listSkillBackups: () => safe(() => service.listBackups()),
    restoreSkillBackup: (id) => safe(() => service.restoreBackup(id))
  }
}
async function safe<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    const code = error instanceof Error ? error.message : ''
    const messages: Record<string, string> = {
      SKILL_CONFLICT: '存在同名 Skill，未覆盖',
      SKILL_CHANGED: 'Skill 文件已变化或丢失，未覆盖',
      SKILL_UNSAFE: 'Skill 包含不安全的文件或链接，未进行修改',
      SKILL_TOO_LARGE: 'Skill 文件过多或过大',
      SKILL_INVALID: 'Skill 缺少 SKILL.md',
      SKILL_PENDING: '上次操作未完成，请检查客户端文件并解除管理',
      SKILL_DISABLE_FIRST: '请先在所有客户端停用此 Skill',
      SKILL_NO_SOURCE: '本机导入的 Skill 没有仓库来源',
      SKILL_NOT_FOUND: 'Skill 不存在',
      SKILL_FETCH_FAILED: '无法读取仓库，请检查地址、分支和网络'
    }
    throw new DevhubError(
      'INVALID_INPUT',
      messages[code] ?? 'Skill 操作失败，请检查输入、文件权限和仓库配置'
    )
  }
}
