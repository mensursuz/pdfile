import { useDropzone } from 'react-dropzone'
import { useTranslation } from 'react-i18next'
import { FilePlus2, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export type Accept = 'pdf' | 'image' | 'docx' | 'xlsx' | 'pptx' | 'html'
const ACCEPT: Record<Accept, Record<string, string[]>> = {
  pdf: { 'application/pdf': ['.pdf'] },
  image: {
    'image/jpeg': ['.jpg', '.jpeg', '.jfif', '.jpe', '.pjpeg'], 'image/png': ['.png'], 'image/webp': ['.webp'],
    'image/gif': ['.gif'], 'image/bmp': ['.bmp', '.dib'], 'image/tiff': ['.tif', '.tiff'], 'image/svg+xml': ['.svg'],
    'image/heic': ['.heic'], 'image/heif': ['.heif'], 'image/avif': ['.avif'],
  },
  // Word/Excel/PowerPoint 97–2003 files are read too. RTF and OpenDocument files
  // are let through only so the loader can say clearly that it cannot read them.
  docx: { 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx', '.docm', '.dotx'], 'application/msword': ['.doc', '.dot'], 'application/rtf': ['.rtf'], 'application/vnd.oasis.opendocument.text': ['.odt'] },
  xlsx: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx', '.xlsm'], 'application/vnd.ms-excel': ['.xls'], 'application/vnd.oasis.opendocument.spreadsheet': ['.ods'] },
  pptx: { 'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx', '.pptm'], 'application/vnd.ms-powerpoint': ['.ppt', '.pps'], 'application/vnd.oasis.opendocument.presentation': ['.odp'] },
  html: { 'text/html': ['.html', '.htm'] },
}
const LABEL: Record<Accept, string> = { pdf: '', image: '', docx: 'Word (.docx, .doc)', xlsx: 'Excel (.xlsx, .xls)', pptx: 'PowerPoint (.pptx, .ppt)', html: 'HTML (.html)' }

interface Props {
  accept?: Accept
  multiple: boolean
  onFiles: (accepted: File[], rejectedNames: string[]) => void
  compact?: boolean
  disabled?: boolean
}

export function FileDropzone({ accept = 'pdf', multiple, onFiles, compact, disabled }: Props) {
  const { t } = useTranslation()
  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    accept: ACCEPT[accept],
    multiple,
    disabled,
    noClick: compact,
    onDrop: (accepted, rejected) => onFiles(accepted, rejected.map((r) => r.file.name)),
  })

  if (compact) {
    return (
      <div {...getRootProps()}>
        <input {...getInputProps()} />
        <Button type="button" variant="outline" onClick={open} disabled={disabled} className="w-full">
          <FilePlus2 /> {multiple ? t('common.addFiles') : t('common.changeFile')}
        </Button>
      </div>
    )
  }

  return (
    <div
      {...getRootProps()}
      className={cn(
        'flex cursor-pointer flex-col items-center justify-center gap-4 rounded-2xl border-2 border-dashed px-6 py-16 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        isDragActive ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/60',
      )}
    >
      <input {...getInputProps()} />
      <span className="rounded-full bg-primary/10 p-4 text-primary"><Upload className="size-8" aria-hidden /></span>
      {isDragActive ? (
        <p className="text-lg font-medium">{t('common.dropNow')}</p>
      ) : (
        <>
          <span className={cn('inline-flex h-12 items-center rounded-md bg-primary px-8 text-base font-medium text-primary-foreground')}>
            {accept === 'image' ? t('common.selectImages') : accept !== 'pdf' ? t('common.selectFiles', { type: LABEL[accept] }) : multiple ? t('common.selectPdfs') : t('common.selectPdf')}
          </span>
          <p className="text-sm text-muted-foreground">{t('common.orDrop')}</p>
        </>
      )}
    </div>
  )
}
