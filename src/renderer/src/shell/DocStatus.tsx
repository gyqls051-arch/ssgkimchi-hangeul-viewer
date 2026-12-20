import { createContext, useContext } from 'react'
import Character from './Character'

/** 화면에 보일 실패 설명. detail 은 접힌 영역에만 나온다. */
export interface DocProblem {
  title: string
  cause: string
  fix: string
  detail?: string
  /** 같은 파일을 다시 읽어도 결과가 바뀌지 않는 실패면 false. 다시 시도 단추를 숨긴다. */
  retry?: boolean
  /** 고장이 아니라 미리보기가 없는 형식. 다시 시도 대신 기본 프로그램으로 열기를 준다(넘길 수 있을 때만). */
  previewOff?: 'default-app' | 'guide-only'
}

interface DocActions {
  retry: () => void
  openOther: () => void
  openInDefaultApp: () => void
  close: () => void
}

const noop = (): void => undefined
export const DocActionsContext = createContext<DocActions>({
  retry: noop,
  openOther: noop,
  openInDefaultApp: noop,
  close: noop
})

const MAX_DETAIL_CHARS = 300
const MAX_SOURCE_CHARS = 4_000

// 경로의 시작: file:// · \\host(및 \\?\) · //host/ · C:\ · C:/ (https:// 의 s:/ 는 제외)
const PATH_START = String.raw`(?:file:\/\/|\\{2,}[^\s\\]|(?<![:/])\/\/[^\s/]+\/|[a-z]:\\|(?<![a-z])[a-z]:\/)`
// 큰따옴표로 감싼 경로는 닫는 따옴표까지, 이름에 들어갈 수 있는 작은따옴표는 그 줄의 마지막 것까지 가린다.
// 감싸지 않은 경로는 공백 때문에 끝을 알 수 없으므로 줄 끝까지 가린다.
const LOCAL_PATH = new RegExp(
  String.raw`(")${PATH_START}[^"\r\n]*"|(['\x60])${PATH_START}[^\r\n]*\2|${PATH_START}[^\r\n]*`,
  'giu'
)

/** 접힌 기술 정보에 넣을 오류 원문. 로컬 경로를 가리고 짧게 자른다(문서에서 온 글자가 섞일 수 있다). */
export function technicalDetail(error: unknown): string {
  const text = (error instanceof Error ? error.message : String(error ?? ''))
    .slice(0, MAX_SOURCE_CHARS)
    .replace(LOCAL_PATH, (_match, double: string | undefined, single: string | undefined) => {
      const quote = double ?? single ?? ''
      return `${quote}(로컬 경로)${quote}`
    })
    .replace(/\s+/gu, ' ')
    .trim()
  return text.length > MAX_DETAIL_CHARS ? `${text.slice(0, MAX_DETAIL_CHARS)}…` : text
}

/** 형식별 뷰어가 문서를 해석하지 못했을 때의 공통 설명 */
export function parseProblem(kind: string, error: unknown): DocProblem {
  return {
    title: `${kind} 문서를 열지 못했습니다`,
    cause: '파일이 손상되었거나, 암호가 걸려 있거나, 이 뷰어가 아직 읽지 못하는 방식으로 저장된 문서일 수 있습니다.',
    fix: '문서를 만든 프로그램에서 열리는지 확인하고, 새 이름으로 다시 저장한 파일을 열어 보세요.',
    detail: technicalDetail(error)
  }
}

/** 문서 자리에 뜨는 안내의 그림 */
export const StatusArt = () => (
  <div className="doc-status__art">
    <Character className="doc-status__character" />
  </div>
)

/** 실패 화면: 무엇이·왜·다음 행동 + 다시 시도 + 접이식 기술 정보 */
export function DocError({ problem, className = '' }: { problem: DocProblem; className?: string }) {
  const { retry, openOther, openInDefaultApp } = useContext(DocActionsContext)
  return (
    <div className={`doc-status doc-status--error ${className}`} role="alert" aria-atomic="true">
      <StatusArt />
      <h2 className="doc-status__title">{problem.title}</h2>
      <p className="doc-status__text">{problem.cause}</p>
      <p className="doc-status__text">{problem.fix}</p>
      <div className="doc-status__actions">
        {!problem.previewOff && problem.retry !== false && (
          <button type="button" className="btn btn--mid" onClick={retry}>
            다시 시도
          </button>
        )}
        {problem.previewOff === 'default-app' && (
          <button type="button" className="btn btn--primary btn--mid" onClick={openInDefaultApp}>
            기본 프로그램으로 열기
          </button>
        )}
        <button
          type="button"
          className={`btn btn--mid${problem.previewOff === 'default-app' ? '' : ' btn--primary'}`}
          onClick={openOther}
        >
          다른 파일 열기
        </button>
      </div>
      {problem.detail && (
        <details className="doc-status__detail">
          <summary>기술 정보</summary>
          <pre>{problem.detail}</pre>
        </details>
      )}
    </div>
  )
}

/** 불러오는 중 화면. 진행률을 알 수 없는 작업이라 무한 표시와 취소만 둔다. */
export function DocLoading({
  text,
  className = '',
  onCancel
}: {
  text: string
  className?: string
  onCancel?: () => void
}) {
  const { close } = useContext(DocActionsContext)
  return (
    <div className={`doc-status doc-status--loading ${className}`}>
      <StatusArt />
      <span className="spinner" aria-hidden="true" />
      <p className="doc-status__text" role="status">
        {text}
      </p>
      <button type="button" className="textbtn" onClick={onCancel ?? close}>
        열기 취소
      </button>
    </div>
  )
}
