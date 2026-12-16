import { useCallback, useMemo, useRef, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { capturePosition, scrollToPosition } from './useSavedView'

const MODIFIERS = ['Control', 'Shift', 'Alt', 'Meta']

interface PagePosition {
  /** 쪽 번호(1부터)로 이동한다 */
  jumpToPage: (page: number, behavior: ScrollBehavior) => void
  /** 쪽 크기를 바꾸는 상태 변경을 바로 적용하고, 보던 자리를 그대로 지킨다 */
  keepPosition: (update: () => void) => void
  /** 스크롤 영역에 거는 처리. 사용자가 직접 움직이면 이동하려던 쪽을 잊는다 */
  scrollerProps: {
    onWheelCapture: (event: { ctrlKey: boolean }) => void
    onPointerDownCapture: () => void
    onKeyDownCapture: (event: { key: string }) => void
  }
}

/**
 * 쪽 이동과, 쪽 크기가 바뀔 때의 자리 지키기.
 * 부드럽게 이동하는 중에 크기가 바뀌면 지나가던 쪽이 아니라 이동하려던 쪽으로 맞춘다.
 */
export function usePagePosition(
  scrollRef: RefObject<HTMLDivElement | null>,
  pageElement: (page: number) => HTMLElement | undefined,
  pageCount: number
): PagePosition {
  const target = useRef<number | null>(null)

  const jumpToPage = useCallback(
    (page: number, behavior: ScrollBehavior) => {
      target.current = page
      pageElement(page)?.scrollIntoView({ behavior, block: 'start' })
    },
    [pageElement]
  )

  const keepPosition = useCallback(
    (update: () => void) => {
      const scroller = scrollRef.current
      const position =
        target.current !== null
          ? { page: target.current, offset: 0 }
          : scroller && capturePosition(scroller, pageElement, pageCount)
      flushSync(update)
      const page = position && pageElement(position.page)
      if (scroller && page) scrollToPosition(scroller, page, position.offset)
    },
    [scrollRef, pageElement, pageCount]
  )

  const scrollerProps = useMemo(() => {
    const forget = (): void => {
      target.current = null
    }
    return {
      onWheelCapture: (event: { ctrlKey: boolean }) => {
        if (!event.ctrlKey) forget()
      },
      onPointerDownCapture: forget,
      // Ctrl+휠의 Ctrl 은 이동이 아니다
      onKeyDownCapture: (event: { key: string }) => {
        if (!MODIFIERS.includes(event.key)) forget()
      }
    }
  }, [])

  return { jumpToPage, keepPosition, scrollerProps }
}
