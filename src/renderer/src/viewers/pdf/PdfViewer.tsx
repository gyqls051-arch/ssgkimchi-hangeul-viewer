import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { ViewerProps } from '../types'
import { usePdfDocument } from './usePdfDocument'
import PdfPage from './PdfPage'
import Thumbnails from './Thumbnails'
import { readPageSizes, type PageSize } from './pageSizes'
import { searchPdfText } from './search'
import { createLogger } from '../../lib/logger'
import { DocError, DocLoading, parseProblem } from '../../shell/DocStatus'
import { fitWidthScale } from '../../lib/fitWidth'
import { useFitWidth } from '../../lib/useFitWidth'
import DocBar from '../../shell/DocBar'
import Icon from '../../shell/Icon'
import { useCtrlWheelZoom } from '../../lib/useCtrlWheelZoom'
import { useDocumentZoomCommands } from '../../lib/documentZoom'
import { usePagePosition } from '../../lib/usePagePosition'
import { useSavedView } from '../../lib/useSavedView'
import './pdf.css'

const log = createLogger('pdf')
const MIN_SCALE = 0.25
const MAX_SCALE = 5
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

function preferredScrollBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
}

export default function PdfViewer({ doc }: ViewerProps) {
  const { pdf, numPages, loading, error } = usePdfDocument(doc.bytes)

  const scrollRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(doc.view && !doc.view.fitWidth ? doc.view.scale : 1)
  const { fitWidth, fitWidthRef, setFitWidth, disableFitWidth } = useFitWidth(doc.view?.fitWidth ?? true)
  const [currentPage, setCurrentPage] = useState(1)
  const [baseViewport, setBaseViewport] = useState<PageSize | null>(null)
  const [pageSizes, setPageSizes] = useState<PageSize[] | null>(null)
  const [showThumbs, setShowThumbs] = useState(false)
  // 편집 중인 페이지 입력값 (null = 비편집, currentPage 를 표시). 스크롤 추적이 입력을 덮어쓰는 것 방지.
  const [pageInput, setPageInput] = useState<string | null>(null)
  const skipPageJumpOnBlurRef = useRef(false)

  // 검색 상태
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<number[]>([])
  const [matchIdx, setMatchIdx] = useState(0)
  const [searching, setSearching] = useState(false)
  // 빠른 재검색 시 늦게 도착한 이전 결과를 무시하기 위한 시퀀스 토큰
  const searchSeq = useRef(0)
  const searchInputRef = useRef<HTMLInputElement>(null)

  // 페이지 엘리먼트 등록 (이동 스크롤용)
  const pageEls = useRef<Map<number, HTMLDivElement>>(new Map())
  const registerEl = useCallback((p: number, el: HTMLDivElement | null) => {
    if (el) pageEls.current.set(p, el)
    else pageEls.current.delete(p)
  }, [])

  const pageElement = useCallback((page: number) => pageEls.current.get(page), [])
  const { jumpToPage: jump, keepPosition, scrollerProps } = usePagePosition(
    scrollRef,
    pageElement,
    numPages
  )
  // 쪽 크기를 다 읽기 전에는 바로 이동한다. 다 읽으면 keepPosition 이 같은 쪽으로 다시 맞춘다.
  const measured = pageSizes !== null
  const jumpToPage = useCallback(
    (page: number) => jump(page, measured ? preferredScrollBehavior() : 'auto'),
    [jump, measured]
  )

  // 첫 쪽 크기(fit-width 계산 + 크기를 모르는 쪽의 자리)를 먼저 쓰고, 이어서 모든 쪽의 크기를 읽는다.
  useEffect(() => {
    if (!pdf) return
    let cancelled = false
    void (async () => {
      const page = await pdf.getPage(1)
      if (cancelled) return
      const { width, height } = page.getViewport({ scale: 1 })
      const first = { w: width, h: height }
      setBaseViewport(first)
      const sizes = await readPageSizes(pdf, first, () => cancelled)
      if (sizes && !cancelled) keepPosition(() => setPageSizes(sizes))
    })().catch((err: unknown) => {
      // 크기를 못 읽어도 치명적이지 않음(자리표시자 크기로 폴백). 미처리 거부만 막는다.
      if (!cancelled) log.debug('쪽 크기 측정 실패', err)
    })
    return () => {
      cancelled = true
    }
  }, [pdf, keepPosition])

  // fit-width: 컨테이너 너비에 맞춰 scale 자동 조정 (미세 떨림 방지 위해 소수 3자리 반올림)
  const computeFitScale = useCallback((): number => {
    const el = scrollRef.current
    if (!baseViewport || !el) return 1
    const s = fitWidthScale(el.clientWidth, baseViewport.w, MIN_SCALE, MAX_SCALE)
    return Math.round(s * 1000) / 1000
  }, [baseViewport])

  useEffect(() => {
    if (!fitWidth) return
    const el = scrollRef.current
    if (!el) return
    // 의미 있는 변화일 때만 setScale → 텍스트레이어 불필요한 재렌더(선택 깜빡임) 방지
    // observe 하면 곧바로 한 번 불린다. 배율이 바뀌어도 보던 쪽은 지킨다.
    const ro = new ResizeObserver(() => {
      if (!fitWidthRef.current) return
      keepPosition(() =>
        setScale((prev) => {
          const next = computeFitScale()
          return Math.abs(next - prev) < 0.002 ? prev : next
        })
      )
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [fitWidth, fitWidthRef, computeFitScale, keepPosition])

  // 현재 페이지 추적 (가장 많이 보이는 페이지)
  const ratios = useRef<Map<number, number>>(new Map())
  const rafRef = useRef<number | undefined>(undefined)
  const handleVisible = useCallback((pageNumber: number, ratio: number) => {
    ratios.current.set(pageNumber, ratio)
    if (rafRef.current !== undefined) return
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = undefined
      let best = 1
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

  const zoomBy = useCallback(
    (factor: number) =>
      keepPosition(() => {
        disableFitWidth()
        setScale((s) => clamp(s * factor, MIN_SCALE, MAX_SCALE))
      }),
    [disableFitWidth, keepPosition]
  )
  useCtrlWheelZoom(scrollRef, !loading && !error && pdf !== null, zoomBy)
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
  useDocumentZoomCommands(!loading && !error && pdf !== null, { zoomIn, zoomOut, resetZoom })

  const runSearch = useCallback(
    async (q: string) => {
      setQuery(q)
      const trimmed = q.trim()
      const seq = ++searchSeq.current
      if (!pdf || !trimmed) {
        setMatches([])
        setMatchIdx(0)
        setSearching(false)
        return
      }
      setSearching(true)
      try {
        const pages = await searchPdfText(pdf, numPages, trimmed)
        if (seq !== searchSeq.current) return // 더 최근 검색에 의해 무효화됨
        setMatches(pages)
        setMatchIdx(0)
        if (pages.length > 0) jumpToPage(pages[0])
      } catch (err) {
        if (seq !== searchSeq.current) return
        log.error('검색 실패', err)
        setMatches([])
        setMatchIdx(0)
      } finally {
        if (seq === searchSeq.current) setSearching(false)
      }
    },
    [pdf, numPages, jumpToPage]
  )

  const gotoMatch = useCallback(
    (delta: number) => {
      if (matches.length === 0) return
      const next = (matchIdx + delta + matches.length) % matches.length
      setMatchIdx(next)
      jumpToPage(matches[next])
    },
    [matches, matchIdx, jumpToPage]
  )

  // 창 전체 검색 단축키는 PDF 의 문서 검색 칸으로 보낸다.
  useEffect(() => {
    if (!pdf) return
    const onKey = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'f') return
      if (document.querySelector('dialog[open]')) return
      event.preventDefault()
      searchInputRef.current?.focus()
      searchInputRef.current?.select()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pdf])

  useSavedView({
    doc,
    scrollRef,
    pageElement,
    pageCount: numPages,
    ready: baseViewport !== null,
    scale,
    fitWidth
  })

  const pages = useMemo(() => Array.from({ length: numPages }, (_, i) => i + 1), [numPages])
  const matchedPages = useMemo(() => new Set(matches), [matches])
  const trimmedQuery = query.trim()
  const activeMatchPage = matches[matchIdx]
  const estHeight = baseViewport ? baseViewport.h * scale : 800
  const searchStatus = searching
    ? '검색 중…'
    : matches.length > 0
      ? `${matchIdx + 1}/${matches.length}쪽`
      : query.trim()
        ? '검색 결과 없음'
        : ''

  const nameBar = <DocBar name={doc.name} ext={doc.ext} format="PDF" />
  if (loading) {
    return (
      <>
        {nameBar}
        <DocLoading text="PDF 문서를 불러오는 중…" />
      </>
    )
  }
  if (error || !pdf) {
    return (
      <>
        {nameBar}
        <DocError className="pdf-status--error" problem={error ?? parseProblem('PDF', null)} />
      </>
    )
  }

  return (
    <div className="pdf">
      <DocBar name={doc.name} ext={doc.ext} format="PDF" toolsLabel="PDF 보기 도구">
        <button
          type="button"
          className={`iconbtn${showThumbs ? ' iconbtn--active' : ''}`}
          title="썸네일"
          aria-label="페이지 썸네일"
          aria-controls="pdf-thumbnails"
          aria-pressed={showThumbs}
          onClick={() => setShowThumbs((value) => !value)}
        >
          <Icon name="thumbnails" />
        </button>

        <div className="docbar__group" role="group" aria-label="페이지 이동">
          <button
            type="button"
            className="iconbtn"
            title="이전 페이지"
            aria-label="이전 페이지"
            disabled={currentPage <= 1}
            onClick={() => jumpToPage(Math.max(1, currentPage - 1))}
          >
            <Icon name="previous" />
          </button>
          <input
            className="pdf-pageinput docbar__page"
            type="number"
            min={1}
            max={numPages}
            aria-label="이동할 페이지 번호"
            // 편집 중엔 입력값을 그대로 두고(스크롤 추적이 덮어쓰지 않게),
            // 비편집 시엔 현재 페이지를 표시한다.
            value={pageInput ?? String(currentPage)}
            onFocus={() => setPageInput(String(currentPage))}
            onChange={(e) => setPageInput(e.target.value)}
            onBlur={() => {
              const skipJump = skipPageJumpOnBlurRef.current
              skipPageJumpOnBlurRef.current = false
              if (!skipJump && pageInput !== null) jumpToPage(clamp(Number(pageInput) || 1, 1, numPages))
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
          <span className="pdf-toolbar__total docbar__total" aria-hidden="true">
            / {numPages} 쪽
          </span>
          <button
            type="button"
            className="iconbtn"
            title="다음 페이지"
            aria-label="다음 페이지"
            disabled={currentPage >= numPages}
            onClick={() => jumpToPage(Math.min(numPages, currentPage + 1))}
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
          <span className="pdf-zoom docbar__zoom" aria-label={`확대 배율 ${Math.round(scale * 100)}%`}>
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

        <form
          className="pdf-search"
          role="search"
          aria-label="PDF 문서 검색"
          aria-busy={searching}
          onSubmit={(e) => {
            e.preventDefault()
            void runSearch(query)
          }}
        >
          <input
            className="pdf-search__input"
            ref={searchInputRef}
            type="search"
            aria-label="검색어"
            placeholder="문서 내 검색"
            value={query}
            onChange={(e) => {
              searchSeq.current += 1
              setQuery(e.target.value)
              setMatches([])
              setMatchIdx(0)
              setSearching(false)
            }}
          />
          <span
            className="pdf-search__count"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {searchStatus}
          </span>
          <button
            type="button"
            className="iconbtn"
            title="이전 결과"
            aria-label="이전 검색 결과"
            disabled={searching || matches.length === 0}
            onClick={() => gotoMatch(-1)}
          >
            <Icon name="up" size={18} />
          </button>
          <button
            type="button"
            className="iconbtn"
            title="다음 결과"
            aria-label="다음 검색 결과"
            disabled={searching || matches.length === 0}
            onClick={() => gotoMatch(1)}
          >
            <Icon name="down" size={18} />
          </button>
        </form>
      </DocBar>

      <div className="pdf-body">
        {showThumbs && (
          <Thumbnails
            pdf={pdf}
            numPages={numPages}
            currentPage={currentPage}
            onSelect={jumpToPage}
          />
        )}
        <div
          className="pdf-scroll"
          ref={scrollRef}
          {...scrollerProps}
          role="region"
          aria-label="PDF 문서 페이지"
          tabIndex={0}
        >
          <div className="pdf-pages">
            {pages.map((p) => (
              <PdfPage
                key={p}
                pdf={pdf}
                pageNumber={p}
                scale={scale}
                pageSize={pageSizes?.[p - 1] ?? null}
                estHeight={estHeight}
                onVisible={handleVisible}
                registerEl={registerEl}
                findQuery={matchedPages.has(p) ? trimmedQuery : ''}
                findActive={matchedPages.has(p) && activeMatchPage === p}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
