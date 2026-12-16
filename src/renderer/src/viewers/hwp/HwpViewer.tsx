import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { ViewerProps } from '../types'
import { useHwpDocument } from './useHwpDocument'
import HwpPage from './HwpPage'
import { DocError, DocLoading, parseProblem } from '../../shell/DocStatus'
import { fitWidthScale } from '../../lib/fitWidth'
import { useFitWidth } from '../../lib/useFitWidth'
import DocBar from '../../shell/DocBar'
import Icon from '../../shell/Icon'
import { useCtrlWheelZoom } from '../../lib/useCtrlWheelZoom'
import { useDocumentZoomCommands } from '../../lib/documentZoom'
import { usePagePosition } from '../../lib/usePagePosition'
import { useSavedView } from '../../lib/useSavedView'
import './hwp.css'

const MIN_SCALE = 0.25
const MAX_SCALE = 5
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

function preferredScrollBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
}

export default function HwpViewer({ doc: input }: ViewerProps) {
  const { doc, pageCount, pageSizes, sourceFormat, loading, error } = useHwpDocument(input.bytes)
  const base = pageSizes[0] ?? null // 너비맞춤의 기준은 첫 쪽

  const scrollRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(input.view && !input.view.fitWidth ? input.view.scale : 1)
  const { fitWidth, fitWidthRef, setFitWidth, disableFitWidth } = useFitWidth(input.view?.fitWidth ?? true)
  const [currentPage, setCurrentPage] = useState(0) // 0-based
  const [pageInput, setPageInput] = useState<string | null>(null)
  const skipPageJumpOnBlurRef = useRef(false)

  // 페이지 엘리먼트 등록 (이동 스크롤용)
  const pageEls = useRef<Map<number, HTMLDivElement>>(new Map())
  const registerEl = useCallback((i: number, el: HTMLDivElement | null) => {
    if (el) pageEls.current.set(i, el)
    else pageEls.current.delete(i)
  }, [])

  const pageElement = useCallback((page: number) => pageEls.current.get(page - 1), [])
  const position = usePagePosition(scrollRef, pageElement, pageCount)
  const { keepPosition } = position
  const jumpToPage = (i: number): void => position.jumpToPage(i + 1, preferredScrollBehavior())

  // fit-width: 컨테이너 너비에 맞춰 scale 자동 조정
  const computeFitScale = useCallback((): number => {
    const el = scrollRef.current
    if (!base || !el) return 1
    return fitWidthScale(el.clientWidth, base.w, MIN_SCALE, MAX_SCALE)
  }, [base])

  useEffect(() => {
    if (!fitWidth) return
    const el = scrollRef.current
    if (!el) return
    // observe 하면 곧바로 한 번 불린다. 배율이 바뀌어도 보던 쪽은 지킨다.
    const ro = new ResizeObserver(() => {
      if (!fitWidthRef.current) return
      keepPosition(() => setScale(computeFitScale()))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [fitWidth, fitWidthRef, computeFitScale, keepPosition])

  // 현재 페이지 추적 (가장 많이 보이는 페이지)
  const ratios = useRef<Map<number, number>>(new Map())
  const rafRef = useRef<number | undefined>(undefined)
  const handleVisible = useCallback((pageIndex: number, ratio: number) => {
    ratios.current.set(pageIndex, ratio)
    if (rafRef.current !== undefined) return
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = undefined
      let best = 0
      let bestRatio = -1
      for (const [p, r] of ratios.current) {
        if (r > bestRatio) {
          bestRatio = r
          best = p
        }
      }
      if (bestRatio > 0) setCurrentPage((prev) => (prev === best ? prev : best))
    })
  }, [])

  useEffect(
    () => () => {
      if (rafRef.current !== undefined) cancelAnimationFrame(rafRef.current)
    },
    []
  )

  // 쪽 높이가 한꺼번에 바뀌면 브라우저가 보던 자리를 지켜 주지 못하므로, 바꾸기 전 자리로 직접 맞춘다.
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

  useSavedView({ doc: input, scrollRef, pageElement, pageCount, ready: base !== null, scale, fitWidth })

  const pages = useMemo(() => Array.from({ length: pageCount }, (_, i) => i), [pageCount])

  const nameBar = <DocBar name={input.name} ext={input.ext} format="한글" />
  if (loading) {
    return (
      <>
        {nameBar}
        <DocLoading text="한글 문서를 불러오는 중…" />
      </>
    )
  }
  if (error || !doc) {
    return (
      <>
        {nameBar}
        <DocError className="hwp-status--error" problem={error ?? parseProblem('한글', null)} />
      </>
    )
  }

  return (
    <div className="hwp">
      <DocBar
        name={input.name}
        ext={input.ext}
        format={(sourceFormat || 'hwp').toUpperCase()}
        toolsLabel="한글 문서 보기 도구"
      >
        <div className="docbar__group" role="group" aria-label="페이지 이동">
          <button
            type="button"
            className="iconbtn"
            title="이전 페이지"
            aria-label="이전 페이지"
            disabled={currentPage <= 0}
            onClick={() => jumpToPage(Math.max(0, currentPage - 1))}
          >
            <Icon name="previous" />
          </button>
          <input
            className="hwp-pageinput docbar__page"
            type="number"
            min={1}
            max={pageCount}
            aria-label="이동할 페이지 번호"
            value={pageInput ?? String(currentPage + 1)}
            onFocus={() => setPageInput(String(currentPage + 1))}
            onChange={(e) => setPageInput(e.target.value)}
            onBlur={() => {
              const skipJump = skipPageJumpOnBlurRef.current
              skipPageJumpOnBlurRef.current = false
              if (!skipJump && pageInput !== null) jumpToPage(clamp(Number(pageInput) || 1, 1, pageCount) - 1)
              setPageInput(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'F10' && !e.shiftKey && !document.querySelector('dialog[open]')) {
                // 메뉴가 입력칸의 초점을 가져가도 F10 은 쪽 이동 확정이 아니다.
                skipPageJumpOnBlurRef.current = true
                return
              }
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              else if (e.key === 'Escape') {
                // 먼저 비워야 바로 이어지는 blur 가 취소한 번호로 이동하지 않는다.
                flushSync(() => setPageInput(null))
                ;(e.target as HTMLInputElement).blur()
              }
            }}
          />
          <span className="hwp-toolbar__total docbar__total" aria-hidden="true">
            / {pageCount} 쪽
          </span>
          <button
            type="button"
            className="iconbtn"
            title="다음 페이지"
            aria-label="다음 페이지"
            disabled={currentPage >= pageCount - 1}
            onClick={() => jumpToPage(Math.min(pageCount - 1, currentPage + 1))}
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
          <span className="hwp-zoom docbar__zoom" aria-label={`확대 배율 ${Math.round(scale * 100)}%`}>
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
        className="hwp-scroll"
        ref={scrollRef}
        {...position.scrollerProps}
        role="region"
        aria-label="한글 문서 페이지"
        tabIndex={0}
      >
        <div className="hwp-pages">
          {pages.map((i) => (
            <HwpPage
              key={i}
              doc={doc}
              pageIndex={i}
              scale={scale}
              size={pageSizes[i]}
              onVisible={handleVisible}
              registerEl={registerEl}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
