import { useCallback, useEffect, useRef, useState } from 'react'
import {
  OoxmlDecodedImageLimitError,
  OoxmlError,
  OoxmlResourceLimitError,
  PptxPresentation
} from '@silurus/ooxml/pptx'
import { parseProblem, technicalDetail, type DocProblem } from '../../shell/DocStatus'
import { createLogger } from '../../lib/logger'
import { createPptxWorkerSession, type PptxWorkerSession } from './workerTracker'

const log = createLogger('pptx')

/** OOXML EMU(914,400/inch) → 96 DPI CSS 픽셀 변환 상수 */
const EMU_PER_PX = 9525
const DEFAULT_SLIDE_SIZE = { w: 960, h: 540 }
/** 파서 워커가 비정상 파일에서 멈출 때 앱이 영구 대기하지 않도록 하는 상한 */
export const DEFAULT_PPTX_LOAD_TIMEOUT_MS = 30_000

export interface SlideSize {
  w: number
  h: number
}

export interface PptxState {
  doc: PptxPresentation | null
  slideCount: number
  slideSize: SlideSize | null
  loading: boolean
  error: DocProblem | null
  /** 렌더러 워커가 멈췄을 때 워커를 즉시 강제 종료하고 오류 화면으로 전환한다. */
  abortOnRenderTimeout: (slideIndex: number) => void
}

function slideSizeOf(presentation: PptxPresentation): SlideSize {
  const rawW = presentation.slideWidth
  const rawH = presentation.slideHeight
  if (Number.isFinite(rawW) && Number.isFinite(rawH) && rawW > 0 && rawH > 0) {
    return {
      w: Math.max(120, Math.round(rawW / EMU_PER_PX)),
      h: Math.max(90, Math.round(rawH / EMU_PER_PX))
    }
  }
  return DEFAULT_SLIDE_SIZE
}

export function describePptxError(error: unknown): DocProblem {
  if (error instanceof OoxmlError) {
    if (
      error.code === 'encrypted' ||
      error.code === 'invalid-password' ||
      error.code === 'unsupported-encryption'
    ) {
      return {
        title: 'PowerPoint 문서를 열지 못했습니다',
        cause: '암호가 걸린 PowerPoint 문서입니다. 이 뷰어는 암호 입력을 지원하지 않습니다.',
        fix: 'PowerPoint에서 암호를 해제해 다시 저장한 파일을 열어 주세요.',
        detail: technicalDetail(error)
      }
    }
    if (error.code === 'legacy-binary-format') {
      return {
        title: 'PowerPoint 문서를 열지 못했습니다',
        cause: '구형 PowerPoint(.ppt) 형식의 파일입니다. 확장자만 .pptx로 바뀌었을 수 있습니다.',
        fix: 'PowerPoint에서 최신 PPTX 형식으로 다시 저장한 뒤 열어 주세요.',
        detail: technicalDetail(error)
      }
    }
    if (error.code === 'not-ooxml') {
      return {
        title: 'PowerPoint 문서를 열지 못했습니다',
        cause: '올바른 PowerPoint(PPTX) 형식이 아니거나 파일이 손상되었습니다.',
        fix: '파일을 다시 내려받거나 PowerPoint에서 새로 저장한 파일을 열어 주세요.',
        detail: technicalDetail(error)
      }
    }
  }

  if (error instanceof OoxmlResourceLimitError || error instanceof OoxmlDecodedImageLimitError) {
    return {
      title: 'PowerPoint 문서를 열지 못했습니다',
      cause: '문서 안의 슬라이드나 그림 크기가 안전 한도를 넘어 열지 않았습니다.',
      fix: 'PowerPoint에서 그림을 압축하거나 문서를 나눠 저장한 뒤 다시 열어 주세요.',
      detail: technicalDetail(error)
    }
  }

  const code = (error as { code?: unknown } | null)?.code
  const message = error instanceof Error ? error.message : String(error ?? '')
  if (code === 'pptx-render-timeout') {
    return {
      title: 'PowerPoint 슬라이드를 그리는 시간이 너무 오래 걸렸습니다',
      cause: '슬라이드 안의 도형이나 그림이 지나치게 복잡해 렌더링이 멈춰 작업을 중단했습니다.',
      fix: '앱은 정상 동작합니다. 다른 문서를 열거나 PowerPoint에서 그림을 압축해 다시 저장해 보세요.',
      detail: technicalDetail(error)
    }
  }
  if (code === 'pptx-load-timeout' || /timed?\s*out/iu.test(message)) {
    return {
      title: 'PowerPoint 문서를 여는 시간이 너무 오래 걸렸습니다',
      cause: '슬라이드가 지나치게 복잡하거나 손상되어 문서 처리가 멈췄습니다.',
      fix: 'PowerPoint에서 불필요한 그림·개체를 줄여 다시 저장한 뒤 열어 보세요.',
      detail: technicalDetail(error)
    }
  }
  if (code === 'parser-crashed') {
    return {
      title: 'PowerPoint 문서를 처리하다 중단되었습니다',
      cause: '문서 구조가 손상되었거나 지원하지 않는 요소 때문에 파서가 종료되었습니다.',
      fix: '앱은 정상 동작합니다. 다른 문서를 열거나 원본을 다시 저장해 시도해 주세요.',
      detail: technicalDetail(error)
    }
  }

  return parseProblem('PowerPoint', error)
}

