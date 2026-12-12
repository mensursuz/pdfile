import { describe, expect, it } from 'vitest'
import { findPatterns, type PatternKind } from './patterns'

const find = (text: string, kinds: PatternKind[] = ['email', 'phone', 'card', 'fin', 'iban']) =>
  findPatterns(text, kinds).map((h) => [h.kind, text.slice(...h.span)])

describe('findPatterns', () => {
  it('finds e-mails', () => expect(find('Yazın: elvin.məmmədov@mail.az və ya info@pdfile.dev.')).toEqual([['email', 'elvin.məmmədov@mail.az'], ['email', 'info@pdfile.dev']]))
  it('finds phone numbers in common forms', () => {
    expect(find('Tel: +994 50 123 45 67, (012) 555-12-34, 055-123-45-67')).toEqual([
      ['phone', '+994 50 123 45 67'], ['phone', '(012) 555-12-34'], ['phone', '055-123-45-67']])
  })
  it('skips dates and short numbers', () => expect(find('Tarix 12.05.2024, 2024-05-12, otaq 305, il 2024', ['phone'])).toEqual([]))
  it('finds card numbers only when the checksum is right', () => {
    expect(find('Kart 4111 1111 1111 1111 və 4111 1111 1111 1112')).toEqual([['card', '4111 1111 1111 1111']])
  })
  it('finds FİN codes, not plain words or numbers', () => expect(find('FİN: 5ABC7DE, söz QWERTYU, rəqəm 1234567', ['fin'])).toEqual([['fin', '5ABC7DE']]))
  it('finds IBANs with a valid checksum', () => {
    expect(find('IBAN: AZ21 NABZ 0000 0000 1370 1000 1944; səhv: AZ22NABZ00000000137010001944')).toEqual([['iban', 'AZ21 NABZ 0000 0000 1370 1000 1944']])
  })
  it('only looks for the chosen kinds', () => expect(find('a@b.az +994501234567', ['email'])).toEqual([['email', 'a@b.az']]))
})
