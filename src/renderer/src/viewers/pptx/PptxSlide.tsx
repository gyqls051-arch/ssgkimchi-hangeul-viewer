import { useCallback, useEffect, useRef, useState } from 'react'
import type { PptxPresentation } from '@silurus/ooxml/pptx'
import type { SlideSize } from './usePptxDocument'
import { computeRenderTarget } from './workerTracker'
import { useInView } from '../../lib/useInView'
import { createLogger } from '../../lib/logger'

const log = createLogger('pptx')

export const SLIDE_RENDER_TIMEOUT_MS = 20_000
const ZOOM_DEBOUNCE_MS = 80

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
  const [rendered, setRendered] = useState(false)
  const [slideError, setSlideError] = useState<string | null>(null)

  const { inView, setRef } = useInView((ratio) => onVisible?.(slideIndex, ratio))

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
    let timeoutTimer: number | undefined

    const run = (): void => {
      // 실제 비트맵 폭(target.width * target.dpr)이 항상 3840px 이하가 되도록 제한한다.
      const target = computeRenderTarget(width, window.devicePixelRatio || 1)
      const renderPromise = doc.renderSlideToBitmap(slideIndex, target)
      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timeoutTimer = window.setTimeout(() => {
          const timeoutErr = new Error(`${slideIndex + 1}번 슬라이드 렌더링 시간 초과`) as Error & {
            code?: string
          }
          timeoutErr.code = 'pptx-render-timeout'
          reject(timeoutErr)
        }, SLIDE_RENDER_TIMEOUT_MS)
      })

      Promise.race([renderPromise, timeoutPromise])
        .then((bitmap) => {
          if (timeoutTimer !== undefined) window.clearTimeout(timeoutTimer)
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
          if (timeoutTimer !== undefined) window.clearTimeout(timeoutTimer)
          void renderPromise.then(
            (late) => late.close(),
            () => undefined
          )
          if (cancelled) return
          const code = (error as { code?: unknown } | null)?.code
          if (code === 'pptx-render-timeout') {
            // 시간 초과 뒤 멈춘 렌더 작업이 워커에서 계속 돌지 않도록 워커를 즉시 종료한다.
            onRenderTimeout?.(slideIndex)
            return
          }
          log.error(`${slideIndex + 1}번 슬라이드 렌더 실패`, error)
          setSlideError(`${slideIndex + 1}번 슬라이드를 표시하지 못했습니다.`)
        })
    }

    if (hasDrawnRef.current) {
      debounceTimer = window.setTimeout(run, ZOOM_DEBOUNCE_MS)
    } else {
      run()
    }

    return () => {
      cancelled = true
      if (debounceTimer !== undefined) window.clearTimeout(debounceTimer)
      if (timeoutTimer !== undefined) window.clearTimeout(timeoutTimer)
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
