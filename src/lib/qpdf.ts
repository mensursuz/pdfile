import createModule, { type QpdfInstance } from '@neslinesli93/qpdf-wasm'
import wasmUrl from '@neslinesli93/qpdf-wasm/dist/qpdf.wasm?url'

type FS = QpdfInstance['FS'] & { writeFile(p: string, d: Uint8Array): void; unlink(p: string): void }

let locate = () => wasmUrl
let instance: Promise<QpdfInstance> | undefined
let stderr: string[] = []

/** Tests (Node) point this at the wasm file on disk. */
export function configureQpdf(locateFile: () => string) {
  locate = locateFile
  instance = undefined
}

function getQpdf(): Promise<QpdfInstance> {
  instance ??= createModule({
    locateFile: locate,
    noInitialRun: true,
    print: () => {},
    printErr: (s: string) => stderr.push(s),
  } as Parameters<typeof createModule>[0])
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
  stderr = []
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
  return { code, output, stderr: stderr.join('\n') }
}
