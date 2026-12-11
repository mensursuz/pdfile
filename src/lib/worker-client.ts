import * as Comlink from 'comlink'
import type { PdfWorkerApi } from '@/workers/pdf.worker'
import { registerPdfErrorTransfer } from '@/lib/pdf/transfer'

registerPdfErrorTransfer()

/**
 * Run a job in a fresh PDF worker. Aborting terminates the worker, which is the only
 * way to stop pdf-lib mid-operation; a new worker is created for the next job.
 */
export async function runInWorker<T>(
  fn: (api: Comlink.Remote<PdfWorkerApi>) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  const worker = new Worker(new URL('../workers/pdf.worker.ts', import.meta.url), { type: 'module' })
  const api = Comlink.wrap<PdfWorkerApi>(worker)
  try {
    return await new Promise<T>((resolve, reject) => {
      const onAbort = () => reject(new DOMException('Aborted', 'AbortError'))
      signal?.addEventListener('abort', onAbort, { once: true })
      worker.addEventListener('error', (e) => reject(new Error(e.message || 'Worker failed')))
      fn(api).then(resolve, reject).finally(() => signal?.removeEventListener('abort', onAbort))
    })
  } finally {
    api[Comlink.releaseProxy]()
    worker.terminate()
  }
}

export const isAbortError = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'
