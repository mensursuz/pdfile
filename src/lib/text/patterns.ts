// Sensitive-data patterns for automatic redaction. Each finder returns [start, end) spans.

export type PatternKind = 'email' | 'phone' | 'card' | 'fin' | 'iban'
export const PATTERN_KINDS: PatternKind[] = ['email', 'phone', 'card', 'fin', 'iban']
export type Span = [number, number]

const digits = (s: string) => s.replace(/\D/g, '')

function luhn(num: string): boolean {
  let sum = 0
  for (let i = 0; i < num.length; i++) {
    let d = +num[num.length - 1 - i]
    if (i % 2) { d *= 2; if (d > 9) d -= 9 }
    sum += d
  }
  return sum % 10 === 0
}

function ibanValid(raw: string): boolean {
  const s = raw.replace(/\s/g, '').toUpperCase()
  const moved = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55))
  let rem = 0
  for (const ch of moved) rem = (rem * 10 + +ch) % 97
  return rem === 1
}

const RULES: Record<PatternKind, { re: RegExp; ok?: (m: string) => boolean }> = {
  email: { re: /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu },
  // Card before phone in PATTERN_KINDS order doesn't matter: overlaps are merged by the caller.
  card: { re: /(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g, ok: (m) => luhn(digits(m)) },
  // International (+994 …), 00-prefixed or local (0xx …) numbers with 9–15 digits.
  phone: { re: /(?<![\w+(])(?:\+|\()?\d[\d ()./-]{6,18}\d(?!\d)/g, ok: (m) => { const n = digits(m).length; return n >= 9 && n <= 15 && !/^\d{4}[./-]\d{2}[./-]\d{2}$|^\d{2}[./-]\d{2}[./-]\d{4}$/.test(m) } },
  // Azerbaijani FİN: 7 letters/digits, at least one of each (plain words and numbers are skipped).
  fin: { re: /(?<![\p{L}\p{N}])(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{7}(?![\p{L}\p{N}])/gu },
  iban: { re: /(?<![A-Z0-9])[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30}(?![A-Z0-9])/g, ok: ibanValid },
}

/** Spans of `text` that match any of `kinds`, longest first where they overlap. */
export function findPatterns(text: string, kinds: PatternKind[]): { span: Span; kind: PatternKind }[] {
  const all: { span: Span; kind: PatternKind }[] = []
  for (const kind of kinds) {
    const { re, ok } = RULES[kind]
    for (const m of text.matchAll(re)) {
      const s = m[0].replace(/[\s.,;:)(/-]+$/, '')
      if (!ok || ok(s)) all.push({ span: [m.index!, m.index! + s.length], kind })
    }
  }
  // Drop matches inside a longer one (e.g. a phone-like run inside an IBAN or card number).
  all.sort((a, b) => a.span[0] - b.span[0] || b.span[1] - a.span[1])
  const out: typeof all = []
  for (const h of all) if (!out.length || h.span[0] >= out[out.length - 1].span[1]) out.push(h)
  return out
}
