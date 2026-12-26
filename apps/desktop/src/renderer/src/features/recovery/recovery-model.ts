import type {
  RecoveryItem,
  SessionRecoveryRestoreResult,
  SessionRecoveryState
} from '@devhub/shared'

export interface RecoveryCopy {
  title: string
  description: string
}

export function describeRecoveryReason(state: SessionRecoveryState): RecoveryCopy {
  if (state.reason === 'update') {
    const versionNote =
      state.previousVersion &&
      state.currentVersion &&
      state.previousVersion !== state.currentVersion
        ? `已从 v${state.previousVersion} 更新到 v${state.currentVersion}。`
        : '应用已更新。'
    return {
      title: '更新完成，是否恢复之前的任务？',
      description: `${versionNote}更新前仍有以下任务正在运行，可一键重新启动。`
    }
  }

  if (state.reason === 'crash') {
    const orphanNote =
      state.orphanCount > 0
        ? `另有 ${state.orphanCount} 个上次遗留进程仍在后台运行，一键恢复前会先自动结束它们以避免端口冲突。`
        : '可选择需要重新启动的任务。'
    return {
      title: '检测到上次异常退出，是否恢复之前的任务？',
      description: `上次运行意外中断，以下任务此前处于运行状态。${orphanNote}`
    }
  }

  return {
    title: '是否恢复上次退出前运行的任务？',
    description: '上次退出时仍有以下任务正在运行，可一键重新启动。'
  }
}

export function defaultRecoverySelection(items: readonly RecoveryItem[]): Set<string> {
  return new Set(items.map((item) => item.id))
}

export function toggleRecoveryItem(selected: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selected)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  return next
}

export function toggleAllRecoveryItems(
  items: readonly RecoveryItem[],
  selected: ReadonlySet<string>
): Set<string> {
  const allSelected = items.length > 0 && items.every((item) => selected.has(item.id))
  return allSelected ? new Set() : defaultRecoverySelection(items)
}

export function recoveryItemSummary(item: RecoveryItem): {
  badge: string
  title: string
  subtitle?: string
} {
  if (item.kind === 'group') {
    return { badge: '批量任务', title: item.name }
  }
  if (item.kind === 'script') {
    return {
      badge: '脚本',
      title: `${item.projectName} · ${item.title}`,
      subtitle: item.command
    }
  }
  return {
    badge: '终端',
    title: `${item.projectName} · ${item.title}`,
    subtitle: item.shellId
  }
}

export function formatRestoreOutcome(result: SessionRecoveryRestoreResult): {
  type: 'success' | 'warning' | 'error' | 'info'
  title: string
  message: string
} {
  if (result.failed.length === 0 && result.restoredCount > 0) {
    return {
      type: 'success',
      title: '任务恢复完成',
      message: `已重新启动 ${result.restoredCount} 个任务`
    }
  }
  if (result.restoredCount > 0 && result.failed.length > 0) {
    const details = result.failed.map((item) => `${item.label}（${item.message}）`).join('；')
    return {
      type: 'warning',
      title: '部分任务恢复失败',
      message: `已恢复 ${result.restoredCount} 个，${result.failed.length} 个失败：${details}`
    }
  }
  if (result.failed.length > 0) {
    const details = result.failed.map((item) => `${item.label}（${item.message}）`).join('；')
    return {
      type: 'error',
      title: '任务恢复失败',
      message: details
    }
  }
  return {
    type: 'info',
    title: '未恢复任何任务',
    message: '未选中任何需要恢复的任务'
  }
}
