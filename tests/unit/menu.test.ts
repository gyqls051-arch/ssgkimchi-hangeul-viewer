import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserWindow, MenuItemConstructorOptions } from 'electron'

const mocks = vi.hoisted(() => ({
  template: [] as unknown[],
  quit: vi.fn()
}))
vi.mock('electron', () => ({
  app: { isPackaged: true, quit: mocks.quit },
  Menu: {
    buildFromTemplate: (template: unknown[]) => (mocks.template = template),
    setApplicationMenu: () => undefined
  }
}))
vi.mock('../../src/main/ipc', () => ({ confirmAndOpenExternal: vi.fn(), openViaDialog: vi.fn() }))
const { buildMenu } = await import('../../src/main/menu')

const send = vi.fn()
const setZoomFactor = vi.fn()
const check = vi.fn(async () => undefined)
const win = {
  isDestroyed: () => false,
  close: vi.fn(),
  webContents: { isDestroyed: () => false, send, setZoomFactor }
}

function item(menu: string, match: (entry: MenuItemConstructorOptions) => boolean) {
  const top = (mocks.template as MenuItemConstructorOptions[]).find(({ label }) => label === menu)!
  return (top.submenu as MenuItemConstructorOptions[]).find(match)!
}
const press = (entry: MenuItemConstructorOptions): void => (entry.click as unknown as () => void)()

describe('메뉴', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    buildMenu(() => win as unknown as BrowserWindow, { checkForUpdates: check } as never)
  })

  it('종료는 role 이 아니라 창 닫기 요청을 보낸다', () => {
    const quit = item('파일', ({ label }) => label === '종료')
    expect(quit.role).toBeUndefined()
    press(quit)
    expect(win.close).toHaveBeenCalledOnce()
    expect(mocks.quit).not.toHaveBeenCalled()
  })


  it.each([
    ['resetZoom', 'reset'],
    ['zoomIn', 'in'],
    ['zoomOut', 'out']
  ])('%s 는 Chromium role 이 아니라 문서 배율 명령을 보낸다', (id, command) => {
    const zoom = item('보기', (entry) => entry.id === id)
    expect(zoom.role).toBeUndefined()
    press(zoom)
    expect(setZoomFactor).toHaveBeenCalledWith(1)
    expect(send).toHaveBeenLastCalledWith('menu:document-zoom', command)
  })

  it('알림 설정은 창만 열고, 업데이트 확인은 창을 연 뒤 확인한다', () => {
    press(item('도움말', ({ label }) => label === '새 버전 알림 설정…'))
    expect(send).toHaveBeenLastCalledWith('show-update-dialog')
    expect(check).not.toHaveBeenCalled()
    press(item('도움말', ({ label }) => label === '업데이트 확인…'))
    expect(send).toHaveBeenCalledTimes(2)
    expect(check).toHaveBeenCalledOnce()
  })
})
