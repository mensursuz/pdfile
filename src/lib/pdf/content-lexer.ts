// A small PDF content-stream lexer: operands and operators with their byte ranges,
// so an operation can be cut out or replaced without touching the rest.

export type Operand =
  | { t: 'num'; v: number }
  | { t: 'str'; bytes: Uint8Array }
  | { t: 'name'; v: string }
  | { t: 'arr'; items: Operand[] }
  | { t: 'dict' }
  | { t: 'bool' | 'null' }

export type Op = { op: string; args: Operand[]; start: number; end: number }

const WS = new Set([0, 9, 10, 12, 13, 32])
const DELIM = new Set([40, 41, 60, 62, 91, 93, 123, 125, 47, 37]) // ( ) < > [ ] { } / %
const isRegular = (c: number) => !WS.has(c) && !DELIM.has(c)

/** Split a content stream into operations. Inline images (BI … ID … EI) become one `BI` op. */
export function lexContent(src: Uint8Array): Op[] {
  const ops: Op[] = []
  let i = 0
  const n = src.length
  let args: Operand[] = []
  let argStart = -1
  // Nested arrays/dicts: stack of item lists.
  const stack: { kind: 'arr' | 'dict'; items: Operand[]; at: number }[] = []

  const push = (o: Operand, at: number) => {
    if (stack.length) stack[stack.length - 1].items.push(o)
    else { if (argStart < 0) argStart = at; args.push(o) }
  }

  const skipWs = () => {
    while (i < n) {
      const c = src[i]
      if (WS.has(c)) i++
      else if (c === 37) { while (i < n && src[i] !== 10 && src[i] !== 13) i++ } // % comment
      else break
    }
  }

  while (true) {
    skipWs()
    if (i >= n) break
    const start = i
    const c = src[i]
    if (c === 40) { // literal string
      i++
      let depth = 1
      const out: number[] = []
      while (i < n && depth > 0) {
        const ch = src[i++]
        if (ch === 92) { // backslash
          const e = src[i++]
          if (e === 110) out.push(10)
          else if (e === 114) out.push(13)
          else if (e === 116) out.push(9)
          else if (e === 98) out.push(8)
          else if (e === 102) out.push(12)
          else if (e === 13) { if (src[i] === 10) i++ } // line continuation
          else if (e === 10) { /* line continuation */ }
          else if (e >= 48 && e <= 55) {
            let v = e - 48
            for (let k = 0; k < 2 && src[i] >= 48 && src[i] <= 55; k++) v = v * 8 + (src[i++] - 48)
            out.push(v & 255)
          } else out.push(e)
        } else if (ch === 40) { depth++; out.push(ch) }
        else if (ch === 41) { depth--; if (depth) out.push(ch) }
        else out.push(ch)
      }
      push({ t: 'str', bytes: new Uint8Array(out) }, start)
    } else if (c === 60 && src[i + 1] === 60) { // <<
      i += 2
      stack.push({ kind: 'dict', items: [], at: start })
    } else if (c === 62 && src[i + 1] === 62) { // >>
      i += 2
      const top = stack.pop()
      if (top) push({ t: 'dict' }, top.at)
    } else if (c === 60) { // hex string
      i++
      let hex = ''
      while (i < n && src[i] !== 62) { const ch = src[i++]; if (!WS.has(ch)) hex += String.fromCharCode(ch) }
      i++
      if (hex.length % 2) hex += '0'
      const bytes = new Uint8Array(hex.length / 2)
      for (let k = 0; k < bytes.length; k++) bytes[k] = parseInt(hex.substr(k * 2, 2), 16) || 0
      push({ t: 'str', bytes }, start)
    } else if (c === 91) { i++; stack.push({ kind: 'arr', items: [], at: start }) }
    else if (c === 93) {
      i++
      const top = stack.pop()
      if (top) push(top.kind === 'arr' ? { t: 'arr', items: top.items } : { t: 'dict' }, top.at)
    } else if (c === 123 || c === 125 || c === 41 || c === 62) { i++ } // stray: ignore
    else if (c === 47) { // name
      i++
      let s = ''
      while (i < n && isRegular(src[i])) s += String.fromCharCode(src[i++])
      push({ t: 'name', v: s.replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))) }, start)
    } else {
      let s = ''
      while (i < n && isRegular(src[i])) s += String.fromCharCode(src[i++])
      if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) push({ t: 'num', v: parseFloat(s) }, start)
      else if (s === 'true' || s === 'false') push({ t: 'bool' }, start)
      else if (s === 'null') push({ t: 'null' }, start)
      else if (stack.length) { /* operator-like word inside an array: ignore */ }
      else if (s === 'BI') {
        // Inline image: skip to the EI that follows the binary data.
        const idAt = findWord(src, 'ID', i)
        let end = n
        if (idAt >= 0) {
          let k = idAt + 3
          while (k < n) {
            const e = findWord(src, 'EI', k)
            if (e < 0) { k = n; break }
            k = e + 2
            if (k >= n || WS.has(src[k])) break
          }
          end = Math.min(k, n)
        }
        ops.push({ op: 'BI', args: [], start: argStart >= 0 ? argStart : start, end })
        i = end
        args = []; argStart = -1
      } else {
        ops.push({ op: s, args, start: argStart >= 0 ? argStart : start, end: i })
        args = []; argStart = -1
        if (!s) i++ // safety: never stall
      }
    }
  }
  return ops
}

/** Index of `word` at/after `from`, preceded by whitespace. */
function findWord(src: Uint8Array, word: string, from: number): number {
  const a = word.charCodeAt(0), b = word.charCodeAt(1)
  for (let k = Math.max(from, 1); k < src.length - 1; k++) {
    if (src[k] === a && src[k + 1] === b && WS.has(src[k - 1])) return k
  }
  return -1
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
const num = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(4).replace(/\.?0+$/, '') || '0')

/** Serialize a TJ array: strings as hex, numbers trimmed. */
export function writeTJ(items: (Uint8Array | number)[]): string {
  return `[${items.map((x) => (typeof x === 'number' ? num(x) : `<${hex(x)}>`)).join(' ')}] TJ`
}
export { num as formatNumber }
