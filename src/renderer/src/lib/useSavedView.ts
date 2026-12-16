import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import type { DocView } from '../../../preload/api'
import type { DocInput } from '../viewers/types'

const SAVE_DELAY_MS = 300
/** 쪽 크기가 이만큼 바뀌지 않으면 되돌리기가 끝난 것으로 본다 */
const SETTLED_MS = 1_000
const USER_INPUT = ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const

interface Options {
  doc: DocInput
  scrollRef: RefObject<HTMLDivElement | null>
  /** 쪽 번호(1부터)의 자리. 없는 쪽이면 undefined */
  pageElement: (page: number) => HTMLElement | undefined
  pageCount: number
  /** 기준 쪽 크기를 알아 배율이 정해졌는지 */
  ready: boolean
  scale: number
  fitWidth: boolean
}

/** 화면 위 가장자리에 걸린 쪽과 그 쪽에서 지나간 비율 */
export function capturePosition(
  scroller: HTMLElement,
  pageElement: Options['pageElement'],
  pageCount: number
): Pick<DocView, 'page' | 'offset'> | null {
  const top = scroller.getBoundingClientRect().top
  // 아래쪽 끝이 화면 위 가장자리보다 아래에 있는 첫 쪽. 쪽은 위에서 아래로 놓이므로 반씩 좁힌다.
  let low = 1
  let high = pageCount
  while (low < high) {
    const middle = (low + high) >> 1
    const element = pageElement(middle)
    if (!element) return null
    if (element.getBoundingClientRect().bottom > top + 1) high = middle
    else low = middle + 1
  }
  const rect = pageElement(low)?.getBoundingClientRect()
  if (!rect || rect.height <= 0) return null
  return { page: low, offset: Math.min(1, Math.max(0, (top - rect.top) / rect.height)) }
}

/** 쪽의 주어진 비율 자리가 화면 위 가장자리에 오게 한다 */
export function scrollToPosition(scroller: HTMLElement, page: HTMLElement, offset: number): void {
  const rect = page.getBoundingClientRect()
  scroller.scrollTop += rect.top - scroller.getBoundingClientRect().top + offset * rect.height
}

/**
 * 쪽이 있는 문서의 위치·배율을 기억하고, 다시 열었을 때 그 자리로 돌아간다.
 * 쪽은 그려지면서 크기가 바뀌므로 크기가 안정될 때까지 같은 자리를 다시 맞추고,
 * 그 사이 사용자가 움직이면 곧바로 손을 뗀다. 되돌리기가 끝나기 전에는 저장하지 않는다.
 */
export function useSavedView(options: Options): void {
  const { doc, scrollRef, pageElement, pageCount, ready, scale, fitWidth } = options
  const restored = useRef(false)
  const latest = useRef<DocView | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const zoom = useRef({ scale, fitWidth })

  const flush = useCallback(() => {
    window.clearTimeout(timer.current)
    if (!latest.current || doc.seq === undefined) return
    window.api.saveView(doc.seq, latest.current)
    latest.current = null
  }, [doc])

  const record = useCallback(() => {
    const scroller = scrollRef.current
    if (!restored.current || !scroller || doc.seq === undefined) return
    const position = capturePosition(scroller, pageElement, pageCount)
    if (!position) return
    latest.current = { ...position, ...zoom.current }
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, SAVE_DELAY_MS)
  }, [doc, scrollRef, pageElement, pageCount, flush])

  useLayoutEffect(() => {
    zoom.current = { scale, fitWidth }
    if (ready) record()
  }, [ready, scale, fitWidth, record])

  useEffect(() => {
    const scroller = scrollRef.current
    const content = scroller?.firstElementChild
    if (!ready || !scroller || !content) return

    const target = doc.view
    let settle: number | undefined
    const finish = (): void => {
      window.clearTimeout(settle)
      for (const type of USER_INPUT) window.removeEventListener(type, finish, true)
      restored.current = true
    }
    const restore = (): void => {
      if (restored.current) return
      const element = target && pageElement(Math.min(target.page, pageCount))
      if (element) scrollToPosition(scroller, element, target.page <= pageCount ? target.offset : 0)
      window.clearTimeout(settle)
      settle = window.setTimeout(finish, SETTLED_MS)
    }

    if (target && !restored.current) {
      for (const type of USER_INPUT) window.addEventListener(type, finish, { capture: true, passive: true })
      restore()
    } else {
      restored.current = true
    }

    const resized = new ResizeObserver(() => (restored.current ? record() : restore()))
    resized.observe(content)
    let frame: number | undefined
    const onScroll = (): void => {
      frame ??= requestAnimationFrame(() => {
        frame = undefined
        record()
      })
    }
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.clearTimeout(settle)
      if (frame !== undefined) cancelAnimationFrame(frame)
      for (const type of USER_INPUT) window.removeEventListener(type, finish, true)
      resized.disconnect()
      scroller.removeEventListener('scroll', onScroll)
    }
  }, [doc, ready, pageCount, pageElement, scrollRef, record])

  // 닫기·새 문서·창 닫기·종료 확인 앞에서는 기다리지 않고 저장한다.
  useEffect(() => {
    const leave = (): void => {
      record()
      flush()
    }
    window.addEventListener('pagehide', leave)
    const offExit = window.api.onShowExitDialog(leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      offExit()
      flush()
    }
  }, [record, flush])
}
