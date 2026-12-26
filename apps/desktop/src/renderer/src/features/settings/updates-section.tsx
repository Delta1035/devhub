import { Button } from '@renderer/components/ui/button'
import { useAppInfo } from '@renderer/features/app-info/use-app-info'
import { buildUpdateStatusView } from '@renderer/features/updates/update-status-view'
import { updateActions, useUpdateStatus } from '@renderer/features/updates/use-update'
import { SettingRow, SettingsSection } from './settings-controls'

export function UpdatesSection(): React.JSX.Element {
  const appInfo = useAppInfo()
  const status = useUpdateStatus()
  const view = buildUpdateStatusView(status)

  return (
    <SettingsSection title="关于与更新">
      <SettingRow
        label={`DevHub ${appInfo.data ? `v${appInfo.data.version}` : ''}`}
        description={
          <span role="status" className="flex flex-col gap-1">
            <span>{view.text}</span>
            {view.hint && (
              <span className="break-all text-xs text-muted-foreground">{view.hint}</span>
            )}
          </span>
        }
      >
        {view.showDownload && (
          <Button size="sm" onClick={() => void updateActions.download()}>
            下载更新
          </Button>
        )}
        {view.showInstall && (
          <Button size="sm" onClick={() => void updateActions.install()}>
            {view.installLabel}
          </Button>
        )}
        {view.showCheck && (
          <Button
            variant="outline"
            size="sm"
            disabled={view.busy}
            onClick={() => void updateActions.check()}
          >
            检查更新
          </Button>
        )}
      </SettingRow>
    </SettingsSection>
  )
}
