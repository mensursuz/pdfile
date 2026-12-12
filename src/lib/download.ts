
export type OutputFile = { name: string; data: Uint8Array }

/** "Müqavilə.pdf" + "merged" → "Müqavilə-merged.pdf" */
export function outputName(original: string, suffix: string, ext = 'pdf'): string {
  const base = original.replace(/\.[^./\\]+$/, '') || 'document'
  return `${base}-${suffix}.${ext}`
}

function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>()
  return names.map((n) => {
    const count = (seen.get(n) ?? 0) + 1
    seen.set(n, count)
    if (count === 1) return n
    const dot = n.lastIndexOf('.')
    return dot > 0 ? `${n.slice(0, dot)} (${count})${n.slice(dot)}` : `${n} (${count})`
  })
}

export async function zipFiles(files: OutputFile[]): Promise<Blob> {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  const names = uniqueNames(files.map((f) => f.name))
  files.forEach((f, i) => zip.file(names[i], f.data))
  return zip.generateAsync({ type: 'blob', compression: 'STORE' })
}

const MIME: Record<string, string> = {
  pdf: 'application/pdf', tif: 'image/tiff', tiff: 'image/tiff', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', jp2: 'image/jp2',
  txt: 'text/plain;charset=utf-8', md: 'text/markdown;charset=utf-8', zip: 'application/zip',
}

export const mimeFor = (filename: string) =>
  MIME[filename.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream'

export function toBlob(data: Uint8Array | Blob, type = 'application/pdf'): Blob {
  return data instanceof Blob ? data : new Blob([data as Uint8Array<ArrayBuffer>], { type })
}

export function downloadBlob(data: Uint8Array | Blob, filename: string): void {
  const url = URL.createObjectURL(toBlob(data, mimeFor(filename)))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
