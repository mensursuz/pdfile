import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { FileDropzone } from './FileDropzone'
import { Alert, FileErrors, JobError } from './Alerts'
import { ProcessingOverlay } from './ProcessingOverlay'
import { ResultPanel } from './ResultPanel'
import type { ToolFiles } from '@/hooks/useToolFiles'
import type { Job } from '@/hooks/useJob'
import { isMobileViewport, sizeWarning } from '@/lib/limits'
import { formatBytes } from '@/lib/utils'
import { Progress } from '@/components/ui/progress'

interface Props {
  toolId: string
  multiple: boolean
  files: ToolFiles
  job: Job
  /** Main area (thumbnails etc.), shown once files are loaded. */
  workspace: ReactNode
  /** Side panel with options and the action button. */
  options: ReactNode
}

/** Shared flow for every tool: select → options → process → download. */
export function ToolShell({ toolId, multiple, files, job, workspace, options }: Props) {
  const { t } = useTranslation()
  const { state } = job
  const totalBytes = files.files.reduce((s, f) => s + f.bytes.byteLength, 0)
  const totalPages = files.files.reduce((s, f) => s + f.pageCount, 0)
  const warning = files.files.length > 0 && sizeWarning(totalBytes, totalPages, isMobileViewport())

  const header = (
    <div className="py-8 text-center">
      <h1 className="text-3xl font-bold tracking-tight">{t(`tools.${toolId}.title`)}</h1>
      <p className="mt-2 text-muted-foreground">{t(`tools.${toolId}.desc`)}</p>
    </div>
  )

  if (state.status === 'done') {
    return (
      <div className="mx-auto max-w-6xl px-4">
        {header}
        <ResultPanel results={state.results} zipName={state.zipName} onReset={() => { job.reset(); files.reset() }} />
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-6xl px-4">
      {header}
      {files.files.length === 0 ? (
        <div className="mx-auto max-w-2xl space-y-4">
          <FileDropzone multiple={multiple} onFiles={(a, r) => void files.add(a, r)} disabled={files.loading} />
          {files.loading && <Progress indeterminate aria-label={t('common.loading')} />}
          <FileErrors errors={files.errors} />
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <section className="min-w-0 space-y-3">
            <FileErrors errors={files.errors} />
            {warning && (
              <Alert kind="warning">{t('warnings.large', { size: formatBytes(totalBytes), pages: totalPages })}</Alert>
            )}
            {workspace}
          </section>
          <aside className="h-fit space-y-4 rounded-xl border bg-card p-4 lg:sticky lg:top-20">
            {options}
            {state.status === 'error' && <JobError error={state.error} fileName={files.files[0]?.file.name} />}
            <FileDropzone compact multiple={multiple} onFiles={(a, r) => void files.add(a, r)} disabled={files.loading} />
          </aside>
        </div>
      )}
      {state.status === 'running' && <ProcessingOverlay onCancel={job.cancel} />}
    </div>
  )
}
