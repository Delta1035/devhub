import {
  skillNameSchema,
  skillRepositorySchema,
  type DevhubApi,
  type SkillBackup,
  type SkillClient,
  type SkillView
} from '@devhub/shared'

type SkillApi = Pick<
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
>
type Draft = { name: string; url: string; branch: string; path: string }
type State = {
  rows: SkillView[]
  backups: SkillBackup[]
  query: string
  draft: Draft
  busy: boolean
  error: string | null
  message: string | null
}
interface SkillController {
  subscribe(listener: () => void): () => void
  getSnapshot(): State
  load(): Promise<void>
  setQuery(query: string): void
  visible(): SkillView[]
  patch(patch: Partial<Draft>): void
  import(client: SkillClient): Promise<void>
  install(): Promise<void>
  toggle(name: string, client: SkillClient, enabled: boolean): Promise<void>
  release(name: string, client: SkillClient): Promise<void>
  restore(id: string): Promise<void>
  update(name: string): Promise<void>
  uninstall(name: string): Promise<void>
}
export function createSkillController(api: SkillApi): SkillController {
  let state: State = {
    rows: [],
    backups: [],
    query: '',
    draft: { name: '', url: '', branch: 'main', path: '' },
    busy: false,
    error: null,
    message: null
  }
  const listeners = new Set<() => void>()
  const update = (patch: Partial<State>): void => {
    state = { ...state, ...patch }
    listeners.forEach((listener) => listener())
  }
  async function load(): Promise<void> {
    try {
      update({ rows: await api.listSkills(), backups: await api.listSkillBackups(), error: null })
    } catch (error) {
      update({ error: error instanceof Error ? error.message : String(error) })
    }
  }
  async function action(run: () => Promise<string>): Promise<void> {
    if (state.busy) return
    update({ busy: true, error: null, message: null })
    try {
      const message = await run()
      update({ rows: await api.listSkills(), backups: await api.listSkillBackups(), message })
    } catch (error) {
      update({
        rows: await api.listSkills().catch(() => state.rows),
        error: error instanceof Error ? error.message : String(error)
      })
    } finally {
      update({ busy: false })
    }
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getSnapshot: () => state,
    load,
    setQuery(query: string) {
      update({ query })
    },
    visible() {
      const query = state.query.trim().toLowerCase()
      return state.rows.filter((row) =>
        [row.name, row.source?.url ?? ''].some((value) => value.toLowerCase().includes(query))
      )
    },
    patch(patch: Partial<Draft>) {
      update({ draft: { ...state.draft, ...patch } })
    },
    import(client: SkillClient) {
      return action(async () => {
        const result = await api.importSkills(client)
        return `已导入 ${result.imported} 项，跳过 ${result.skipped} 项`
      })
    },
    install() {
      return action(async () => {
        const name = skillNameSchema.safeParse(state.draft.name)
        const source = skillRepositorySchema.safeParse({
          url: state.draft.url,
          branch: state.draft.branch,
          path: state.draft.path
        })
        if (!name.success || !source.success)
          throw new Error('请检查 Skill 名称、HTTPS 仓库地址、分支和仓库内路径')
        await api.installSkill(name.data, source.data)
        return '已从仓库安装 Skill'
      })
    },
    toggle(name: string, client: SkillClient, enabled: boolean) {
      return action(async () => {
        await api.setSkillEnabled(name, client, enabled)
        return enabled ? '已启用' : '已停用，原文件已备份'
      })
    },
    release(name: string, client: SkillClient) {
      return action(async () => {
        await api.releaseSkill(name, client)
        return '已解除管理，客户端文件保持不变'
      })
    },
    restore(id: string) {
      return action(async () => {
        await api.restoreSkillBackup(id)
        return '已恢复备份，请按需启用客户端'
      })
    },
    update(name: string) {
      return action(async () => `更新完成，备份：${await api.updateSkill(name)}`)
    },
    uninstall(name: string) {
      return action(async () => `卸载完成，备份：${await api.uninstallSkill(name)}`)
    }
  }
}
