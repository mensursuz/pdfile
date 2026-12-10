import regularUrl from '@/assets/fonts/NotoSans-Regular.ttf?url'
import boldUrl from '@/assets/fonts/NotoSans-Bold.ttf?url'

const cache = new Map<string, Promise<Uint8Array>>()

/** Noto Sans bytes (served from our own origin; cached by the browser and the PWA). */
export function loadFont(weight: 'regular' | 'bold' = 'regular'): Promise<Uint8Array> {
  let p = cache.get(weight)
  if (!p) {
    p = fetch(weight === 'bold' ? boldUrl : regularUrl)
      .then((r) => { if (!r.ok) throw new Error(`font ${r.status}`); return r.arrayBuffer() })
      .then((b) => new Uint8Array(b))
    cache.set(weight, p)
    p.catch(() => cache.delete(weight))
  }
  return p
}
