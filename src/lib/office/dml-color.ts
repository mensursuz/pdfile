// DrawingML colours (PowerPoint, Excel charts and drawings): theme colours with their modifiers.

const kids = (e: Element | undefined) => (e ? Array.from(e.childNodes).filter((n): n is Element => n.nodeType === 1) : [])
const kid = (e: Element | undefined, name: string) => kids(e).find((k) => k.localName === name)

export const hex2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0')
export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h / 6, s, l]
}
export function hslToHex(h: number, s: number, l: number) {
  const f = (p: number, q: number, t: number) => {
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }
  if (!s) return '#' + hex2(l * 255).repeat(3)
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q
  return '#' + [h + 1 / 3, h, h - 1 / 3].map((t) => hex2(f(p, q, t) * 255)).join('')
}
const PRESET: Record<string, string> = { black: '000000', white: 'ffffff', red: 'ff0000', green: '008000', blue: '0000ff', yellow: 'ffff00', gray: '808080', darkGray: 'a9a9a9', lightGray: 'd3d3d3' }

export type Theme = Record<string, string>
const ALIAS: Record<string, string> = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' }

/** A colour element (srgbClr, schemeClr, …) with its lumMod/lumOff/tint/shade children → #rrggbb. */
export function colorOf(c: Element | undefined, theme: Theme, phClr?: string): string | undefined {
  if (!c) return
  let hex: string | undefined
  switch (c.localName) {
    case 'srgbClr': hex = c.getAttribute('val') ?? undefined; break
    case 'sysClr': hex = c.getAttribute('lastClr') ?? (c.getAttribute('val') === 'window' ? 'ffffff' : '000000'); break
    case 'prstClr': hex = PRESET[c.getAttribute('val') ?? ''] ; break
    case 'scrgbClr': hex = ['r', 'g', 'b'].map((k) => hex2((Number(c.getAttribute(k)) / 100000) * 255)).join(''); break
    case 'schemeClr': {
      const v = c.getAttribute('val') ?? ''
      hex = v === 'phClr' ? phClr?.slice(1) : theme[ALIAS[v] ?? v]
      break
    }
    default: return
  }
  if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return
  let r = parseInt(hex.slice(0, 2), 16), g = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(4, 6), 16)
  for (const m of kids(c)) {
    const v = Number(m.getAttribute('val')) / 100000
    if (m.localName === 'shade') { r *= v; g *= v; b *= v }
    else if (m.localName === 'tint') { r += (255 - r) * (1 - v); g += (255 - g) * (1 - v); b += (255 - b) * (1 - v) }
  }
  const mods = kids(c).filter((m) => m.localName === 'lumMod' || m.localName === 'lumOff')
  if (mods.length) {
    let [h, s, l] = rgbToHsl(r, g, b)
    for (const m of mods) {
      const v = Number(m.getAttribute('val')) / 100000
      l = m.localName === 'lumMod' ? l * v : l + v
    }
    return hslToHex(h, s, Math.max(0, Math.min(1, l)))
  }
  return '#' + [r, g, b].map(hex2).join('')
}

export const COLOR_TAGS = new Set(['srgbClr', 'schemeClr', 'sysClr', 'prstClr', 'scrgbClr'])
export const colorChild = (e: Element | undefined) => kids(e).find((k) => COLOR_TAGS.has(k.localName))
export const solid = (e: Element | undefined, theme: Theme) => colorOf(colorChild(kid(e, 'solidFill')), theme)


/** Theme colours from a theme part's clrScheme (dk1, lt1, accent1… → rrggbb). */
export function themeColors(doc: Document | undefined): Theme {
  const theme: Theme = {}
  const scheme = doc?.getElementsByTagNameNS('*', 'clrScheme')[0]
  for (const c of kids(scheme)) {
    const v = colorOf(colorChild(c), {})
    if (v) theme[c.localName] = v.slice(1)
  }
  return theme
}

/** Excel's tint on a #rrggbb colour (-1 darker … 1 lighter). */
export function applyTint(hex: string, tint: number) {
  const [h, s, l] = rgbToHsl(parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16))
  return hslToHex(h, s, tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint)
}

/** A colour element's alpha (0–1), if it has one. */
export function alphaOf(c: Element | undefined): number | undefined {
  const a = c ? kids(c).find((k) => k.localName === 'alpha') : undefined
  return a ? Number(a.getAttribute('val')) / 100000 : undefined
}

/** The average of #rrggbb colours. */
export function mix(colors: string[]): string | undefined {
  if (!colors.length) return
  return '#' + [1, 3, 5].map((i) => hex2(colors.reduce((s, c) => s + parseInt(c.slice(i, i + 2), 16), 0) / colors.length)).join('')
}
