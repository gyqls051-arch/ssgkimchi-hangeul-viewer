import { useEffect, useRef, useState } from 'react'
import { FONT_SOURCE_URL, type LegalDocumentId } from '../../../preload/api'
import Modal from './Modal'

const DOCUMENTS: Array<{ id: LegalDocumentId; label: string }> = [
  { id: 'license', label: '이용 조건' },
  { id: 'notices', label: '오픈소스 고지' },
  { id: 'fonts', label: '글꼴 라이선스' },
  { id: 'ui-font', label: '화면 글꼴 라이선스' },
  { id: 'privacy', label: '개인정보' },
  { id: 'sbom', label: '구성요소 목록' }
]

interface Props {
  open: boolean
  version?: string
  onClose: () => void
}

/** 프로그램 정보 + 설치본에 들어 있는 라이선스·고지 원문 열람 */
export default function InfoDialog({ open, version, onClose }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const [selected, setSelected] = useState<LegalDocumentId>('license')
  const [text, setText] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [revealFailed, setRevealFailed] = useState(false)

  useEffect(() => {
    if (!open) return
    let active = true
    setText(null)
    setFailed(false)
    window.api
      .readLegalDocument(selected)
      .catch(() => null)
      .then((value) => {
        if (!active) return
        setText(value)
        setFailed(value === null)
      })
    return () => {
      active = false
    }
  }, [open, selected])

  return (
    <Modal
      open={open}
      title="프로그램 정보 · 라이선스"
      eyebrow={`싹싹김치 한글뷰어 ${version ?? ''}`}
      description={`무료 프로그램입니다. 한글과컴퓨터, Microsoft, Adobe와 제휴 관계가 없습니다.`}
      panelClassName="info-dialog"
      initialFocusRef={closeRef}
      onClose={onClose}
    >
      <div className="info-dialog__tabs" role="group" aria-label="문서 선택">
        {DOCUMENTS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className="textbtn"
            aria-pressed={id === selected}
            onClick={() => setSelected(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        key={selected}
        className="info-dialog__document"
        role="region"
        aria-label={DOCUMENTS.find(({ id }) => id === selected)?.label}
        aria-busy={text === null && !failed}
        tabIndex={0}
      >
        {failed
          ? '설치 폴더에서 이 문서를 찾지 못했습니다. 공식 배포 페이지에서 설치 파일을 받아 다시 설치해 주세요.'
          : (text ?? '문서를 불러오는 중…')}
      </div>
      {revealFailed && (
        <p className="modal__description" role="alert">
          Chromium 고지 파일(LICENSES.chromium.html)을 설치 폴더에서 찾지 못했습니다. 다시 설치하면 복구됩니다.
        </p>
      )}
      <div className="modal__actions">
        {selected === 'fonts' && (
          <button
            type="button"
            className="btn"
            onClick={() => void window.api.openExternal(FONT_SOURCE_URL)}
          >
            글꼴 소스 내려받기
          </button>
        )}
        <button
          type="button"
          className="btn"
          onClick={() => {
            window.api.revealChromiumNotices().then(
              (ok) => setRevealFailed(!ok),
              () => setRevealFailed(true)
            )
          }}
        >
          Chromium 고지 파일 위치 열기
        </button>
      </div>
    </Modal>
  )
}
