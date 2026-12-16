/**
 * @silurus/ooxml PPTX 파서·렌더 워커의 강제 종료 추적기와 캔버스 픽셀 크기 상한 계산.
 *
 * PptxPresentation.load() 는 파싱이 끝나기 전까지 presentation 인스턴스를 돌려주지 않으므로,
 * 파싱 중 시간 초과·문서 전환·닫기가 일어나도 워커가 남아 CPU/메모리를 쓰지 않도록
 * 생성된 모듈 워커를 세션별로 추적해 즉시 terminate() 한다.
 */

export const MAX_RENDER_PIXEL_WIDTH = 3840

export interface RenderTarget {
  width: number
  dpr: number
}

/**
 * 슬라이드 렌더 요청 크기를 계산한다.
 * CSS 폭이 MAX_RENDER_PIXEL_WIDTH 를 넘더라도 실제 비트맵 폭(width * dpr)은 항상 상한 이하로 제한한다.
 */
export function computeRenderTarget(cssWidth: number, devicePixelRatio: number): RenderTarget {
  const safeCssWidth = Number.isFinite(cssWidth) && cssWidth > 0 ? Math.round(cssWidth) : 1
  const width = Math.min(safeCssWidth, MAX_RENDER_PIXEL_WIDTH)
  const rawDpr =
    Number.isFinite(devicePixelRatio) && devicePixelRatio > 0
      ? Math.min(devicePixelRatio, 2)
      : 1
  const dpr = Math.min(rawDpr, MAX_RENDER_PIXEL_WIDTH / width)
  return { width, dpr }
}

export interface PptxWorkerSession {
  /** 이 세션 동안 생성된 모든 PPTX 워커를 즉시 강제 종료한다. */
  terminateAll(): void
  /** 추적 중인 워커 수 (테스트 및 진단용) */
  readonly activeCount: number
  /** 세션 추적 등록을 해제한다. */
  release(): void
}

type WorkerConstructor = typeof Worker

const OTHER_WORKER_URL = /(?:pdf\.worker|xlsx\.worker)/iu

function isPptxModuleWorker(scriptURL: string | URL, options?: WorkerOptions): boolean {
  if (options?.type !== 'module') return false
  const href = typeof scriptURL === 'string' ? scriptURL : scriptURL.href
  return !OTHER_WORKER_URL.test(href)
}

interface InternalSession {
  workers: Set<Worker>
  terminated: boolean
}

const activeSessions = new Set<InternalSession>()
let currentSession: InternalSession | null = null
let originalWorker: WorkerConstructor | null = null

function installHook(): void {
  if (originalWorker || typeof globalThis.Worker !== 'function') return
  const NativeWorker = globalThis.Worker
  originalWorker = NativeWorker

  const TrackedWorker = new Proxy(NativeWorker, {
    construct(target, args: [string | URL, WorkerOptions?], newTarget) {
      const worker = Reflect.construct(target, args, newTarget) as Worker
      const session = currentSession
      if (session && isPptxModuleWorker(args[0], args[1])) {
        if (session.terminated) {
          worker.terminate()
        } else {
          session.workers.add(worker)
        }
      }
      return worker
    }
  })

  globalThis.Worker = TrackedWorker
}

function uninstallHookIfIdle(): void {
  if (activeSessions.size === 0 && originalWorker) {
    globalThis.Worker = originalWorker
    originalWorker = null
  }
}

/**
 * 새 PPTX 로드 세션을 시작한다.
 * 세션이 끝날 때(시간 초과·문서 전환·닫기·렌더 멈춤) terminateAll() 을 부르면
 * PptxPresentation.load() 완료 여부와 무관하게 생성된 워커를 즉시 강제 종료한다.
 */
export function createPptxWorkerSession(): PptxWorkerSession {
  installHook()
  const state: InternalSession = { workers: new Set(), terminated: false }
  activeSessions.add(state)
  currentSession = state

  return {
    get activeCount(): number {
      return state.workers.size
    },
    terminateAll(): void {
      state.terminated = true
      for (const worker of state.workers) {
        try {
          worker.terminate()
        } catch {
          /* 이미 종료됨 */
        }
      }
      state.workers.clear()
      if (currentSession === state) currentSession = null
    },
    release(): void {
      activeSessions.delete(state)
      if (currentSession === state) {
        currentSession = activeSessions.size > 0 ? [...activeSessions].at(-1) ?? null : null
      }
      uninstallHookIfIdle()
    }
  }
}
