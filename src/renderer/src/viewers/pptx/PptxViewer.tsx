import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { ViewerProps } from '../types'
import { usePptxDocument } from './usePptxDocument'
import PptxSlide from './PptxSlide'
import { DocError, DocLoading, parseProblem } from '../../shell/DocStatus'
import { fitWidthScale } from '../../lib/fitWidth'
import { useFitWidth } from '../../lib/useFitWidth'
import DocBar from '../../shell/DocBar'
import Icon from '../../shell/Icon'
import { useCtrlWheelZoom } from '../../lib/useCtrlWheelZoom'
import { useDocumentZoomCommands } from '../../lib/documentZoom'
import { usePagePosition } from '../../lib/usePagePosition'
import { useSavedView } from '../../lib/useSavedView'
import './pptx.css'

const MIN_SCALE = 0.25
const MAX_SCALE = 4
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

function preferredScrollBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
}

export default function PptxViewer({ doc: input }: ViewerProps) {
  const { doc, slideCount, slideSize, loading, error, abortOnRenderTimeout } = usePptxDocument(
    input.bytes
  )

  const scrollRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(input.view && !input.view.fitWidth ? input.view.scale : 1)
  const { fitWidth, fitWidthRef, setFitWidth, disableFitWidth } = useFitWidth(
    input.view?.fitWidth ?? true
  )
  const [currentSlide, setCurrentSlide] = useState(0) // 0-based
  const [pageInput, setPageInput] = useState<string | null>(null)
  const skipPageJumpOnBlurRef = useRef(false)

  const slideEls = useRef<Map<number, HTMLDivElement>>(new Map())
  const registerEl = useCallback((i: number, el: HTMLDivElement | null) => {
    if (el) slideEls.current.set(i, el)
    else slideEls.current.delete(i)
  }, [])

  const pageElement = useCallback((page: number) => slideEls.current.get(page - 1), [])
  const position = usePagePosition(scrollRef, pageElement, slideCount)
  const { keepPosition } = position
  const jumpToSlide = (i: number): void => position.jumpToPage(i + 1, preferredScrollBehavior())

  const computeFitScale = useCallback((): number => {
    const el = scrollRef.current
    if (!slideSize || !el) return 1
    return fitWidthScale(el.clientWidth, slideSize.w, MIN_SCALE, MAX_SCALE)
  }, [slideSize])

  useEffect(() => {
    if (!fitWidth) return
    const el = scrollRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      if (!fitWidthRef.current) return
      keepPosition(() => setScale(computeFitScale()))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [fitWidth, fitWidthRef, computeFitScale, keepPosition])

  const ratios = useRef<Map<number, number>>(new Map())
  const rafRef = useRef<number | undefined>(undefined)
  const handleVisible = useCallback((slideIndex: number, ratio: number) => {
    ratios.current.set(slideIndex, ratio)
    if (rafRef.current !== undefined) return
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = undefined
      let best = 0
      let bestRatio = -1
      for (const [s, r] of ratios.current) {
        if (r > bestRatio) {
          bestRatio = r
          best = s
        }
      }
      if (bestRatio > 0) setCurrentSlide((prev) => (prev === best ? prev : best))
    })
  }, [])

  useEffect(
    () => () => {
      if (rafRef.current !== undefined) cancelAnimationFrame(rafRef.current)
    },
    []
  )

  const zoomBy = useCallback(
    (factor: number) =>
      keepPosition(() => {
        disableFitWidth()
        setScale((s) => clamp(s * factor, MIN_SCALE, MAX_SCALE))
      }),
    [disableFitWidth, keepPosition]
  )
  useCtrlWheelZoom(scrollRef, !loading && !error && doc !== null, zoomBy)
  const zoomIn = useCallback(() => zoomBy(1.2), [zoomBy])
  const zoomOut = useCallback(() => zoomBy(1 / 1.2), [zoomBy])
  const resetZoom = useCallback(
    () =>
      keepPosition(() => {
        disableFitWidth()
        setScale(1)
      }),
    [disableFitWidth, keepPosition]
  )
  useDocumentZoomCommands(!loading && !error && doc !== null, { zoomIn, zoomOut, resetZoom })

  useSavedView({
    doc: input,
    scrollRef,
    pageElement,
    pageCount: slideCount,
    ready: slideSize !== null,
    scale,
    fitWidth
  })

  const slides = useMemo(() => Array.from({ length: slideCount }, (_, i) => i), [slideCount])

  const nameBar = <DocBar name={input.name} ext={input.ext} format="PowerPoint" />
  if (loading) {
    return (
      <>
        {nameBar}
        <DocLoading text="PowerPoint 문서를 불러오는 중…" />
      </>
    )
  }
  if (error || !doc || !slideSize) {
    return (
      <>
        {nameBar}
        <DocError className="pptx-status--error" problem={error ?? parseProblem('PowerPoint', null)} />
      </>
    )
  }

  return (
    <div className="pptx">
      <DocBar
        name={input.name}
        ext={input.ext}
        format="PPTX"
        toolsLabel="PowerPoint 문서 보기 도구"
      >
        <div className="docbar__group" role="group" aria-label="슬라이드 이동">
          <button
            type="button"
            className="iconbtn"
            title="이전 슬라이드"
            aria-label="이전 슬라이드"
            disabled={currentSlide <= 0}
            onClick={() => jumpToSlide(Math.max(0, currentSlide - 1))}
          >
            <Icon name="previous" />
          </button>
          <input
            className="pptx-pageinput docbar__page"
            type="number"
            min={1}
            max={slideCount}
            aria-label="이동할 슬라이드 번호"
            value={pageInput ?? String(currentSlide + 1)}
            onFocus={() => setPageInput(String(currentSlide + 1))}
            onChange={(e) => setPageInput(e.target.value)}
            onBlur={() => {
              const skipJump = skipPageJumpOnBlurRef.current
              skipPageJumpOnBlurRef.current = false
              if (!skipJump && pageInput !== null) {
                jumpToSlide(clamp(Number(pageInput) || 1, 1, slideCount) - 1)
              }
              setPageInput(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'F10' && !e.shiftKey && !document.querySelector('dialog[open]')) {
                skipPageJumpOnBlurRef.current = true
                return
              }
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              else if (e.key === 'Escape') {
                flushSync(() => setPageInput(null))
                ;(e.target as HTMLInputElement).blur()
              }
            }}
          />
          <span className="pptx-toolbar__total docbar__total" aria-hidden="true">
            / {slideCount} 쪽
          </span>
          <button
            type="button"
            className="iconbtn"
            title="다음 슬라이드"
            aria-label="다음 슬라이드"
            disabled={currentSlide >= slideCount - 1}
            onClick={() => jumpToSlide(Math.min(slideCount - 1, currentSlide + 1))}
          >
            <Icon name="next" />
          </button>
        </div>

        <div className="docbar__group" role="group" aria-label="확대 및 맞춤">
          <button
            type="button"
            className="iconbtn"
            title="축소"
            aria-label="축소"
            disabled={scale <= MIN_SCALE + 0.001}
            onClick={() => zoomBy(1 / 1.2)}
          >
            <Icon name="minus" />
          </button>
          <span
            className="pptx-zoom docbar__zoom"
            aria-label={`확대 배율 ${Math.round(scale * 100)}%`}
          >
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            className="iconbtn"
            title="확대"
            aria-label="확대"
            disabled={scale >= MAX_SCALE - 0.001}
            onClick={() => zoomBy(1.2)}
          >
            <Icon name="plus" />
          </button>
          <button
            type="button"
            className={`textbtn${fitWidth ? ' textbtn--active' : ''}`}
            title="너비 맞춤"
            aria-pressed={fitWidth}
            onClick={() => setFitWidth(!fitWidth)}
          >
            너비 맞춤
          </button>
        </div>
      </DocBar>

      <div
        className="pptx-scroll"
        ref={scrollRef}
        {...position.scrollerProps}
        role="region"
        aria-label="PowerPoint 슬라이드"
        tabIndex={0}
      >
        <div className="pptx-slides">
          {slides.map((i) => (
            <PptxSlide
              key={i}
              doc={doc}
              slideIndex={i}
              scale={scale}
              size={slideSize}
              onVisible={handleVisible}
              registerEl={registerEl}
              onRenderTimeout={abortOnRenderTimeout}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
