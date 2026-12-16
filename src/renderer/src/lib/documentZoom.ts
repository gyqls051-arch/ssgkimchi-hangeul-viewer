import { useEffect } from 'react'
import type { DocumentZoomCommand } from '../../../preload/api'

/** 같은 창 안에서 Ctrl 단축키가 뷰어로 보내는 문서 배율 명령. */
const LOCAL_COMMAND_EVENT = 'ssgkimchi:document-zoom'

/** Ctrl/Cmd+확대축소 키를 문서 배율 명령으로 바꾼다. 본래키와 텐키를 모두 받는다. */
export function commandFromKey(event: KeyboardEvent): DocumentZoomCommand | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null
  const key = event.key.toLowerCase()
  if (event.code === 'NumpadAdd' || key === '+' || key === '=') return 'in'
  if (event.code === 'NumpadSubtract' || key === '-') return 'out'
  if (event.code === 'Numpad0' || key === '0') return 'reset'
  return null
}

export function dispatchDocumentZoom(command: DocumentZoomCommand): void {
  window.dispatchEvent(new CustomEvent<DocumentZoomCommand>(LOCAL_COMMAND_EVENT, { detail: command }))
}

interface ZoomCommands {
  zoomIn: () => void
  zoomOut: () => void
  resetZoom: () => void
}

/** 메뉴에서 온 명령과 창 안의 Ctrl 단축키를 뷰어의 배율 동작에 연결한다. */
export function useDocumentZoomCommands(enabled: boolean, commands: ZoomCommands): void {
  const { zoomIn, zoomOut, resetZoom } = commands
  useEffect(() => {
    if (!enabled) return
    const run = (command: DocumentZoomCommand): void => {
      if (command === 'in') zoomIn()
      else if (command === 'out') zoomOut()
      else resetZoom()
    }
    const local = (event: Event): void => {
      const command = (event as CustomEvent<DocumentZoomCommand>).detail
      if (command === 'in' || command === 'out' || command === 'reset') run(command)
    }
    const off = window.api.onDocumentZoom(run)
    window.addEventListener(LOCAL_COMMAND_EVENT, local)
    return () => {
      off()
      window.removeEventListener(LOCAL_COMMAND_EVENT, local)
    }
  }, [enabled, zoomIn, zoomOut, resetZoom])
}
