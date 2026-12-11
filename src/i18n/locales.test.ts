import { describe, expect, it } from 'vitest'
import az from './locales/az.json'
import en from './locales/en.json'
import ru from './locales/ru.json'

function keys(obj: unknown, prefix = ''): string[] {
  if (obj === null || typeof obj !== 'object') return [prefix]
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) =>
    keys(v, prefix ? `${prefix}.${k}` : k),
  )
}

describe('locales', () => {
  it('en has exactly the same keys as az', () => {
    expect(keys(en).sort()).toEqual(keys(az).sort())
  })
  it('ru has exactly the same keys as az', () => {
    expect(keys(ru).sort()).toEqual(keys(az).sort())
  })
})
