import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PptxPresentation } from '@silurus/ooxml/pptx'

// 화면 없이 렌더 요청만 본다. 효과는 바로 실행하고 모든 슬라이드가 보이는 것으로 둔다.
vi.mock('react', () => ({
  useCallback: (callback: unknown) => callback,
  useEffect: (effect: () => void) => void effect(),
  useRef: (current: unknown) => ({ current }),
  useState: (value: unknown) => [value, () => undefined]
}))
vi.mock('../../src/renderer/src/lib/useInView', () => ({
  useInView: () => ({ inView: true, setRef: () => undefined })
}))
vi.mock('../../src/renderer/src/lib/logger', () => ({
  createLogger: () => ({ error: () => undefined })
}))
const { default: PptxSlide, SLIDE_RENDER_TIMEOUT_MS } = await import(
  '../../src/renderer/src/viewers/pptx/PptxSlide'
)

const SLIDES = 30
const MS_PER_SLIDE = 1_500

/** 워커처럼 받은 순서대로 한 장씩 그린다 */
function presentation(drawn: number[], hangAt = -1): PptxPresentation {
  let worker = Promise.resolve()
  const renderSlideToBitmap = (index: number): Promise<{ close: () => void }> => {
    const result = worker.then(
      () =>
        new Promise<void>((resolve) => {
          if (index !== hangAt) setTimeout(resolve, MS_PER_SLIDE)
        })
    )
    worker = result
    return result.then(() => {
      drawn.push(index)
      return { close: () => undefined }
    })
  }
  return { renderSlideToBitmap } as unknown as PptxPresentation
}

const show = (doc: PptxPresentation, onRenderTimeout: (index: number) => void): void => {
  for (let slideIndex = 0; slideIndex < SLIDES; slideIndex += 1) {
    PptxSlide({ doc, slideIndex, scale: 1, size: { w: 960, h: 540 }, onRenderTimeout })
  }
}

describe('PPTX 슬라이드 렌더 시간 제한', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('window', globalThis)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('여러 장을 빠르게 넘겨 차례가 밀려도 문서를 닫지 않는다', async () => {
    const drawn: number[] = []
    const onRenderTimeout = vi.fn()
    show(presentation(drawn), onRenderTimeout)
    await vi.advanceTimersByTimeAsync(SLIDES * MS_PER_SLIDE)
    expect(onRenderTimeout).not.toHaveBeenCalled()
    expect(drawn).toHaveLength(SLIDES)
  })

  it('한 장이 멈추면 그 슬라이드의 시간 초과를 알린다', async () => {
    const onRenderTimeout = vi.fn()
    show(presentation([], 1), onRenderTimeout)
    await vi.advanceTimersByTimeAsync(MS_PER_SLIDE + SLIDE_RENDER_TIMEOUT_MS)
    expect(onRenderTimeout).toHaveBeenCalled()
    expect(onRenderTimeout.mock.calls[0]).toEqual([1])
  })
})
