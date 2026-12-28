import { useCallback, useEffect, useRef, useState } from 'react'
import type { PptxPresentation } from '@silurus/ooxml/pptx'
import type { SlideSize } from './usePptxDocument'
import { computeRenderTarget } from './workerTracker'
import { useInView } from '../../lib/useInView'
import { createLogger } from '../../lib/logger'

const log = createLogger('pptx')

export const SLIDE_RENDER_TIMEOUT_MS = 20_000
const ZOOM_DEBOUNCE_MS = 80

/**
 * 문서마다 한 장씩 차례로 그린다. 워커는 어차피 한 장씩 그리므로, 한꺼번에 보내면 기다린 시간까지
 * 시간 제한에 들어가 빠르게 넘긴 멀쩡한 문서가 멈춘 것으로 처리된다.
 */
const renderTails = new WeakMap<PptxPresentation, Promise<void>>()
function enqueueRender(doc: PptxPresentation, render: () => Promise<void>): void {
  const previous = renderTails.get(doc) ?? Promise.resolve()
  const next = previous.then(render).catch((error: unknown) => log.error('슬라이드 렌더 요청 실패', error))
  renderTails.set(doc, next)
}

interface Props {
  doc: PptxPresentation
  /** 0-based 슬라이드 인덱스 */
  slideIndex: number
  scale: number
  size: SlideSize
  onVisible?: (slideIndex: number, ratio: number) => void
  registerEl?: (slideIndex: number, el: HTMLDivElement | null) => void
  onRenderTimeout?: (slideIndex: number) => void
}

/** PowerPoint 한 슬라이드 — 가시 영역에서만 워커가 ImageBitmap으로 그려 메인 스레드 멈춤을 방지 */
export default function PptxSlide({
  doc,
  slideIndex,
  scale,
  size,
  onVisible,
  registerEl,
  onRenderTimeout
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const hasDrawnRef = useRef(false)
  const docActiveRef = useRef(true)
  const pendingTimersRef = useRef<Set<number>>(new Set())
  const [rendered, setRendered] = useState(false)
  const [slideError, setSlideError] = useState<string | null>(null)

  const { inView, setRef } = useInView((ratio) => onVisible?.(slideIndex, ratio))

  // 문서가 바뀌거나 언마운트될 때만(이미 워커가 정리되는 시점) 진행 중인 렌더 감시 타이머를 해제한다.
  useEffect(() => {
    docActiveRef.current = true
    const timers = pendingTimersRef.current
    return () => {
      docActiveRef.current = false
      for (const id of timers) window.clearTimeout(id)
      timers.clear()
    }
  }, [doc])

  const wrapRef = useCallback(
    (el: HTMLDivElement | null) => {
      setRef(el)
      registerEl?.(slideIndex, el)
    },
    [setRef, registerEl, slideIndex]
  )

  const width = Math.max(1, Math.round(size.w * scale))
  const height = Math.max(1, Math.round(size.h * scale))

  // 화면에서 멀어진 슬라이드는 캔버스 메모리를 비운다.
  useEffect(() => {
    if (inView) return
    const canvas = canvasRef.current
    if (canvas) {
      canvas.width = 0
      canvas.height = 0
    }
    hasDrawnRef.current = false
    setRendered(false)
    setSlideError(null)
  }, [inView])

  useEffect(() => {
    if (!inView) return
    let cancelled = false
    let debounceTimer: number | undefined
    const timers = pendingTimersRef.current

    const run = async (): Promise<void> => {
      // 차례를 기다리는 사이 화면에서 벗어났거나 배율이 바뀌었으면 그리지 않는다.
      if (cancelled) return
      // 실제 비트맵 폭(target.width * target.dpr)이 항상 3840px 이하가 되도록 제한한다.
      const target = computeRenderTarget(width, window.devicePixelRatio || 1)
      const renderPromise = doc.renderSlideToBitmap(slideIndex, target)
      let timeoutTimer: number | undefined
      const clearWatchdog = (): void => {
        if (timeoutTimer !== undefined) {
          window.clearTimeout(timeoutTimer)
          timers.delete(timeoutTimer)
          timeoutTimer = undefined
        }
      }
      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timeoutTimer = window.setTimeout(() => {
          if (timeoutTimer !== undefined) {
            timers.delete(timeoutTimer)
            timeoutTimer = undefined
          }
          const timeoutErr = new Error(`${slideIndex + 1}번 슬라이드 렌더링 시간 초과`) as Error & {
            code?: string
          }
          timeoutErr.code = 'pptx-render-timeout'
          reject(timeoutErr)
        }, SLIDE_RENDER_TIMEOUT_MS)
        timers.add(timeoutTimer)
      })

      await Promise.race([renderPromise, timeoutPromise])
        .then((bitmap) => {
          clearWatchdog()
          try {
            if (cancelled) return
            const canvas = canvasRef.current
            if (!canvas) return
            const ctx = canvas.getContext('2d')
            if (!ctx) return
            canvas.width = bitmap.width
            canvas.height = bitmap.height
            ctx.drawImage(bitmap, 0, 0)
            hasDrawnRef.current = true
            setSlideError(null)
            setRendered(true)
          } finally {
            bitmap.close()
          }
        })
        .catch((error: unknown) => {
          clearWatchdog()
          void renderPromise.then(
            (late) => late.close(),
            () => undefined
          )
          const code = (error as { code?: unknown } | null)?.code
          if (code === 'pptx-render-timeout') {
            // 화면에서 벗어난 뒤(cancelled)라도 문서가 열려 있으면 멈춘 워커를 반드시 종료한다.
            if (docActiveRef.current) onRenderTimeout?.(slideIndex)
            return
          }
          if (cancelled) return
          log.error(`${slideIndex + 1}번 슬라이드 렌더 실패`, error)
          setSlideError(`${slideIndex + 1}번 슬라이드를 표시하지 못했습니다.`)
        })
    }

    if (hasDrawnRef.current) {
      debounceTimer = window.setTimeout(() => enqueueRender(doc, run), ZOOM_DEBOUNCE_MS)
    } else {
      enqueueRender(doc, run)
    }

    return () => {
      cancelled = true
      if (debounceTimer !== undefined) window.clearTimeout(debounceTimer)
      // 이미 워커에 보낸 렌더 작업의 시간 제한(timeoutTimer)은 화면에서 벗어나도 취소하지 않는다.
    }
  }, [inView, doc, slideIndex, width, onRenderTimeout])

  return (
    <div
      className="pptx-slide"
      ref={wrapRef}
      style={{ width, height }}
      data-page={slideIndex + 1}
      data-slide={slideIndex + 1}
    >
      <canvas
        ref={canvasRef}
        className="pptx-slide__canvas"
        style={{ width, height }}
        aria-label={`${slideIndex + 1}번 슬라이드`}
      />
      {slideError ? (
        <div className="pptx-slide__error" role="alert">
          {slideError}
        </div>
      ) : (
        !rendered && <div className="pptx-slide__placeholder">{slideIndex + 1}</div>
      )}
    </div>
  )
}
