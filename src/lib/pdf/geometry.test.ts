import { describe, expect, it } from 'vitest'
import { marginsToUser, toUser, visualSize, type Box } from './geometry'

const box: Box = { x: 10, y: 20, width: 100, height: 200 }

describe('visualSize', () => {
  it('swaps for 90/270', () => {
    expect(visualSize(box, 0)).toEqual({ width: 100, height: 200 })
    expect(visualSize(box, 90)).toEqual({ width: 200, height: 100 })
    expect(visualSize(box, 270)).toEqual({ width: 200, height: 100 })
  })
})

describe('toUser', () => {
  it('rotation 0 is a translation', () => expect(toUser(box, 0, 5, 7)).toEqual({ x: 15, y: 27, angle: 0 }))
  it('rotation 90: visual bottom-left is user bottom-right', () => expect(toUser(box, 90, 0, 0)).toEqual({ x: 110, y: 20, angle: 90 }))
  it('rotation 90: visual top-right is user top-left', () => expect(toUser(box, 90, 200, 100)).toEqual({ x: 10, y: 220, angle: 90 }))
  it('rotation 180: visual origin is user top-right', () => expect(toUser(box, 180, 0, 0)).toEqual({ x: 110, y: 220, angle: 180 }))
  it('rotation 270: visual origin is user top-left', () => expect(toUser(box, 270, 0, 0)).toEqual({ x: 10, y: 220, angle: 270 }))
  it('normalises negative / >360 rotation', () => expect(toUser(box, -90, 0, 0)).toEqual(toUser(box, 270, 0, 0)))
})

describe('marginsToUser', () => {
  const m = { top: 1, right: 2, bottom: 3, left: 4 }
  it('0', () => expect(marginsToUser(m, 0)).toEqual(m))
  it('90', () => expect(marginsToUser(m, 90)).toEqual({ left: 1, right: 3, bottom: 4, top: 2 }))
  it('180', () => expect(marginsToUser(m, 180)).toEqual({ left: 2, right: 4, top: 3, bottom: 1 }))
  it('270', () => expect(marginsToUser(m, 270)).toEqual({ left: 3, right: 1, top: 4, bottom: 2 }))
})
