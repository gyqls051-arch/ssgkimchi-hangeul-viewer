import { useCallback, useEffect, useState } from 'react'
import ConfirmDialog from './ConfirmDialog'

interface Props {
  /** 다른 대화상자를 먼저 닫는다 */
  onBeforeOpen: () => void
}

/** 설치본 창 닫기 확인. 광고 없이 취소를 기본 포커스로 둔다. */
export default function ExitDialog({ onBeforeOpen }: Props) {
  const [open, setOpen] = useState(false)

  useEffect(
    () =>
      window.api.onShowExitDialog(() => {
        onBeforeOpen()
        setOpen(true)
      }),
    [onBeforeOpen]
  )

  const cancelExit = useCallback(() => {
    window.api.cancelExit()
    setOpen(false)
  }, [])

  return (
    <ConfirmDialog
      open={open}
      title="싹싹김치 한글뷰어를 종료할까요?"
      description="열어 둔 문서는 변경하지 않으며 뷰어만 종료합니다."
      cancelLabel="계속 보기"
      confirmLabel="종료하기"
      onCancel={cancelExit}
      onConfirm={() => window.api.confirmExit()}
    />
  )
}
