import { useEffect, useState } from 'react'
import { ensureRhwp, HwpDocument, resetRhwp } from './rhwp'
import { createLogger } from '../../lib/logger'
import { parseProblem, technicalDetail, type DocProblem } from '../../shell/DocStatus'

const log = createLogger('hwp')

/** 배율 1 에서의 쪽 크기(px) */
export interface PageSize {
  w: number
  h: number
}

/** 쪽 크기를 하나도 읽지 못했을 때 쓰는 A4 */
const A4: PageSize = { w: 793.7, h: 1122.5 }

/**
 * 모든 쪽의 크기를 그리기 전에 읽는다. 조판은 여는 중에 끝나 있어 쪽마다 값만 꺼내므로 오래 걸리지 않는다.
 * 읽지 못한 쪽은 앞쪽과 같다고 본다.
 */
function readPageSizes(doc: HwpDocument, pageCount: number): PageSize[] {
  const sizes: PageSize[] = []
  for (let page = 0; page < pageCount; page += 1) {
    let size = sizes[page - 1] ?? A4
    try {
      const { width, height } = JSON.parse(doc.getPageInfo(page)) as { width: number; height: number }
      if (width > 0 && height > 0) size = { w: width, h: height }
    } catch (err) {
      log.debug(`${page + 1}쪽 크기를 읽지 못함`, err)
    }
    sizes.push(size)
  }
  return sizes
}

export interface HwpDocState {
  doc: HwpDocument | null
  pageCount: number
  pageSizes: PageSize[]
  sourceFormat: string
  loading: boolean
  error: DocProblem | null
}

/** ArrayBuffer 로부터 rhwp HwpDocument 를 로드하는 훅 (WASM 초기화 → 파싱, 정리 안전) */
export function useHwpDocument(bytes: ArrayBuffer): HwpDocState {
  const [state, setState] = useState<HwpDocState>({
    doc: null,
    pageCount: 0,
    pageSizes: [],
    sourceFormat: '',
    loading: true,
    error: null
  })

  useEffect(() => {
    let cancelled = false
    let created: HwpDocument | null = null
    setState({ doc: null, pageCount: 0, pageSizes: [], sourceFormat: '', loading: true, error: null })

    ensureRhwp().then(
      () => {
        if (cancelled) return
        try {
          const doc = new HwpDocument(new Uint8Array(bytes))
          created = doc
          const pageCount = doc.pageCount()
          const pageSizes = readPageSizes(doc, pageCount)
          let sourceFormat = ''
          try {
            sourceFormat = doc.getSourceFormat()
          } catch {
            /* 선택적 정보 */
          }
          log.info(`HWP 준비: ${pageCount}페이지 (${sourceFormat || 'hwp'})`)
          setState({ doc, pageCount, pageSizes, sourceFormat, loading: false, error: null })
        } catch (err) {
          log.error('HWP 파싱 실패', err)
          // 손상 문서가 WASM 인스턴스를 오염시켰을 수 있으므로 폐기 → 다음 열기는 새 인스턴스로
          resetRhwp()
          setState({
            doc: null,
            pageCount: 0,
            pageSizes: [],
            sourceFormat: '',
            loading: false,
            error: parseProblem('한글', err)
          })
        }
      },
      (err: unknown) => {
        if (cancelled) return
        log.error('rhwp 초기화 실패', err)
        setState({
          doc: null,
          pageCount: 0,
          pageSizes: [],
          sourceFormat: '',
          loading: false,
          error: {
            title: '한글 문서 엔진을 시작하지 못했습니다',
            cause: '메모리가 부족하거나 설치 파일 일부가 빠졌을 수 있습니다.',
            fix: '다른 프로그램을 닫고 다시 시도해 주세요. 계속되면 공식 배포 페이지에서 다시 설치해 주세요.',
            detail: technicalDetail(err)
          }
        })
      }
    )

    return () => {
      cancelled = true
      try {
        created?.free()
      } catch {
        /* 이미 해제됨 */
      }
    }
  }, [bytes])

  return state
}