export function usePptxDocument(
  bytes: ArrayBuffer,
  loadTimeoutMs: number = DEFAULT_PPTX_LOAD_TIMEOUT_MS
): PptxState {
  const [state, setState] = useState<Omit<PptxState, 'abortOnRenderTimeout'>>({
    doc: null,
    slideCount: 0,
    slideSize: null,
    loading: true,
    error: null
  })
  const activeDocRef = useRef<PptxPresentation | null>(null)
  const activeSessionRef = useRef<PptxWorkerSession | null>(null)

  const abortOnRenderTimeout = useCallback((slideIndex: number) => {
    const doc = activeDocRef.current
    activeDocRef.current = null
    try {
      doc?.destroy()
    } catch {
      /* 이미 해제됨 */
    }
    activeSessionRef.current?.terminateAll()
    activeSessionRef.current?.release()
    activeSessionRef.current = null

    const err = new Error(`${slideIndex + 1}번 슬라이드 렌더링 시간 초과로 워커를 종료했습니다.`) as Error & {
      code?: string
    }
    err.code = 'pptx-render-timeout'
    log.error('PPTX 슬라이드 렌더 시간 초과 — 워커 강제 종료', err)
    setState({
      doc: null,
      slideCount: 0,
      slideSize: null,
      loading: false,
      error: describePptxError(err)
    })
  }, [])

  useEffect(() => {
    let cancelled = false
    let timer: number | undefined
    const session = createPptxWorkerSession()
    activeSessionRef.current = session
    activeDocRef.current = null

    const killAll = (): void => {
      const current = activeDocRef.current
      activeDocRef.current = null
      try {
        current?.destroy()
      } catch {
        /* 이미 해제됨 */
      }
      session.terminateAll()
      session.release()
      if (activeSessionRef.current === session) activeSessionRef.current = null
    }

    setState({ doc: null, slideCount: 0, slideSize: null, loading: true, error: null })

    // ArrayBuffer 가 워커 전송으로 detach 되므로 복사본을 넘긴다.
    // 외부 글꼴 요청(googleFonts 등)은 넘기지 않아 네트워크 요청 0건을 유지한다.
    // workerTimeoutMs 를 함께 지정해 라이브러리 내부 워커도 시간 초과 시 스스로 정리되게 한다.
    const loadPromise = PptxPresentation.load(bytes.slice(0), {
      mode: 'worker',
      cjkFallback: 'kr',
      regionalFormat: 'ko-KR',
      workerTimeoutMs: loadTimeoutMs
    })

    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = window.setTimeout(() => {
        // 완료 여부와 무관하게 멈춘 워커를 즉시 강제 종료한다.
        killAll()
        const timeoutErr = new Error(
          `PowerPoint 문서 파싱 시간 초과(${Math.round(loadTimeoutMs / 1000)}초)`
        ) as Error & { code?: string }
        timeoutErr.code = 'pptx-load-timeout'
        reject(timeoutErr)
      }, loadTimeoutMs)
    })

    Promise.race([loadPromise, timeoutPromise])
      .then((presentation) => {
        if (timer !== undefined) window.clearTimeout(timer)
        if (cancelled) {
          presentation.destroy()
          killAll()
          return
        }
        const count = presentation.slideCount
        if (count <= 0) {
          presentation.destroy()
          killAll()
          setState({
            doc: null,
            slideCount: 0,
            slideSize: null,
            loading: false,
            error: {
              title: 'PowerPoint 문서를 열지 못했습니다',
              cause: '표시할 슬라이드가 없는 빈 PowerPoint 파일입니다.',
              fix: '슬라이드가 들어 있는 파일을 열어 주세요.'
            }
          })
          return
        }
        activeDocRef.current = presentation
        const size = slideSizeOf(presentation)
        log.info(`PPTX 로드 완료: ${count}슬라이드 (${size.w}x${size.h})`)
        setState({
          doc: presentation,
          slideCount: count,
          slideSize: size,
          loading: false,
          error: null
        })
      })
      .catch((error: unknown) => {
        if (timer !== undefined) window.clearTimeout(timer)
        killAll()
        void loadPromise.then(
          (late) => late.destroy(),
          () => undefined
        )
        if (cancelled) return
        log.error('PPTX 로드 실패', error)
        setState({
          doc: null,
          slideCount: 0,
          slideSize: null,
          loading: false,
          error: describePptxError(error)
        })
      })

    return () => {
      cancelled = true
      if (timer !== undefined) window.clearTimeout(timer)
      // 문서 전환·닫기 시 load() 완료 여부와 무관하게 워커를 즉시 종료한다.
      killAll()
      void loadPromise.then(
        (late) => late.destroy(),
        () => undefined
      )
    }
  }, [bytes, loadTimeoutMs])

  return { ...state, abortOnRenderTimeout }
}
