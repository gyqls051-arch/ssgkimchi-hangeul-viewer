import { useEffect, useRef, useState } from 'react'
import { TextLayer } from 'pdfjs-dist'
import type { PDFDocumentProxy, PDFPageProxy, PageViewport } from 'pdfjs-dist'
import { createLogger } from '../../lib/logger'
import { useInView } from '../../lib/useInView'
import type { PageSize } from './pageSizes'
import { applyFindHighlight, clearFindHighlight } from './findHighlight'
import { hasMissingImage, type DrawProblem } from './drawProblem'

const log = createLogger('pdf')
type RenderTask = ReturnType<PDFPageProxy['render']>

/** 캔버스 한 변의 최대 백킹스토어 픽셀 (고배율·고DPR 메모리 폭증/캔버스 한계 방지) */
const MAX_CANVAS_DIM = 4096
const MAX_CANVAS_PIXELS = 8_000_000

function isCancel(err: unknown): boolean {
  return (err as { name?: string })?.name === 'RenderingCancelledException'
}

/** backing store의 각 변과 총 픽셀 수를 동시에 제한한다. CSS viewport보다 작은 scale도 허용한다. */
function outputScale(cssWidth: number, cssHeight: number): number {
  if (!(cssWidth > 0) || !(cssHeight > 0) || !Number.isFinite(cssWidth + cssHeight)) return 1
  const deviceScale = Math.max(1, window.devicePixelRatio || 1)
  return Math.min(
    deviceScale,
    MAX_CANVAS_DIM / cssWidth,
    MAX_CANVAS_DIM / cssHeight,
    Math.sqrt(MAX_CANVAS_PIXELS / (cssWidth * cssHeight))
  )
}

export interface LazyCanvas {
  /** 페이지 래퍼에 부착할 콜백 ref (가시성 관찰 대상) */
  setContainer: (el: HTMLElement | null) => void
  /** 캔버스 ref */
  canvasRef: React.RefObject<HTMLCanvasElement | null>
  /** 텍스트 선택용 레이어 컨테이너 ref (textLayer 옵션 시) */
  textLayerRef: React.RefObject<HTMLDivElement | null>
  /** 외부 링크(<a>) 레이어 컨테이너 ref (linkLayer 옵션 시) */
  linkLayerRef: React.RefObject<HTMLDivElement | null>
  /** 화면에 근접해 렌더가 시작되었는지 */
  visible: boolean
  /** 그린 쪽의 배율 1 크기 */
  size: PageSize | null
  /** 마지막으로 그린 결과의 실패. 없으면 null */
  problem: DrawProblem | null
}

export interface LazyCanvasOptions {
  rootMargin?: string
  /** 가시성 비율 보고 (현재 페이지 추적용). 안 보이면 0. */
  onVisible?: (ratio: number) => void
  /** 캔버스 위에 선택 가능한 텍스트 레이어도 렌더 (본문 페이지용, 썸네일은 false) */
  textLayer?: boolean
  /** 외부 URL 링크 주석을 클릭 가능한 <a> 로 렌더 */
  linkLayer?: boolean
  /** 이 쪽에서 찾기로 일치한 검색어(없으면 빈 문자열). 텍스트 레이어에 표시한다. */
  findQuery?: string
  /** 현재 이동한 검색 결과가 있는 쪽이면 더 진하게 표시한다. */
  findActive?: boolean
}

/**
 * IntersectionObserver 로 화면에 근접할 때만 PDF 페이지를 캔버스에 렌더하는 공용 훅.
 * - DPR 적용 + 상한 클램프 (고배율 메모리 보호)
 * - 렌더 태스크 취소/정리, 취소가 아닌 오류만 로깅
 * - PdfPage(본문)·Thumbnails(썸네일)가 viewport 계산만 달리해 공유
 *
 * @param computeViewport 페이지에서 PageViewport 를 계산 (호출부에서 useCallback 으로 메모이즈할 것)
 */
