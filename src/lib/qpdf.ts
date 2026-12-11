import createModule, { type QpdfInstance } from '@neslinesli93/qpdf-wasm'
import wasmUrl from '@neslinesli93/qpdf-wasm/dist/qpdf.wasm?url'

type FS = QpdfInstance['FS'] & {
  writeFile(p: string, d: Uint8Array): void
  unlink(p: string): void
  readFile(p: string, o: { encoding: 'utf8' }): string
  open(p: string, flags: string): { fd: number }
  close(s: unknown): void
  streams: unknown[]
}
const ERR_FILE = '/qpdf-stderr.txt'

let locate = () => wasmUrl
let instance: Promise<QpdfInstance> | undefined

/** Tests (Node) point this at the wasm file on disk. */
export function configureQpdf(locateFile: () => string) {
  locate = locateFile
  instance = undefined
}

function getQpdf(): Promise<QpdfInstance> {
  instance ??= createModule({ locateFile: locate, noInitialRun: true } as Parameters<typeof createModule>[0]).then((q) => {
    // The build writes stderr straight to console.error; point fd 2 at a file instead
    // so messages (e.g. "invalid password") are captured, not logged.
    const fs = q.FS as FS
    try {
      fs.close(fs.streams[2])
      fs.open(ERR_FILE, 'w+')
    } catch { /* keep default stderr */ }
    return q
  })
  return instance
}

let seq = 0

/**
 * Run qpdf on `input`. `args(inPath, outPath)` builds the argument list.
 * Exit code 0 = ok, 3 = ok with warnings, 2 = error (e.g. wrong password).
 */
export async function runQpdf(input: Uint8Array, args: (inPath: string, outPath: string) => string[]) {
  const q = await getQpdf()
  const fs = q.FS as FS
  const n = seq++
  const inPath = `/in-${n}.pdf`
  const outPath = `/out-${n}.pdf`
  fs.writeFile(inPath, input)
  const errLog = () => { try { return fs.readFile(ERR_FILE, { encoding: 'utf8' }) } catch { return '' } }
  const errStart = errLog().length
  let code: number
  try {
    code = q.callMain(args(inPath, outPath))
  } catch (e) {
    // Emscripten throws ExitStatus on exit()
    code = typeof (e as { status?: number }).status === 'number' ? (e as { status: number }).status : 2
  }
  let output: Uint8Array | undefined
  try { output = code === 0 || code === 3 ? fs.readFile(outPath).slice() : undefined } catch { output = undefined }
  for (const p of [inPath, outPath]) try { fs.unlink(p) } catch { /* not created */ }
  return { code, output, stderr: errLog().slice(errStart) }
}
