// HEIC/HEIF decoding with libheif (LGPL-3.0). The library is never bundled: it is a separate
// file under public/vendor/libheif, imported at run time only when a HEIC photo needs it.

interface HeifImage {
  get_width(): number
  get_height(): number
  display(target: { data: Uint8ClampedArray; width: number; height: number }, done: (d: unknown) => void): void
}
interface LibHeif { HeifDecoder: new () => { decode(b: Uint8Array): HeifImage[] } }

let lib: Promise<LibHeif> | undefined

/** Decode the primary image of a HEIC/HEIF file to RGBA. `url` points at libheif-bundle.mjs. */
export async function decodeHeic(bytes: Uint8Array, url: string): Promise<{ rgba: Uint8Array; width: number; height: number }> {
  lib ??= import(/* @vite-ignore */ url).then((m: { default: () => LibHeif }) => m.default())
  const image = new (await lib).HeifDecoder().decode(bytes)[0]
  if (!image) throw new Error('no image in HEIC')
  const width = image.get_width()
  const height = image.get_height()
  const data = new Uint8ClampedArray(width * height * 4)
  const ok = await new Promise<boolean>((res) => image.display({ data, width, height }, (d) => res(!!d)))
  if (!ok) throw new Error('HEIC decode failed')
  return { rgba: new Uint8Array(data.buffer), width, height }
}