export function useLazyPageCanvas(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  computeViewport: (page: PDFPageProxy) => PageViewport,
  options?: LazyCanvasOptions
): LazyCanvas {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const textLayerRef = useRef<HTMLDivElement | null>(null)
  const linkLayerRef = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState<PageSize | null>(null)
  const [problem, setProblem] = useState<DrawProblem | null>(null)
  const { inView, setRef } = useInView(options?.onVisible, options?.rootMargin)
  const wantTextLayer = options?.textLayer ?? false
  const wantLinkLayer = options?.linkLayer ?? false
  const findQuery = options?.findQuery ?? ''
  const findActive = options?.findActive ?? false
  // 텍스트 레이어가 늦게 그려진 뒤에도 최신 검색어로 표시하도록 ref 로 들고 있는다.
  const findRef = useRef({ query: findQuery, active: findActive })
  findRef.current.query = findQuery
  findRef.current.active = findActive

  // 가시 상태에서 렌더 (computeViewport 변경 = 줌 변경 시 재렌더)
  useEffect(() => {
    if (!inView) return
    let cancelled = false
    let task: RenderTask | null = null
    let textLayer: TextLayer | null = null
    let renderedCanvas: HTMLCanvasElement | null = null
    let renderedTextHost: HTMLDivElement | null = null
    let renderedLinkHost: HTMLDivElement | null = null

    pdf
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled) return
        const viewport = computeViewport(page)
        const canvas = canvasRef.current
        if (!canvas) return
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          setProblem('page')
          return
        }

        const scale = outputScale(viewport.width, viewport.height)
        canvas.width = Math.max(1, Math.floor(viewport.width * scale))
        canvas.height = Math.max(1, Math.floor(viewport.height * scale))
        canvas.style.width = `${Math.floor(viewport.width)}px`
        canvas.style.height = `${Math.floor(viewport.height)}px`
        renderedCanvas = canvas
        setSize({ w: viewport.width / viewport.scale, h: viewport.height / viewport.scale })

        task = page.render({
          canvasContext: ctx,
          viewport,
          canvas,
          transform: scale === 1 ? undefined : [scale, 0, 0, scale, 0, 0]
        })
        task.promise.then(
          () => {
            if (!cancelled) setProblem(hasMissingImage(page.objs) ? 'image' : null)
          },
          (err: unknown) => {
            if (isCancel(err)) return
            log.debug(`${pageNumber}쪽 렌더 실패`, err)
            if (!cancelled) setProblem('page')
          }
        )

        // 선택 가능한 텍스트 레이어 (캔버스 위 투명 텍스트)
        const tl = textLayerRef.current
        if (wantTextLayer && tl) {
          renderedTextHost = tl
          tl.replaceChildren()
          // v6 텍스트레이어는 --total-scale-factor 를 사용한다 (구버전 --scale-factor 아님)
          tl.style.setProperty('--total-scale-factor', String(viewport.scale))
          tl.style.setProperty('--scale-factor', String(viewport.scale))
          tl.style.width = `${Math.floor(viewport.width)}px`
          tl.style.height = `${Math.floor(viewport.height)}px`
          textLayer = new TextLayer({
            textContentSource: page.streamTextContent(),
            container: tl,
            viewport
          })
          textLayer
            .render()
            .then(() => {
              if (cancelled || !tl.isConnected) return
              // selecting 토글이 작동하도록 endOfContent 요소를 직접 추가
              // (선택이 마지막 줄 너머로 번지지 않게)
              if (!tl.querySelector('.endOfContent')) {
                const eoc = document.createElement('div')
                eoc.className = 'endOfContent'
                tl.appendChild(eoc)
              }
              applyFindHighlight(pageNumber, tl, findRef.current.query, findRef.current.active)
            })
            .catch(() => {
              /* 취소/실패는 무시 (선택 못 할 뿐) */
            })
        }

        // 외부 URL 링크 주석 → 클릭 가능한 <a> 오버레이
        const ll = linkLayerRef.current
        if (wantLinkLayer && ll) {
          renderedLinkHost = ll
          ll.replaceChildren()
          page
            .getAnnotations()
            .then((annotations) => {
              if (cancelled) return
              for (const a of annotations as Array<{
                subtype?: string
                url?: string
                rect?: number[]
              }>) {
                if (a.subtype !== 'Link' || !a.url || !a.rect) continue
                // href 주입 전 스킴 화이트리스트 검사: HTTPS만 허용
                // (http:, javascript:, file:, data: 등은 <a> 자체를 만들지 않음)
                let safeHref: string | null = null
                try {
                  const parsed = new URL(a.url)
                  if (parsed.protocol === 'https:') safeHref = parsed.href
                } catch {
                  safeHref = null
                }
                if (!safeHref) continue
                // pdfjs 6.1에서 convertToViewportRectangle 제거 → 두 꼭짓점 변환으로 등가 계산
                const [rx1, ry1] = viewport.convertToViewportPoint(a.rect[0], a.rect[1])
                const [rx2, ry2] = viewport.convertToViewportPoint(a.rect[2], a.rect[3])
                const r = [rx1, ry1, rx2, ry2]
                const x = Math.min(r[0], r[2])
                const y = Math.min(r[1], r[3])
                const link = document.createElement('a')
                link.href = safeHref
                link.className = 'pdf-link'
                link.rel = 'noreferrer'
                link.setAttribute('aria-label', `${new URL(safeHref).hostname} 외부 링크`)
                link.title = safeHref
                link.style.left = `${x}px`
                link.style.top = `${y}px`
                link.style.width = `${Math.abs(r[2] - r[0])}px`
                link.style.height = `${Math.abs(r[3] - r[1])}px`
                ll.appendChild(link)
              }
            })
            .catch(() => {})
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return
        log.debug(`${pageNumber}쪽 getPage 실패`, err)
        setProblem('page')
      })

    return () => {
      cancelled = true
      task?.cancel()
      textLayer?.cancel()
      clearFindHighlight(pageNumber)
      renderedTextHost?.replaceChildren()
      renderedLinkHost?.replaceChildren()
      if (renderedCanvas) {
        renderedCanvas.width = 0
        renderedCanvas.height = 0
      }
    }
  }, [inView, pdf, pageNumber, computeViewport, wantTextLayer, wantLinkLayer])

  // 검색어나 현재 결과 쪽이 바뀌면 다시 그리지 않고 표시만 갱신한다.
  useEffect(() => {
    const tl = textLayerRef.current
    if (!wantTextLayer || !tl) return
    applyFindHighlight(pageNumber, tl, findQuery, findActive)
  }, [wantTextLayer, pageNumber, findQuery, findActive])

  return { setContainer: setRef, canvasRef, textLayerRef, linkLayerRef, visible: inView, size, problem }
}
