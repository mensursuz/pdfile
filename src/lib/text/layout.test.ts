import { describe, expect, it } from 'vitest'
import { hasTextLayer, itemsToLines, pagesToMarkdown, pagesToText, type TextItem } from './layout'

const it_ = (str: string, x: number, y: number, size = 10, width = str.length * size * 0.5): TextItem =>
  ({ str, x, y, width, height: size, hasEOL: false })

describe('itemsToLines', () => {
  it('joins items on one baseline left-to-right, adding spaces at gaps', () => {
    const lines = itemsToLines([it_('dünya', 40, 700), it_('Salam', 10, 700.5)])
    expect(lines.map((l) => l.text)).toEqual(['Salam dünya'])
  })
  it('does not insert a space between touching items', () => {
    const lines = itemsToLines([it_('Müqa', 10, 700, 10, 20), it_('vilə', 30, 700, 10, 20)])
    expect(lines[0].text).toBe('Müqavilə')
  })
  it('orders lines top to bottom', () => {
    const lines = itemsToLines([it_('ikinci', 10, 600), it_('birinci', 10, 700)])
    expect(lines.map((l) => l.text)).toEqual(['birinci', 'ikinci'])
  })
  it('skips empty items', () => {
    expect(itemsToLines([it_('  ', 10, 700)])).toEqual([])
  })
})

describe('pagesToText', () => {
  it('keeps Azerbaijani letters and separates pages', () => {
    const pages = [itemsToLines([it_('Şəki çörəyi', 10, 700)]), itemsToLines([it_('ğıöüçşə', 10, 700)])]
    expect(pagesToText(pages)).toBe('Şəki çörəyi\n\nğıöüçşə\n')
  })
})

describe('pagesToMarkdown', () => {
  it('turns large lines into headings and splits paragraphs on big gaps', () => {
    const page = itemsToLines([
      it_('Başlıq', 10, 760, 24),
      it_('Alt başlıq', 10, 720, 13),
      it_('Birinci sətir', 10, 700),
      it_('davamı', 10, 688),
      it_('İkinci abzas', 10, 640),
      it_('• siyahı', 10, 620),
      it_('adi mətn', 10, 600), it_('adi mətn 2', 10, 588), it_('adi mətn 3', 10, 576),
    ])
    const md = pagesToMarkdown([page])
    expect(md).toContain('# Başlıq\n')
    expect(md).toContain('## Alt başlıq\n')
    expect(md).toContain('Birinci sətir davamı\n\nİkinci abzas')
    expect(md).toContain('- siyahı')
  })
  it('separates pages with a rule', () => {
    const p = itemsToLines([it_('a', 10, 700)])
    expect(pagesToMarkdown([p, p])).toBe('a\n\n---\n\na\n')
  })
})

describe('hasTextLayer', () => {
  it('false for empty pages, true when letters exist', () => {
    expect(hasTextLayer([[], []])).toBe(false)
    expect(hasTextLayer([[], itemsToLines([it_('ə', 1, 1)])])).toBe(true)
  })
})
