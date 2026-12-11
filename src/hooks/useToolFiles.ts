import { useEffect } from 'react'
import { useFileSet } from './useFileSet'
import { disposePdf, loadPdfFiles, type LoadedPdf } from '@/lib/files'
import { warmUpPdfjs } from '@/lib/pdfjs'

export const useToolFiles = ({ multiple }: { multiple: boolean }) => {
  useEffect(warmUpPdfjs, [])
  return useFileSet<LoadedPdf>(loadPdfFiles, disposePdf, multiple)
}

export type ToolFiles = ReturnType<typeof useToolFiles>
