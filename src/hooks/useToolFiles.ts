import { useFileSet } from './useFileSet'
import { disposePdf, loadPdfFiles, type LoadedPdf } from '@/lib/files'

export const useToolFiles = ({ multiple }: { multiple: boolean }) =>
  useFileSet<LoadedPdf>(loadPdfFiles, disposePdf, multiple)

export type ToolFiles = ReturnType<typeof useToolFiles>
