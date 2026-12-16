import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { renderAsync } from 'docx-preview'
import type { ViewerProps } from '../types'
import { createLogger } from '../../lib/logger'
import { createDocumentSandbox } from '../../lib/documentSandbox'
import { useDocumentZoomCommands } from '../../lib/documentZoom'
import { fitWidthScale } from '../../lib/fitWidth'
import { useFitWidth } from '../../lib/useFitWidth'
import { registerDocumentFonts, sanitizeRendered } from '../../lib/sanitizeRendered'
import { DocError, DocLoading, parseProblem, type DocProblem } from '../../shell/DocStatus'
import DocBar from '../../shell/DocBar'
import Icon from '../../shell/Icon'
import './docx.css'

const log = createLogger('docx')

const MIN_SCALE = 0.4
const MAX_SCALE = 3
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

// docx-preview 기본 래퍼를 문서 바탕에 맞게 보정(격리 영역 안에서만 적용)
const SANDBOX_CSS = `
:host .docx-wrapper { background: transparent; padding: 0; }
:host .docx-wrapper > section.docx { margin: 0 auto 16px; box-shadow: var(--page-shadow); }
`

type Status = 'loading' | 'ready' | DocProblem

export default function DocxViewer({ doc }: ViewerProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  const { fitWidth, fitWidthRef, setFitWidth, disableFitWidth } = useFitWidth(true)
  const [status, setStatus] = useState<Status>('loading')
  const problem = typeof status === 'object' ? status : null

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let cancelled = false
    let releaseFonts = (): void => undefined
    setStatus('loading')
    const sandbox = createDocumentSandbox(host, SANDBOX_CSS)
    // 화면에 붙지 않은 곳에서 만들고 정화까지 끝난 결과만 격리 영역으로 옮긴다.
    const stage = document.createElement('div')

    // docx-preview 가 OOXML 을 DOM 으로 빌드. 이미지는 base64(data:)로 — CSP img-src data: 허용.
    renderAsync(doc.bytes, stage, undefined, {
      className: 'docx',
      inWrapper: true,
      breakPages: true,
      ignoreLastRenderedPageBreak: true,
      experimental: true,
      useBase64URL: true,
      renderHeaders: true,
      renderFooters: true,
      // 보안: altChunk(임베드 HTML/RTF)는 공격자 제어 raw-HTML 싱크라 비활성 (심층방어)
      renderAltChunks: false
    }).then(() => {
      if (cancelled) return
      const fonts = registerDocumentFonts(stage)
      releaseFonts = fonts.release
      sanitizeRendered(stage, fonts.aliases)
      sandbox.replaceChildren(...stage.childNodes)
    }).then(
      () => {
        if (cancelled) return
        log.info('DOCX 렌더 완료')
        setStatus('ready')
      },
      (err: unknown) => {
        stage.replaceChildren()
        if (cancelled) return
        sandbox.replaceChildren()
        releaseFonts()
        log.error('DOCX 렌더 실패', err)
        setStatus(parseProblem('Word', err))
      }
    )

    return () => {
      cancelled = true
      sandbox.remove()
      releaseFonts()
    }
  }, [doc])

  // 배율이 바뀌어도 읽던 자리(문서에서의 비율)를 지킨다
  const readAt = useRef(0)
  const rescale = useCallback((next: (scale: number) => number) => {
    const el = scrollRef.current
    if (el) readAt.current = el.scrollTop / el.scrollHeight
    setScale((now) => clamp(next(now), MIN_SCALE, MAX_SCALE))
  }, [])
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = readAt.current * el.scrollHeight
  }, [scale])

  // 너비 맞춤: 사용자가 배율을 바꾸기 전까지 창 너비를 따라간다
  useEffect(() => {
    const el = scrollRef.current
    if (!fitWidth || status !== 'ready' || !el) return
    const pages = hostRef.current?.shadowRoot?.querySelectorAll<HTMLElement>('section.docx') ?? []
    const pageWidth = Math.max(0, ...[...pages].map((page) => page.offsetWidth))
    if (pageWidth === 0) return
    const observer = new ResizeObserver(() => {
      if (!fitWidthRef.current) return
      rescale(() => fitWidthScale(el.clientWidth, pageWidth, MIN_SCALE, MAX_SCALE))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [fitWidth, fitWidthRef, status, rescale])

  // Ctrl+휠 줌
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey) return
      e.preventDefault()
      disableFitWidth()
      rescale((s) => s * (e.deltaY < 0 ? 1.1 : 1 / 1.1))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [disableFitWidth, rescale])

  const zoomBy = useCallback((factor: number) => {
    disableFitWidth()
    rescale((s) => s * factor)
  }, [disableFitWidth, rescale])
  const zoomIn = useCallback(() => zoomBy(1.2), [zoomBy])
  const zoomOut = useCallback(() => zoomBy(1 / 1.2), [zoomBy])
  const resetZoom = useCallback(() => {
    disableFitWidth()
    rescale(() => 1)
  }, [disableFitWidth, rescale])
  useDocumentZoomCommands(status === 'ready', { zoomIn, zoomOut, resetZoom })

  return (
    <div className="docx">
      <DocBar name={doc.name} ext={doc.ext} format="Word" toolsLabel="Word 문서 보기 도구">
        <div className="docbar__group" role="group" aria-label="확대 및 실제 크기">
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
          <span className="docx-zoom docbar__zoom" aria-label={`확대 배율 ${Math.round(scale * 100)}%`}>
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
            className="textbtn"
            title="실제 크기"
            aria-label="실제 크기 100%"
            disabled={!fitWidth && Math.abs(scale - 1) < 0.001}
            onClick={() => {
              disableFitWidth()
              rescale(() => 1)
            }}
          >
            100%
          </button>
          <button
            type="button"
            className="textbtn"
            title="너비 맞춤"
            aria-pressed={fitWidth}
            onClick={() => setFitWidth(!fitWidth)}
          >
            너비 맞춤
          </button>
        </div>
      </DocBar>

      <div
        className="docx-scroll"
        ref={scrollRef}
        role="region"
        aria-label="Word 문서"
        aria-busy={status === 'loading'}
        tabIndex={0}
      >
        {status === 'loading' && (
          <DocLoading text="Word 문서를 불러오는 중…" />
        )}
        {problem && (
          <DocError className="docx-status--error" problem={problem} />
        )}
        {/* zoom 은 Chromium 의 CSS zoom 으로 적용(레이아웃·스크롤 정상 반영) */}
        <div
          className="docx-host"
          ref={hostRef}
          role="document"
          aria-label="Word 문서 내용"
          style={{ zoom: scale, display: status === 'ready' ? 'block' : 'none' }}
        />
      </div>
    </div>
  )
}
