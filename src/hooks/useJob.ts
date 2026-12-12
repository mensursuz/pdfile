import { useCallback, useRef, useState } from 'react'
import type { OutputFile } from '@/lib/download'
import { isAbortError } from '@/lib/worker-client'

export type JobState =
  | { status: 'idle' }
  | { status: 'running'; progress?: number }
  | { status: 'done'; results: OutputFile[]; zipName: string; note?: string }
  | { status: 'error'; error: unknown }

export type Progress = (fraction: number) => void
export type JobResult = OutputFile[] | { results: OutputFile[]; note?: string }

/** One processing run at a time, cancellable, with optional 0–1 progress. */
export function useJob() {
  const [state, setState] = useState<JobState>({ status: 'idle' })
  const ctrl = useRef<AbortController | null>(null)

  const run = useCallback(async (zipName: string, fn: (signal: AbortSignal, progress: Progress) => Promise<JobResult>) => {
    ctrl.current?.abort()
    const c = new AbortController()
    ctrl.current = c
    setState({ status: 'running' })
    let last = 0
    let settled = false
    const progress: Progress = (f) => {
      const now = performance.now()
      // A worker's progress message can arrive after its result: never undo "done".
      if (settled || c.signal.aborted || (now - last < 100 && f < 1)) return
      last = now
      setState({ status: 'running', progress: Math.max(0, Math.min(1, f)) })
    }
    try {
      const r = await fn(c.signal, progress)
      settled = true
      const { results, note } = Array.isArray(r) ? { results: r, note: undefined } : r
      if (!c.signal.aborted) setState({ status: 'done', results, zipName, note })
    } catch (error) {
      settled = true
      if (c.signal.aborted || isAbortError(error)) setState({ status: 'idle' })
      else setState({ status: 'error', error })
    }
  }, [])

  const cancel = useCallback(() => { ctrl.current?.abort(); setState({ status: 'idle' }) }, [])
  const reset = useCallback(() => setState({ status: 'idle' }), [])

  return { state, run, cancel, reset }
}

export type Job = ReturnType<typeof useJob>

/** Throw AbortError if cancelled — call between pages of long main-thread loops. */
export function throwIfAborted(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
}

/** Let the browser paint between heavy main-thread steps. */
export const yieldToUI = () => new Promise<void>((r) => setTimeout(r, 0))
