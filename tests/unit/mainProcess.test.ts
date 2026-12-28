import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'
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

vi.mock('electron', () => {
  class FakeContents extends EventEmitter {
    send = vi.fn()
    forcefullyCrashRenderer = vi.fn()
    isDestroyed = (): boolean => false
    setZoomFactor = (): void => undefined
  }
  class FakeWindow extends EventEmitter {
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
  mocks.app = Object.assign(new EventEmitter(), {
    isPackaged: true,
    setName: () => undefined,
    setAppUserModelId: () => undefined,
    requestSingleInstanceLock: () => true,
    whenReady: () => Promise.resolve(),
    quit: () => undefined,
    exit: () => undefined
  })
  mocks.ipcMain = new EventEmitter()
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
