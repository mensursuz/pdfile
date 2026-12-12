import { describe, expect, it } from 'vitest'
import { tools } from './registry'
import az from '@/i18n/locales/az.json'
import en from '@/i18n/locales/en.json'
import ru from '@/i18n/locales/ru.json'

describe('tool registry', () => {
  it('lists the 23 v1 tools from the spec plus the later ones', () => {
    const later = ['repair', 'pdfa', 'pdfToWord', 'pdfToExcel', 'pdfToPpt', 'wordToPdf', 'excelToPdf', 'pptToPdf', 'htmlToPdf', 'alternate', 'nup', 'metadata', 'privacy', 'sizeAnalyzer', 'flatten', 'redactionCheck']
    expect(tools).toHaveLength(23 + later.length)
    for (const id of later) expect(tools.some((t) => t.id === id)).toBe(true)
  })
  it('has unique ids and paths', () => {
    expect(new Set(tools.map((t) => t.id)).size).toBe(tools.length)
    expect(new Set(tools.map((t) => t.path)).size).toBe(tools.length)
  })
  it('has title and desc for every tool in every language', () => {
    for (const locale of [az, en, ru] as Array<{ tools: Record<string, { title?: string; desc?: string }> }>) {
      for (const t of tools) {
        expect(locale.tools[t.id]?.title, t.id).toBeTruthy()
        expect(locale.tools[t.id]?.desc, t.id).toBeTruthy()
      }
    }
  })
  it('every live tool has a unique lazy component', () => {
    const live = tools.filter((t) => t.component)
    expect(new Set(live.map((t) => t.component)).size).toBe(live.length)
  })
})
