import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EventEmitter } from 'node:events'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const mocks = vi.hoisted(() => ({
  app: null as unknown as EventEmitter,
  ipcMain: null as unknown as EventEmitter,
  windows: [] as unknown[],
  openPath: vi.fn(async () => true),
  showMessageBox: vi.fn(async () => ({ response: 1 }))
}))

vi.mock('electron', async () => {
  // 이 함수는 맨 위로 옮겨져 실행되므로 정적 import 를 쓸 수 없다.
  const { EventEmitter: Emitter } = await import('node:events')
  class FakeContents extends Emitter {
    send = vi.fn()
    forcefullyCrashRenderer = vi.fn()
    isDestroyed = (): boolean => false
    setZoomFactor = (): void => undefined
  }
  class FakeWindow extends Emitter {
    webContents = new FakeContents()
    destroyed = false
    loadURL = vi.fn(async () => undefined)
    constructor() {
      super()
      mocks.windows.push(this)
    }
    static getAllWindows = (): unknown[] => mocks.windows
    isDestroyed = (): boolean => this.destroyed
    isMinimized = (): boolean => true
    restore = (): void => undefined
    focus = (): void => undefined
    setMenuBarVisibility = (): void => undefined
    destroy = (): void => {
      this.destroyed = true
    }
  }
  mocks.app = Object.assign(new Emitter(), {
    isPackaged: true,
    setName: () => undefined,
    setAppUserModelId: () => undefined,
    requestSingleInstanceLock: () => true,
    whenReady: () => Promise.resolve(),
    quit: () => undefined,
    exit: () => undefined
  })
  mocks.ipcMain = new Emitter()
  return {
    app: mocks.app,
    ipcMain: mocks.ipcMain,
    BrowserWindow: FakeWindow,
    dialog: { showMessageBox: mocks.showMessageBox },
    screen: { getAllDisplays: () => [] }
  }
})
vi.mock('../../src/main/security', () => ({
  applySecurity: () => undefined,
  disableSpellCheckDownloads: () => undefined
}))
vi.mock('../../src/main/menu', () => ({ buildMenu: () => undefined, runMenuItem: () => undefined }))
vi.mock('../../src/main/ipc', () => ({
  cancelActiveOpen: () => undefined,
  openPath: mocks.openPath,
  registerIpc: () => undefined,
  resetRendererCancels: () => undefined
}))
vi.mock('../../src/main/store', () => ({
  flushStore: async () => undefined,
  getWindowState: async () => ({ width: 1200, height: 820 }),
  saveWindowStateSync: () => undefined
}))
vi.mock('../../src/main/appProtocol', () => ({
  APP_INDEX_URL: 'app://bundle/index.html',
  registerAppProtocolHandler: () => undefined,
  registerAppProtocolScheme: () => undefined
}))
vi.mock('../../src/main/rendererTrust', () => ({
  allowDevRenderer: () => undefined,
  isTrustedIpcEvent: () => true
}))
vi.mock('../../src/main/updateManager', () => ({
  UpdateManager: class {
    initialize = async (): Promise<void> => undefined
    checkAtStart = async (): Promise<void> => undefined
    broadcastCurrent = (): void => undefined
    dispose = (): void => undefined
  },
  registerUpdateIpc: () => undefined
}))

interface FakeWindow extends EventEmitter {
  destroyed: boolean
  webContents: EventEmitter & {
    send: ReturnType<typeof vi.fn>
    forcefullyCrashRenderer: ReturnType<typeof vi.fn>
  }
  loadURL: ReturnType<typeof vi.fn>
}

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))
delete process.env['SSGKIMCHI_SKIP_EXIT_CONFIRM']
await import('../../src/main/index')
await settle()
const win = mocks.windows[0] as FakeWindow

/** 창 닫기 단추. 앱이 막았는지 돌려준다. */
const pressClose = (): boolean => {
  const event = { preventDefault: vi.fn() }
  win.emit('close', event)
  return event.preventDefault.mock.calls.length > 0
}

beforeEach(() => {
  win.emit('responsive')
  win.webContents.emit('did-start-loading')
  mocks.ipcMain.emit('renderer-ready', {})
  win.webContents.send.mockClear()
  win.loadURL.mockClear()
  mocks.openPath.mockClear()
})

describe('앱을 켜 둔 채 다시 실행해 연 파일', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ssgkimchi-argv-'))
  afterAll(() => rm(dir, { recursive: true, force: true }))

  it('상대 경로는 다시 실행한 쪽의 폴더에서 찾는다', () => {
    writeFileSync(join(dir, '보고서.hwp'), 'x')
    mocks.app.emit('second-instance', {}, ['viewer.exe', '보고서.hwp'], dir)
    expect(mocks.openPath).toHaveBeenCalledTimes(1)
    expect(mocks.openPath).toHaveBeenLastCalledWith(win, join(dir, '보고서.hwp'))
  })
})

describe('문서를 처리하느라 멈춘 화면', () => {
  it('평소에는 닫기 전에 화면에서 확인한다', () => {
    expect(pressClose()).toBe(true)
    expect(win.webContents.send).toHaveBeenCalledWith('show-exit-dialog')
  })

  it('다시 로드를 고르면 응답하지 않는 화면 프로세스를 끝내고 새로 연다', async () => {
    vi.useFakeTimers()
    win.emit('unresponsive')
    vi.advanceTimersByTime(3_000)
    vi.useRealTimers()
    await settle()
    expect(win.webContents.forcefullyCrashRenderer).toHaveBeenCalledTimes(1)
    win.webContents.emit('render-process-gone', {}, { reason: 'killed', exitCode: 1 })
    await settle()
    expect(win.loadURL).toHaveBeenCalledTimes(1)
  })

  it('확인 창을 띄울 수 없으므로 닫기를 누르면 바로 닫는다', async () => {
    win.emit('unresponsive')
    pressClose()
    await settle()
    expect(win.destroyed).toBe(true)
  })
})
