import appIconUrl from '../assets/app-icon.svg'
import AppMenu from './AppMenu'
import Icon from './Icon'

interface Props {
  /** 화면 읽기 프로그램에 알릴 지금 문서 */
  fileName?: string
  updateAvailable: boolean
  onUpdate: () => void
  /** 홈에는 큰 파일 열기 단추가 따로 있어 주지 않는다 */
  onOpen?: () => void
  /** 문서가 열려 있을 때만 제공 — 문서를 닫고 홈으로 */
  onClose?: () => void
  /** 지금 문서가 배율 조절을 지원하는가 */
  zoomable?: boolean
}

/** 제목줄 (앱 이름 · 업데이트 · 닫기 · 열기 · 메뉴). 오른쪽 끝의 창 단추는 Windows 가 그린다. */
export default function Toolbar({ fileName, updateAvailable, onUpdate, onOpen, onClose, zoomable = false }: Props) {
  return (
    <header className="toolbar" aria-label="애플리케이션 도구 모음">
      <div className="toolbar__brand">
        <img src={appIconUrl} width={26} height={26} alt="" draggable={false} />
        <span className="toolbar__title" translate="no">
          싹싹김치 한글뷰어
        </span>
      </div>
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {fileName && `현재 문서 ${fileName}`}
      </span>

      <div className="toolbar__actions" role="group" aria-label="문서 및 앱 작업">
        <button
          type="button"
          className={`btn ${updateAvailable ? 'btn--white' : 'btn--bare'}`}
          onClick={onUpdate}
          title="새 버전 확인"
        >
          <Icon name="retry" size={18} />
          {updateAvailable ? '새 버전 있음' : '업데이트'}
        </button>
        {onClose && (
          <button type="button" className="btn btn--bare" onClick={onClose} title="문서 닫기">
            닫기
          </button>
        )}
        {onOpen && (
          <button
            id="open-document-button"
            type="button"
            className="btn btn--primary"
            onClick={onOpen}
          >
            <Icon name="folder" size={18} />
            열기
          </button>
        )}
        <AppMenu zoomable={zoomable} />
      </div>
    </header>
  )
}
