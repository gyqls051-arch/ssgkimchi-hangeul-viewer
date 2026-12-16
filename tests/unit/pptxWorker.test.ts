import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_RENDER_PIXEL_WIDTH,
  computeRenderTarget,
  createPptxWorkerSession
} from '../../src/renderer/src/viewers/pptx/workerTracker'
import { describePptxError } from '../../src/renderer/src/viewers/pptx/usePptxDocument'

class FakeWorker {
  readonly url: string
  readonly options?: WorkerOptions
  terminated = false

  constructor(url: string | URL, options?: WorkerOptions) {
    this.url = typeof url === 'string' ? url : url.href
    this.options = options
  }

  terminate(): void {
    this.terminated = true
  }
}

describe('computeRenderTarget (비트맵 폭 3840px 상한)', () => {
  it('일반 폭에서는 DPR 을 유지한다', () => {
    const t = computeRenderTarget(960, 2)
    expect(t).toEqual({ width: 960, dpr: 2 })
    expect(Math.round(t.width * t.dpr)).toBeLessThanOrEqual(MAX_RENDER_PIXEL_WIDTH)
  })

  it('중간 고배율에서는 DPR 을 낮춰 3840px 이하를 지킨다', () => {
    const t = computeRenderTarget(2400, 2)
    expect(t.width).toBe(2400)
    expect(t.dpr).toBeCloseTo(1.6, 5)
    expect(Math.round(t.width * t.dpr)).toBe(MAX_RENDER_PIXEL_WIDTH)
  })

  it('CSS 폭 자체가 3840px 을 넘어도 width 와 dpr 모두 제한해 3840px 을 넘지 않는다', () => {
    for (const [cssWidth, dpr] of [
      [5120, 1],
      [5120, 2],
      [8000, 3]
    ]) {
      const t = computeRenderTarget(cssWidth, dpr)
      expect(t.width).toBe(MAX_RENDER_PIXEL_WIDTH)
      expect(t.dpr).toBe(1)
      expect(Math.round(t.width * t.dpr)).toBeLessThanOrEqual(MAX_RENDER_PIXEL_WIDTH)
    }
  })
})

describe('createPptxWorkerSession (멈춘 워커 강제 종료 추적)', () => {
  const savedWorker = globalThis.Worker

  afterEach(() => {
    globalThis.Worker = savedWorker
  })

  it('세션 중 생성된 PPTX 모듈 워커를 추적해 terminateAll() 시 즉시 강제 종료한다', () => {
    globalThis.Worker = FakeWorker as unknown as typeof Worker

    const session = createPptxWorkerSession()
    const pptxWorker = new globalThis.Worker('blob:app://pptx-worker', {
      type: 'module'
    }) as unknown as FakeWorker
    const pdfWorker = new globalThis.Worker('app://assets/pdf.worker.min.mjs', {
      type: 'module'
    }) as unknown as FakeWorker
    const xlsxWorker = new globalThis.Worker('app://assets/xlsx.worker.js', {
      type: 'module'
    }) as unknown as FakeWorker
    const classicWorker = new globalThis.Worker('blob:classic') as unknown as FakeWorker

    expect(session.activeCount).toBe(1)
    expect(pptxWorker.terminated).toBe(false)

    // load() 완료 전(멈춘 상태)에도 terminateAll() 로 즉시 종료된다.
    session.terminateAll()
    expect(pptxWorker.terminated).toBe(true)
    expect(pdfWorker.terminated).toBe(false)
    expect(xlsxWorker.terminated).toBe(false)
    expect(classicWorker.terminated).toBe(false)
    expect(session.activeCount).toBe(0)

    session.release()
    expect(globalThis.Worker).toBe(FakeWorker)
  })

  it('이미 종료된 세션에 뒤늦게 생성된 워커도 즉시 종료한다', () => {
    globalThis.Worker = FakeWorker as unknown as typeof Worker
    const session = createPptxWorkerSession()
    const first = new globalThis.Worker('blob:app://pptx-1', { type: 'module' }) as unknown as FakeWorker
    session.terminateAll()
    expect(first.terminated).toBe(true)
    session.release()
  })
})

describe('describePptxError (시간 초과·렌더 중단 오류 안내)', () => {
  it('파싱 시간 초과와 라이브러리 workerTimeoutMs 오류를 쉬운 한국어로 분류한다', () => {
    const loadTimeout = Object.assign(new Error('timeout'), { code: 'pptx-load-timeout' })
    expect(describePptxError(loadTimeout).title).toContain('여는 시간이 너무 오래')

    const bridgeTimeout = new Error('Worker request timed out after 30000ms')
    expect(describePptxError(bridgeTimeout).title).toContain('여는 시간이 너무 오래')
  })

  it('슬라이드 렌더 시간 초과 오류를 워커 중단 안내로 분류한다', () => {
    const renderTimeout = Object.assign(new Error('render timeout'), { code: 'pptx-render-timeout' })
    const problem = describePptxError(renderTimeout)
    expect(problem.title).toContain('그리는 시간이 너무 오래')
    expect(problem.cause).toContain('중단')
    expect(vi.isFakeTimers()).toBe(false)
  })
})
