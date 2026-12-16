import { useRef } from 'react'
import Modal from './Modal'

interface Props {
  open: boolean
  title: string
  description: string
  cancelLabel: string
  confirmLabel: string
  onCancel: () => void
  onConfirm: () => void
}

/** 되돌리기 어려운 동작 확인. 기본 포커스는 항상 취소 쪽이다. */
export default function ConfirmDialog(props: Props) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  return (
    <Modal
      open={props.open}
      title={props.title}
      description={props.description}
      initialFocusRef={cancelRef}
      onClose={props.onCancel}
    >
      <div className="modal__actions">
        <button ref={cancelRef} type="button" className="btn btn--mid" onClick={props.onCancel}>
          {props.cancelLabel}
        </button>
        <button type="button" className="btn btn--primary btn--mid" onClick={props.onConfirm}>
          {props.confirmLabel}
        </button>
      </div>
    </Modal>
  )
}
