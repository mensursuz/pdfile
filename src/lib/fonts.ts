import regularUrl from '@/assets/fonts/NotoSans-Regular.ttf?url'
import boldUrl from '@/assets/fonts/NotoSans-Bold.ttf?url'
import italicUrl from '@/assets/fonts/NotoSans-Italic.ttf?url'
import boldItalicUrl from '@/assets/fonts/NotoSans-BoldItalic.ttf?url'
import serifUrl from '@/assets/fonts/NotoSerif-Regular.ttf?url'
import serifBoldUrl from '@/assets/fonts/NotoSerif-Bold.ttf?url'
import serifItalicUrl from '@/assets/fonts/NotoSerif-Italic.ttf?url'
import serifBoldItalicUrl from '@/assets/fonts/NotoSerif-BoldItalic.ttf?url'
import monoUrl from '@/assets/fonts/NotoSansMono-Regular.ttf?url'
import monoBoldUrl from '@/assets/fonts/NotoSansMono-Bold.ttf?url'

/** A bundled face: family + "b" (bold) and/or "i" (italic), e.g. "serif-bi". Mono has no italic. */
export type Face = 'sans' | 'sans-b' | 'sans-i' | 'sans-bi' | 'serif' | 'serif-b' | 'serif-i' | 'serif-bi' | 'mono' | 'mono-b'

const URLS: Record<Face, string> = {
  sans: regularUrl, 'sans-b': boldUrl, 'sans-i': italicUrl, 'sans-bi': boldItalicUrl,
  serif: serifUrl, 'serif-b': serifBoldUrl, 'serif-i': serifItalicUrl, 'serif-bi': serifBoldItalicUrl,
  mono: monoUrl, 'mono-b': monoBoldUrl,
}

const cache = new Map<Face, Promise<Uint8Array>>()

/** Font bytes (served from our own origin; cached by the browser and the PWA). */
export function loadFace(face: Face): Promise<Uint8Array> {
  let p = cache.get(face)
  if (!p) {
    p = fetch(URLS[face])
      .then((r) => { if (!r.ok) throw new Error(`font ${r.status}`); return r.arrayBuffer() })
      .then((b) => new Uint8Array(b))
    cache.set(face, p)
    p.catch(() => cache.delete(face))
  }
  return p
}

/** Noto Sans regular or bold. */
export const loadFont = (weight: 'regular' | 'bold' = 'regular') => loadFace(weight === 'bold' ? 'sans-b' : 'sans')

/** Several faces at once, keyed by face. */
export async function loadFaces(faces: Face[]): Promise<Partial<Record<Face, Uint8Array>>> {
  const out: Partial<Record<Face, Uint8Array>> = {}
  await Promise.all(faces.map(async (f) => { out[f] = await loadFace(f) }))
  return out
}
