import { useCallback } from 'react'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import type { PageSize } from './pageSizes'
import { useLazyPageCanvas } from './useLazyPageCanvas'
import { drawProblemText } from './drawProblem'

interface Props {
  pdf: PDFDocumentProxy
  pageNumber: number
  scale: number
  /** 미리 읽은 쪽 크기. 아직 모르면 null */
  pageSize: PageSize | null
  /** 크기를 모르는 쪽의 높이(px) */
  estHeight: number
  /** 가시성 변화 보고 (현재 페이지 추적용) */
  onVisible?: (pageNumber: number, ratio: number) => void
  /** 페이지 래퍼 엘리먼트 등록 (페이지 이동 스크롤용) */
  registerEl?: (pageNumber: number, el: HTMLDivElement | null) => void
  /** 찾기로 일치한 검색어(이 쪽에 결과가 있을 때만). 텍스트 레이어에 표시한다. */
  findQuery?: string
  /** 현재 이동한 검색 결과가 이 쪽이면 더 진하게 표시한다. */
  findActive?: boolean
}

/** 본문 PDF 페이지 — 가시 영역에서만 현재 배율로 렌더 (공용 훅 사용) */
export default function PdfPage({
  pdf,
  pageNumber,
  scale,
  pageSize,
  estHeight,
  onVisible,
  registerEl,
  findQuery,
  findActive
}: Props) {
  const computeViewport = useCallback(
    (page: PDFPageProxy) => page.getViewport({ scale }),
    [scale]
  )
  const handleVisible = useCallback(
    (ratio: number) => onVisible?.(pageNumber, ratio),
    [onVisible, pageNumber]
  )

  const { setContainer, canvasRef, textLayerRef, linkLayerRef, visible, size, problem } =
    useLazyPageCanvas(pdf, pageNumber, computeViewport, {
      onVisible: handleVisible,
      textLayer: true,
      linkLayer: true,
      findQuery,
      findActive
    })

  const refCb = useCallback(
    (el: HTMLDivElement | null) => {
      setContainer(el)
      registerEl?.(pageNumber, el)
    },
    [setContainer, registerEl, pageNumber]
  )

  // 그려 둔 크기가 아니라 지금 배율로 셈한다. 화면 밖 쪽은 배율이 바뀌어도 다시 그려지지 않는다.
  const natural = pageSize ?? size

  return (
    <div
      className="pdf-page"
      ref={refCb}
      style={{
        height: natural ? natural.h * scale : estHeight,
        width: natural ? natural.w * scale : undefined
      }}
      data-page={pageNumber}
    >
      {visible ? (
        <>
          <canvas ref={canvasRef} className="pdf-page__canvas" />
          <div ref={textLayerRef} className="textLayer" />
          <div ref={linkLayerRef} className="pdf-linkLayer" />
          {problem && (
            <div className="pdf-page__error" role="status">
              {drawProblemText(problem, pageNumber)}
            </div>
          )}
        </>
      ) : (
        <div className="pdf-page__placeholder">{pageNumber}</div>
      )}
    </div>
  )
}
