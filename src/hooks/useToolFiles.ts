import { useCallback, useEffect, useRef, useState } from 'react'
import { disposePdf, loadPdfFiles, type FileError, type LoadedPdf } from '@/lib/files'

export function useToolFiles({ multiple }: { multiple: boolean }) {
  const [files, setFiles] = useState<LoadedPdf[]>([])
  const [errors, setErrors] = useState<FileError[]>([])
  const [loading, setLoading] = useState(false)
  const filesRef = useRef(files)
  filesRef.current = files

  useEffect(() => () => filesRef.current.forEach(disposePdf), [])

  const add = useCallback(async (incoming: File[], rejected: string[] = []) => {
    setLoading(true)
    try {
      const { loaded, errors } = await loadPdfFiles(multiple ? incoming : incoming.slice(0, 1))
      setErrors([...rejected.map((fileName) => ({ fileName, code: 'notPdf' as const })), ...errors])
      setFiles((prev) => {
        if (multiple) return [...prev, ...loaded]
        if (loaded.length) { prev.forEach(disposePdf); return loaded }
        return prev
      })
    } finally {
      setLoading(false)
    }
  }, [multiple])

  const remove = useCallback((id: string) => {
    setFiles((prev) => {
      prev.filter((f) => f.id === id).forEach(disposePdf)
      return prev.filter((f) => f.id !== id)
    })
  }, [])

  const reset = useCallback(() => {
    setFiles((prev) => { prev.forEach(disposePdf); return [] })
    setErrors([])
  }, [])

  return { files, setFiles, errors, loading, add, remove, reset }
}

export type ToolFiles = ReturnType<typeof useToolFiles>
