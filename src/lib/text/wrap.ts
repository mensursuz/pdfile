/**
 * Break text into lines no wider than `maxWidth`, using `measure` for widths.
 * Explicit newlines are kept; words longer than a line are split by character.
 * Spaces at a break are dropped, as in a word processor.
 */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    const words = para.split(/(\s+)/).filter((w) => w !== '')
    let line = ''
    const push = () => { out.push(line.trimEnd()); line = '' }
    for (const w of words) {
      const cand = line + w
      if (measure(cand.trimEnd()) <= maxWidth || line.trim() === '' && /^\s+$/.test(w)) { line = cand; continue }
      if (/^\s+$/.test(w)) { push(); continue }
      if (line.trim() !== '') push()
      // The word alone: fits, or must be split by characters.
      if (measure(w) <= maxWidth) { line = w; continue }
      let part = ''
      for (const ch of w) {
        if (part && measure(part + ch) > maxWidth) { out.push(part); part = '' }
        part += ch
      }
      line = part
    }
    push()
  }
  return out
}
