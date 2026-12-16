import { useEffect, type RefObject } from 'react'

/**
 * Ctrl+휠 확대. 브라우저 확대를 막으려면 passive 가 아닌 리스너가 필요해 onWheel 대신 직접 건다.
 * 스크롤 영역은 문서를 다 읽은 뒤에야 생기고 다른 문서를 읽는 동안 사라진다.
 * mounted 가 바뀔 때마다 이전 것을 떼고 새로 걸어, 늘 지금 영역에 하나만 걸려 있게 한다.
 */
export function useCtrlWheelZoom(
  scrollRef: RefObject<HTMLElement | null>,
  mounted: boolean,
  zoomBy: (factor: number) => void
): void {
  useEffect(() => {
    const scroller = scrollRef.current
    if (!mounted || !scroller) return
    const onWheel = (event: WheelEvent): void => {
      if (!event.ctrlKey) return
      event.preventDefault()
      if (event.deltaY !== 0) zoomBy(event.deltaY < 0 ? 1.1 : 1 / 1.1)
    }
    scroller.addEventListener('wheel', onWheel, { passive: false })
    return () => scroller.removeEventListener('wheel', onWheel)
  }, [scrollRef, mounted, zoomBy])
}
