import { useState } from 'react'
import { Activity, FileCode, Rocket, Settings, Smartphone, Variable, Workflow } from 'lucide-react'
import type { Project, Script } from '@devhub/shared'
import { cn } from '@renderer/lib/utils'
import { ProjectSettingsEnv } from './project-settings-env'
import { ProjectSettingsGeneral } from './project-settings-general'
import { ProjectGroupList } from './project-settings-groups'
import { ProjectSettingsPorts } from './project-settings-ports'
import { ProjectSettingsRemote } from './project-settings-remote'
import { ProjectSettingsScripts } from './project-settings-scripts'
import { ProjectSettingsStart } from './project-settings-start'

interface ProjectSettingsTabProps {
  project: Project
  scripts: Script[]
  /** Switches to the batch workspace; null opens its list, a group id selects it. */
  onOpenBatch?: (groupId: string | null) => void
  /** Opens the global settings page. */
  onOpenSettings?: () => void
}

type SettingsSectionKey = 'general' | 'start' | 'scripts' | 'ports' | 'env' | 'groups' | 'remote'

const navItems: { key: SettingsSectionKey; label: string; icon: typeof Settings }[] = [
  { key: 'general', label: '常规设置', icon: Settings },
  { key: 'start', label: '启动行为', icon: Rocket },
  { key: 'scripts', label: '自定义脚本', icon: FileCode },
  { key: 'ports', label: '端口与健康检查', icon: Activity },
  { key: 'env', label: '环境变量', icon: Variable },
  { key: 'groups', label: '关联批量任务', icon: Workflow },
  { key: 'remote', label: '远程访问', icon: Smartphone }
]

const sectionDescriptions: Record<SettingsSectionKey, string> = {
  general: '项目信息与快捷操作',
  start: '端口检查、重复启动与日志跟随，写入 .devhub.yaml 的 start',
  scripts: '直接编辑项目根目录的 .devhub.yaml，保存后立即生效',
  ports: '脚本声明的端口、冲突处理策略与健康检查',
  env: '注入到本项目所有脚本的环境变量，写入 .devhub.yaml 的 env',
  groups: '包含本项目脚本的批量任务，可直接启动、停止或到任务中心编辑',
  remote: '这台电脑的远程访问状态，在全局设置中修改'
}

export function ProjectSettingsTab({
  project,
  scripts,
  onOpenBatch,
  onOpenSettings
}: ProjectSettingsTabProps): React.JSX.Element {
  const [activeSection, setActiveSection] = useState<SettingsSectionKey>('scripts')

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background text-foreground">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border bg-card/60 px-4 py-3 md:px-6 md:py-3.5">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="font-heading text-base font-semibold text-foreground">项目设置</h3>
            <span className="rounded bg-secondary/80 px-2 py-0.5 font-mono text-[11px] font-medium text-foreground">
              {project.name}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            配置保存在项目根目录的 <code className="font-mono text-foreground">.devhub.yaml</code>
            ，可随仓库提交。
          </p>
        </div>
        <p className="text-xs text-muted-foreground">{sectionDescriptions[activeSection]}</p>
      </header>

      {/* Split Body */}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Left Nav (196px) */}
        <aside className="flex w-full shrink-0 gap-1 overflow-x-auto border-b border-border bg-sidebar p-2 md:w-52 md:flex-col md:overflow-visible md:border-b-0 md:border-r md:p-3">
          {navItems.map((item) => {
            const Icon = item.icon
            const isActive = activeSection === item.key
            return (
              <button
                key={item.key}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => setActiveSection(item.key)}
                className={cn(
                  'flex shrink-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-xs transition-colors md:w-full',
                  isActive
                    ? 'bg-secondary font-medium text-foreground shadow-xs'
                    : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
                )}
              >
                <Icon className={cn('size-3.5 shrink-0', isActive && 'text-primary')} />
                <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>
              </button>
            )
          })}
        </aside>

        {/* Right Content Area */}
        <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-6">
          {activeSection === 'general' && <ProjectSettingsGeneral project={project} />}

          {activeSection === 'start' && <ProjectSettingsStart project={project} />}

          {activeSection === 'scripts' && (
            <ProjectSettingsScripts project={project} detectedCount={scripts.length} />
          )}

          {activeSection === 'ports' && (
            <ProjectSettingsPorts project={project} scripts={scripts} />
          )}

          {activeSection === 'env' && <ProjectSettingsEnv project={project} />}

          {activeSection === 'groups' && (
            <ProjectGroupList project={project} onOpenBatch={onOpenBatch} />
          )}

          {activeSection === 'remote' && (
            <ProjectSettingsRemote project={project} onOpenSettings={onOpenSettings} />
          )}
        </div>
      </div>
    </div>
  )
}
