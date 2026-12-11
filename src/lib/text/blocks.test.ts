import { describe, expect, it } from 'vitest'
import { blockRect, groupTextItems, type RawItem } from './blocks'

const item = (str: string, x: number, y: number, width: number, size = 12): RawItem => ({ str, transform: [size, 0, 0, size, x, y], width, height: size })

describe('groupTextItems', () => {
  it('joins words on one baseline, splits lines and far-apart columns', () => {
    const blocks = groupTextItems([
      item('Bakı', 50, 700, 24), item(' ', 74, 700, 3), item('şəhəri', 77, 700, 36),
      item('Gəncə', 50, 680, 34),
      item('Ad', 50, 650, 14), item('Soyad', 300, 650, 32),
    ])
    expect(blocks.map((b) => b.str)).toEqual(['Bakı şəhəri', 'Gəncə', 'Ad', 'Soyad'])
    expect(blocks[0].width).toBeCloseTo(63)
  })
  it('adds a space for a word gap without a space item', () => {
    expect(groupTextItems([item('a', 10, 10, 6), item('b', 20, 10, 6)])[0].str).toBe('a b')
  })
  it('keeps rotated text direction', () => {
    const [b] = groupTextItems([{ str: 'Up', transform: [0, 12, -12, 0, 100, 100], width: 14, height: 12 }])
    expect(b.dir[0]).toBeCloseTo(0)
    expect(b.dir[1]).toBeCloseTo(1)
  })
})

describe('blockRect', () => {
  it('maps a block to a visual box', () => {
    const [b] = groupTextItems([item('Salam', 50, 700, 30)])
    const r = blockRect(b, (x, y) => [x, 800 - y])
    expect(r.x).toBe(50)
    expect(r.w).toBe(30)
    expect(r.y).toBeCloseTo(100 - 0.95 * 12)
    expect(r.h).toBeCloseTo(1.2 * 12)
  })
})
