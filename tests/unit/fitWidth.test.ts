import { describe, expect, it } from 'vitest'
import { fitWidthScale } from '../../src/renderer/src/lib/fitWidth'

describe('너비 맞춤 배율', () => {
  it('좁은 창에서는 양옆 24px 씩만 남기고 채운다', () => {
    expect(fitWidthScale(848, 800, 0.25, 4)).toBe(1)
    expect(fitWidthScale(1048, 800, 0.25, 4)).toBe(1.25)
  })
  it('큰 창에서는 쪽 너비 1200px 에서 멈춘다', () => {
    expect(fitWidthScale(1248, 800, 0.25, 4)).toBe(1.5)
    expect(fitWidthScale(3000, 800, 0.25, 4)).toBe(1.5)
  })
  it('뷰어가 허용하는 배율을 벗어나지 않는다', () => {
    expect(fitWidthScale(100, 800, 0.25, 4)).toBe(0.25)
    expect(fitWidthScale(3000, 100, 0.25, 4)).toBe(4)
  })
})
