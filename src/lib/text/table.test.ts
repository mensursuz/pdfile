import { describe, expect, it } from 'vitest'
import { itemsToGrid, toNumber } from './table'
import type { TextItem } from './layout'

const it_ = (str: string, x: number, y: number): TextItem => ({ str, x, y, width: str.length * 6, height: 12, hasEOL: false })

describe('toNumber', () => {
  it('parses common number formats and leaves codes as text', () => {
    expect(toNumber('1 234,50')).toBe(1234.5)
    expect(toNumber('1,234.50')).toBe(1234.5)
    expect(toNumber('-12')).toBe(-12)
    expect(toNumber('0501234567')).toBe('0501234567')
    expect(toNumber('12 AZN')).toBe('12 AZN')
    expect(toNumber('1.2.3')).toBe('1.2.3')
  })
})

describe('itemsToGrid', () => {
  it('puts a table into matching columns, numbers as numbers', () => {
    const grid = itemsToGrid([
      it_('Ad', 50, 700), it_('Məbləğ', 200, 700), it_('Tarix', 320, 700),
      it_('Əli Həsənov', 50, 680), it_('1 500,00', 200, 680), it_('01.12.2026', 320, 680),
      it_('Aynur', 50, 660), it_('750', 202, 660),
    ])
    expect(grid).toEqual([
      ['Ad', 'Məbləğ', 'Tarix'],
      ['Əli Həsənov', 1500, '01.12.2026'],
      ['Aynur', 750],
    ])
  })
  it('joins words of one cell', () => {
    expect(itemsToGrid([it_('Bakı', 50, 700), it_('şəhəri', 77, 700)])).toEqual([['Bakı şəhəri']])
  })
})
