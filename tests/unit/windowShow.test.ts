import { describe, expect, it } from 'vitest'
import type { BrowserWindow } from 'electron'
import { scheduleWindowShow } from '../../src/main/windowShow'

function fakeWindow() {
  const handlers = new Map<string, () => void>()
  const calls: string[] = []
  let destroyed = false
  const win = {
    isDestroyed: () => destroyed,
    once: (event: 'ready-to-show', listener: () => void) => {
      handlers.set(event, listener)
    },
    maximize: () => calls.push('maximize'),
    show: () => calls.push('show'),
    showInactive: () => calls.push('showInactive')
  } as unknown as BrowserWindow
  return {
    win,
    calls,
    destroy: () => {
      destroyed = true
    },
    emit: (event: string) => handlers.get(event)?.()
  }
}

describe('scheduleWindowShow', () => {
  it('maximizes only after ready-to-show and before showing', () => {
    const f = fakeWindow()
    scheduleWindowShow(f.win, { maximized: true, offscreen: false })
    expect(f.calls).toEqual([])
    f.emit('ready-to-show')
    expect(f.calls).toEqual(['maximize', 'show'])
  })

  it('does not maximize offscreen test windows', () => {
    const f = fakeWindow()
    scheduleWindowShow(f.win, { maximized: true, offscreen: true })
    f.emit('ready-to-show')
    expect(f.calls).toEqual(['showInactive'])
  })

  it('does nothing when the window was destroyed before ready-to-show', () => {
    const f = fakeWindow()
    scheduleWindowShow(f.win, { maximized: true, offscreen: false })
    f.destroy()
    f.emit('ready-to-show')
    expect(f.calls).toEqual([])
  })
})
