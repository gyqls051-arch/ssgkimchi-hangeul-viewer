import { afterEach, describe, expect, it, vi } from 'vitest'

type Listener = (...args: never[]) => void
const mocks = vi.hoisted(() => ({ onContents: undefined as Listener | undefined }))
vi.mock('electron', () => ({
  app: { on: (_name: string, listener: Listener) => (mocks.onContents = listener) },
  session: {
    defaultSession: {
      webRequest: { onHeadersReceived: () => undefined },
      setPermissionRequestHandler: () => undefined,
      setPermissionCheckHandler: () => undefined,
      on: () => undefined
    }
  }
}))
const { applySecurity } = await import('../../src/main/security')
const { allowDevRenderer, isTrustedIpcEvent, isTrustedRendererUrl } = await import(
  '../../src/main/rendererTrust'
)

const APP = 'app://bundle/index.html'
const DEV = 'http://localhost:5173/'
afterEach(() => allowDevRenderer(true, undefined))

describe('렌더러 신뢰 판정', () => {
  it('설치본은 개발 URL 이 설정돼 있어도 app:// 진입 문서만 믿는다', () => {
    allowDevRenderer(true, DEV)
    expect(isTrustedRendererUrl(DEV)).toBe(false)
    expect(isTrustedRendererUrl(APP)).toBe(true)
    for (const url of [`${APP}?x=1`, `${APP}#x`, 'app://bundle/other.html', 'app://other/index.html', '']) {
      expect(isTrustedRendererUrl(url)).toBe(false)
    }
  })

  it('개발 실행에서만 Vite 진입 URL 을 더한다', () => {
    allowDevRenderer(false, DEV)
    expect(isTrustedRendererUrl(DEV)).toBe(true)
    expect(isTrustedRendererUrl(`${DEV}other`)).toBe(false)
  })

  it('보낸 프레임이 없거나 다른 프레임이면 IPC 를 거부한다', () => {
    const frame = { detached: false, parent: null, url: APP } as Record<string, unknown>
    frame['top'] = frame
    const webContents = { isDestroyed: () => false, mainFrame: frame, getURL: () => APP }
    const win = { isDestroyed: () => false, webContents }
    const trusted = (senderFrame: unknown): boolean =>
      isTrustedIpcEvent({ sender: webContents, senderFrame } as never, () => win as never)
    expect(trusted(frame)).toBe(true)
    expect(trusted(null)).toBe(false)
    expect(trusted(undefined)).toBe(false)
    expect(trusted({ ...frame })).toBe(false)
  })
})

describe('will-frame-navigate (Electron 45: 첫 인자가 상세 정보)', () => {
  applySecurity(false)
  const listeners = new Map<string, Listener>()
  ;(mocks.onContents as unknown as (event: unknown, contents: unknown) => void)(null, {
    setWindowOpenHandler: () => undefined,
    on: (name: string, listener: Listener) => listeners.set(name, listener)
  })
  const blocked = (url: string, isMainFrame: boolean): boolean => {
    const preventDefault = vi.fn()
    const listener = listeners.get('will-frame-navigate') as unknown as (details: unknown) => void
    listener({ url, isMainFrame, preventDefault })
    return preventDefault.mock.calls.length > 0
  }

  it('본창의 앱 문서만 통과시킨다', () => {
    expect(blocked(APP, true)).toBe(false)
    expect(blocked(APP, false)).toBe(true)
    expect(blocked('https://example.com/', true)).toBe(true)
  })
})
