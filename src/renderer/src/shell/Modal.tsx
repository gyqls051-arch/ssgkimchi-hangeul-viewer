import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react'
import Character from './Character'
import Icon from './Icon'

interface Props {
  open: boolean
  title: string
  description?: string
  /** 되돌릴 수 없는 처리 중에는 Esc·바깥 클릭으로 닫히지 않게 한다 */
  locked?: boolean
  panelClassName?: string
  /** 캐릭터가 있는 큰 머리를 쓴다. 제목 위의 작은 글자를 준다. 닫기 단추가 머리에 들어간다 */
  eyebrow?: string
  /** 열릴 때 포커스를 받을 안전한(아무 일도 일으키지 않는) 버튼 */
  initialFocusRef: RefObject<HTMLButtonElement | null>
  onClose: () => void
  children: ReactNode
}

/** 모든 대화상자의 공통 틀: native <dialog> 모달 + 포커스 진입·복귀 */
export default function Modal({
  open,
  title,
  description,
  locked = false,
  panelClassName = '',
  eyebrow,
  initialFocusRef,
  onClose,
  children
}: Props) {
  const id = useId()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || !open) return
    const active = document.activeElement
    previousFocusRef.current = active instanceof HTMLElement ? active : null
    if (!dialog.open) dialog.showModal()
    const frame = requestAnimationFrame(() => initialFocusRef.current?.focus())
    return () => {
      cancelAnimationFrame(frame)
      if (dialog.open) dialog.close()
      const previous = previousFocusRef.current
      // 다른 대화상자로 바로 넘어가는 중이면 그쪽 포커스를 뺏지 않는다.
      requestAnimationFrame(() => {
        if (document.querySelector('dialog[open]')) return
        if (previous?.isConnected) previous.focus()
        else document.querySelector<HTMLButtonElement>('#open-document-button')?.focus()
      })
    }
  }, [open, initialFocusRef])

  const heading = (
    <h2 id={`${id}-title`} className="modal__title">
      {title}
    </h2>
  )

  return (
    <dialog
      ref={dialogRef}
      className="modal"
      aria-labelledby={`${id}-title`}
      aria-describedby={description ? `${id}-description` : undefined}
      onCancel={(event) => {
        event.preventDefault()
        if (!locked) onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !locked) onClose()
      }}
    >
      <div className={`modal__panel ${panelClassName}`}>
        {eyebrow ? (
          <div className="modal__hero">
            <p className="modal__eyebrow">{eyebrow}</p>
            {heading}
            <Character className="modal__character" />
            <button
              ref={initialFocusRef}
              type="button"
              className="iconbtn iconbtn--plain modal__close"
              aria-label="닫기"
              title="닫기"
              disabled={locked}
              onClick={onClose}
            >
              <Icon name="close" size={18} />
            </button>
          </div>
        ) : (
          heading
        )}
        <div className="modal__body">
          {description && (
            <p id={`${id}-description`} className="modal__description">
              {description}
            </p>
          )}
          {children}
        </div>
      </div>
    </dialog>
  )
}
