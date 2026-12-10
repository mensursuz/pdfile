import { useCallback, useRef, useState } from 'react'
import type { OutputFile } from '@/lib/download'
import { isAbortError } from '@/lib/worker-client'

export type JobState =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'done'; results: OutputFile[]; zipName: string }
  | { status: 'error'; error: unknown }

/** One processing run at a time, cancellable. */
export function useJob() {
  const [state, setState] = useState<JobState>({ status: 'idle' })
  const ctrl = useRef<AbortController | null>(null)

  const run = useCallback(async (zipName: string, fn: (signal: AbortSignal) => Promise<OutputFile[]>) => {
    ctrl.current?.abort()
    const c = new AbortController()
    ctrl.current = c
    setState({ status: 'running' })
    try {
      const results = await fn(c.signal)
      if (!c.signal.aborted) setState({ status: 'done', results, zipName })
    } catch (error) {
      if (c.signal.aborted || isAbortError(error)) setState({ status: 'idle' })
      else setState({ status: 'error', error })
    }
  }, [])

  const cancel = useCallback(() => { ctrl.current?.abort(); setState({ status: 'idle' }) }, [])
  const reset = useCallback(() => setState({ status: 'idle' }), [])

  return { state, run, cancel, reset }
}

export type Job = ReturnType<typeof useJob>
