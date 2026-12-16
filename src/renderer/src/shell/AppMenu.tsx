import { Fragment, useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { APP_MENU, type AppMenuItem } from '../../../shared/appMenu'
import Icon from './Icon'

/** 종료는 맨 아래에 따로 둔다. */
const SECTIONS: AppMenuItem[][] = (() => {
  const sections = APP_MENU.flatMap((menu) => menu.sections)
  const quit = sections.filter((section) => section[0].id === 'quit')
  return [...sections.filter((section) => section[0].id !== 'quit'), ...quit]
})()

/** 제목줄의 메뉴 단추. 예전 메뉴 막대의 항목이 모두 여기에 있다. F10 으로도 연다. */
export default function AppMenu({ zoomable = false }: { zoomable?: boolean }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const originRef = useRef<Element | null>(null)

  const items = (): HTMLButtonElement[] => [
    ...(rootRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])
  ]
  /** 닫고 열기 전 자리로 초점을 돌린다. 돌아갈 자리가 없으면 메뉴 단추로 간다. */
  const close = useCallback(() => {
    setOpen(false)
    const origin = originRef.current
    if (origin instanceof HTMLElement && origin !== document.body) {
      origin.focus()
      if (document.activeElement === origin) return
    }
    buttonRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'F10' || event.shiftKey || document.querySelector('dialog[open]')) return
      event.preventDefault()
      if (open) close()
      else setOpen(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, close])

  useEffect(() => {
    if (!open) return
    if (!rootRef.current?.querySelector('[role="menu"]')?.contains(document.activeElement)) {
      originRef.current = document.activeElement
    }
    items()[0]?.focus()
    const dismiss = (event: Event): void => {
      if (!(event.target instanceof Node) || !rootRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss, true)
    window.addEventListener('blur', close)
    return () => {
      document.removeEventListener('pointerdown', dismiss, true)
      window.removeEventListener('blur', close)
    }
  }, [open, close])

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Tab') setOpen(false)
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
      return
    }
    const all = items()
    const now = all.indexOf(document.activeElement as HTMLButtonElement)
    const next = {
      ArrowDown: (now + 1) % all.length,
      ArrowUp: (now - 1 + all.length) % all.length,
      Home: 0,
      End: all.length - 1
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    all[next]?.focus()
  }

  return (
    <div className="appmenu" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="iconbtn iconbtn--plain"
        aria-label="메뉴"
        title="메뉴 (F10)"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="more" />
      </button>
      {open && (
        <div className="appmenu__list" role="menu" aria-label="메뉴" onKeyDown={onKeyDown}>
          {SECTIONS.map((section, index) => (
            <Fragment key={section[0].id}>
              {index > 0 && <div className="appmenu__line" role="separator" />}
              {section.map(({ id, label, keys }) => {
                const unavailable = !zoomable && (id === 'resetZoom' || id === 'zoomIn' || id === 'zoomOut')
                return (
                  <button
                    key={id}
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    className="appmenu__item"
                    aria-disabled={unavailable || undefined}
                    onClick={() => {
                      if (unavailable) return
                      close()
                      window.api.runMenuItem(id)
                    }}
                  >
                    <span>{label}</span>
                    {keys && <kbd>{keys}</kbd>}
                  </button>
                )
              })}
            </Fragment>
          ))}
        </div>
      )}
    </div>
  )
}
