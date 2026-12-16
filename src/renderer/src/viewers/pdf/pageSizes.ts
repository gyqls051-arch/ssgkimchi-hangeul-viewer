import type { PDFDocumentProxy } from 'pdfjs-dist'

/** 배율 1 에서의 쪽 크기 */
export interface PageSize {
  w: number
  h: number
}

/** 한 번에 물어볼 쪽 수. 화면에 보이는 쪽을 그리는 요청이 오래 밀리지 않게 나눈다. */
const BATCH = 64

async function readSize(pdf: PDFDocumentProxy, page: number): Promise<PageSize> {
  const { width, height } = (await pdf.getPage(page)).getViewport({ scale: 1 })
  return { w: width, h: height }
}

/**
 * 모든 쪽의 크기를 미리 읽는다. 크기를 모르는 쪽은 첫 쪽과 같다고 보고 자리를 잡기 때문에,
 * 크기가 섞인 문서에서는 그려질 때마다 아래쪽이 밀려 엉뚱한 쪽에 멈춘다.
 * 망가져 읽지 못한 쪽은 첫 쪽 크기로 둔다.
 */
export async function readPageSizes(
  pdf: PDFDocumentProxy,
  first: PageSize,
  cancelled: () => boolean
): Promise<PageSize[] | null> {
  const sizes = [first]
  while (sizes.length < pdf.numPages) {
    const start = sizes.length + 1
    const count = Math.min(BATCH, pdf.numPages - sizes.length)
    const batch = await Promise.all(
      Array.from({ length: count }, (_, index) => readSize(pdf, start + index).catch(() => first))
    )
    if (cancelled()) return null
    sizes.push(...batch)
  }
  return sizes
}
