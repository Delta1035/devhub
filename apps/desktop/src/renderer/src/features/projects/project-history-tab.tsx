import { useState } from 'react'
import { Download, FileText, History, RotateCw, Trash2 } from 'lucide-react'
import {
  filterRunRecordsByRange,
  type Project,
  type RunHistoryRange,
  type RunRecord,
  type Script
} from '@devhub/shared'
import { api } from '@renderer/api'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { HistoryToolbar } from '@renderer/features/projects/history-toolbar'
import { HistoryLogDialog } from '@renderer/features/runs/history-log-dialog'
import { RunDetailPanel } from '@renderer/features/runs/run-detail-panel'
import {
  collectHistoryLogs,
  downloadTextFile,
  historyLogFileName
} from '@renderer/features/runs/run-history-export'
import {
  classifyRunRecord,
  countRunOutcomes,
  filterRunRecords,
  runDurationMs,
  type RunStatusFilter
} from '@renderer/features/runs/run-record-status'
import {
  formatDuration,
  formatStartTime,
  useClearRunHistory,
  useRunHistory
} from '@renderer/features/runs/use-run-history'
import { cn } from '@renderer/lib/utils'

interface ProjectHistoryTabProps {
  project: Project
  scripts: Script[]
}

export function ProjectHistoryTab({ project, scripts }: ProjectHistoryTabProps): React.JSX.Element {
  const [selectedScriptId, setSelectedScriptId] = useState<string>(scripts[0]?.id ?? '')
  const [statusFilter, setStatusFilter] = useState<RunStatusFilter>('all')
  const [rangeFilter, setRangeFilter] = useState<RunHistoryRange>('all')
  const [viewLogRecord, setViewLogRecord] = useState<RunRecord | null>(null)
  const [activeRecord, setActiveRecord] = useState<RunRecord | null>(null)

  const selectedScript = scripts.find((s) => s.id === selectedScriptId) ?? scripts[0]
  const history = useRunHistory(project.id, selectedScript?.id ?? '', Boolean(selectedScript))
  const clearHistory = useClearRunHistory(project.id, selectedScript?.id ?? '')

  const rawRecords = history.data ?? []
  const rangeRecords = filterRunRecordsByRange(rawRecords, rangeFilter)
  const counts = countRunOutcomes(rangeRecords)
  const filteredRecords = filterRunRecords(rangeRecords, statusFilter)

  const handleRerun = (record: RunRecord): void => {
    api.startScript(record.projectId, record.scriptId).catch(() => undefined)
  }

  const handleExportLogs = async (): Promise<void> => {
    const text = await collectHistoryLogs(filteredRecords, (record) =>
      api
        .getRunHistoryOutput(record.projectId, record.scriptId, record.runId)
        .then((res) => res?.data ?? null)
        .catch(() => null)
    )
    downloadTextFile(historyLogFileName(project.name, selectedScript?.name ?? null), text)
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
      {/* 左栏：运行表与筛选 */}
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-4 md:p-6 overflow-y-auto">
        {/* Header aligned with pen/devhub.pen */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 pb-2">
          <div className="flex items-center gap-2">
            <h3 className="font-heading text-base font-semibold text-foreground">运行历史</h3>
            <span className="rounded bg-secondary/80 px-2 py-0.5 font-mono text-[11px] font-medium text-foreground">
              {project.name}
            </span>
          </div>

          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={handleExportLogs}
              title="导出当前筛选结果的完整日志"
              aria-label="导出日志"
              className="text-muted-foreground hover:text-foreground"
            >
              <Download />
            </Button>
            {selectedScript && rawRecords.length > 0 && (
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => clearHistory.mutate()}
                disabled={clearHistory.isPending}
                title="清空历史（不结束正在运行的进程）"
                aria-label="清空历史"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 />
              </Button>
            )}
          </div>
        </header>

        <HistoryToolbar
          scripts={scripts}
          selectedScriptId={selectedScript?.id ?? ''}
          counts={counts}
          statusFilter={statusFilter}
          rangeFilter={rangeFilter}
          onScriptSelect={(scriptId) => {
            setSelectedScriptId(scriptId)
            setActiveRecord(null)
          }}
          onStatusFilterChange={setStatusFilter}
          onRangeFilterChange={setRangeFilter}
        />

        {/* History Table */}
        <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-border/80 bg-card/60">
          {filteredRecords.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-12 text-center">
              <History className="size-8 text-muted-foreground/40 mb-2" />
              <p className="text-xs text-muted-foreground">
                {history.isPending
                  ? '正在加载运行记录…'
                  : rawRecords.length === 0
                    ? '该脚本暂无历史运行记录'
                    : '没有符合当前筛选条件的记录'}
              </p>
            </div>
          ) : (
            <table className="w-full min-w-[620px] text-left text-xs">
              <thead className="border-b border-border/80 bg-secondary/40 text-[11px] font-medium text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5">命令详情</th>
                  <th className="px-4 py-2.5">开始时间</th>
                  <th className="px-4 py-2.5 font-mono">耗时</th>
                  <th className="px-4 py-2.5">状态</th>
                  <th className="px-4 py-2.5 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60 font-mono">
                {filteredRecords.map((record) => {
                  const outcome = classifyRunRecord(record)
                  const failed = outcome === 'failed'
                  const stopped = outcome === 'stopped'
                  const isSelected = activeRecord?.runId === record.runId
                  const durationMs = runDurationMs(record)

                  return (
                    <tr
                      key={record.runId}
                      onClick={() => setActiveRecord(record)}
                      className={cn(
                        'cursor-pointer transition-colors',
                        isSelected ? 'bg-accent/40 font-medium' : 'hover:bg-secondary/40'
                      )}
                    >
                      <td
                        className="max-w-xs truncate px-4 py-3 text-muted-foreground"
                        title={record.command}
                      >
                        {record.command}
                      </td>

                      <td className="px-4 py-3 text-muted-foreground">
                        {formatStartTime(record.startedAt)}
                      </td>

                      <td className="px-4 py-3 font-mono text-muted-foreground">
                        {formatDuration(durationMs)}
                      </td>

                      <td className="px-4 py-3">
                        <Badge
                          variant={failed ? 'destructive' : stopped ? 'secondary' : 'default'}
                          className={cn(
                            'h-5 gap-1 px-2 text-[10px]',
                            !failed &&
                              !stopped &&
                              'border-transparent bg-primary/15 text-primary hover:bg-primary/20'
                          )}
                        >
                          <span
                            className={cn(
                              'size-1.5 rounded-full',
                              !failed && !stopped && 'bg-primary',
                              failed && 'bg-destructive',
                              stopped && 'bg-muted-foreground'
                            )}
                          />
                          {failed
                            ? `失败 (${record.exitCode ?? '未知'})`
                            : stopped
                              ? '已中止'
                              : '成功'}
                        </Badge>
                      </td>

                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleRerun(record)
                            }}
                            title="重新运行"
                            aria-label="重新运行"
                            className="size-7 text-muted-foreground hover:text-foreground"
                          >
                            <RotateCw className="size-3" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={(e) => {
                              e.stopPropagation()
                              setViewLogRecord(record)
                            }}
                            className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground"
                          >
                            <FileText className="size-3" />
                            日志
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* 右栏：运行详情内联面板 (zvLWR) */}
      {activeRecord && (
        <>
          <button
            type="button"
            aria-label="关闭运行详情"
            onClick={() => setActiveRecord(null)}
            className="fixed inset-0 z-30 bg-black/20 md:hidden"
          />
          <RunDetailPanel
            record={activeRecord}
            scriptName={selectedScript?.name ?? activeRecord.scriptId}
            onClose={() => setActiveRecord(null)}
            onRerun={() => handleRerun(activeRecord)}
            onViewFullLog={() => setViewLogRecord(activeRecord)}
          />
        </>
      )}

      {/* 全屏日志弹窗 */}
      {viewLogRecord && (
        <HistoryLogDialog
          record={viewLogRecord}
          scriptName={selectedScript?.name ?? viewLogRecord.scriptId}
          onClose={() => setViewLogRecord(null)}
        />
      )}
    </div>
  )
}
