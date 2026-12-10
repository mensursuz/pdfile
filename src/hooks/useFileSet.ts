import { useCallback, useEffect, useRef, useState } from 'react'
import type { FileError, InputFile } from '@/lib/files'

type Loader<T> = (files: File[]) => Promise<{ loaded: T[]; errors: FileError[] }>

/** File list state shared by all tools: add (async load + validation), remove, reorder, reset. */
export function useFileSet<T extends InputFile>(loader: Loader<T>, dispose: (f: T) => void, multiple: boolean) {
  const [files, setFiles] = useState<T[]>([])
  const [errors, setErrors] = useState<FileError[]>([])
  const [loading, setLoading] = useState(false)
  const filesRef = useRef(files)
  filesRef.current = files
  const disposeRef = useRef(dispose)
  disposeRef.current = dispose

  useEffect(() => () => filesRef.current.forEach((f) => disposeRef.current(f)), [])

  const add = useCallback(async (incoming: File[], rejected: string[] = [], rejectCode: FileError['code'] = 'notPdf') => {
    setLoading(true)
    try {
      const { loaded, errors } = await loader(multiple ? incoming : incoming.slice(0, 1))
      setErrors([...rejected.map((fileName) => ({ fileName, code: rejectCode })), ...errors])
      setFiles((prev) => {
        if (multiple) return [...prev, ...loaded]
        if (loaded.length) { prev.forEach((f) => disposeRef.current(f)); return loaded }
        return prev
      })
    } finally {
      setLoading(false)
    }
  }, [loader, multiple])

  const remove = useCallback((id: string) => {
    setFiles((prev) => {
      prev.filter((f) => f.id === id).forEach((f) => disposeRef.current(f))
      return prev.filter((f) => f.id !== id)
    })
  }, [])

  const reset = useCallback(() => {
    setFiles((prev) => { prev.forEach((f) => disposeRef.current(f)); return [] })
    setErrors([])
  }, [])

  return { files, setFiles, errors, loading, add, remove, reset }
}

export type FileSet<T extends InputFile = InputFile> = ReturnType<typeof useFileSet<T>>
