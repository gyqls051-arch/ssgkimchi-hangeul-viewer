import type { BrowserWindow } from 'electron'

export interface WindowShowOptions {
  maximized: boolean
  offscreen: boolean
}

/**
 * 숨긴 창은 ready-to-show 뒤에 최대화·표시한다.
 * 숨긴 창에 미리 maximize() 를 부르면 Windows 가 내용이 준비되기 전에 창을 보여 줄 수 있다.
 */
export function scheduleWindowShow(win: BrowserWindow, options: WindowShowOptions): void {
  win.once('ready-to-show', () => {
    if (win.isDestroyed()) return
    if (options.maximized && !options.offscreen) win.maximize()
    if (options.offscreen) win.showInactive()
    else win.show()
  })
}
