import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = (event: unknown, ...args: unknown[]) => unknown
const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
  resolveRecentId: vi.fn(),
  readDoc: vi.fn(),
  saveRecentView: vi.fn(async () => undefined),
  removeRecent: vi.fn(async () => undefined),
  openPath: vi.fn(async () => ''),
  openExternal: vi.fn(async () => undefined)
}))
vi.mock('electron', () => {
  const register = (channel: string, handler: Handler): void => {
    mocks.handlers.set(channel, handler)
  }
  return { BrowserWindow: {}, dialog: {}, shell: { openPath: mocks.openPath, openExternal: mocks.openExternal }, app: {}, ipcMain: { handle: register, on: register } }
})
vi.mock('../../src/main/store', () => ({
  addRecent: () => Promise.resolve(),
  getRecentView: async () => undefined,
  removeRecent: mocks.removeRecent,
  saveRecentView: mocks.saveRecentView,
  clearRecent: vi.fn(),
  listRecentItems: vi.fn(),
  resolveRecentId: mocks.resolveRecentId
}))
vi.mock('../../src/main/fileService', () => ({ readDoc: mocks.readDoc }))
vi.mock('../../src/main/rendererTrust', () => ({
  isTrustedIpcEvent: () => true,
  parseExternalHttpsUrl: () => null
}))
vi.mock('../../src/main/legal', () => ({ readLegalDocument: vi.fn(), revealChromiumNotices: vi.fn() }))

const { openPath, registerIpc, resetRendererCancels } = await import('../../src/main/ipc')

const send = vi.fn()
const win = { isDestroyed: () => false, webContents: { isDestroyed: () => false, send } } as never
registerIpc(() => win)
const call = (channel: string, ...args: unknown[]): unknown => mocks.handlers.get(channel)!({}, ...args)
const channels = (): string[] => send.mock.calls.map(([channel]) => channel as string)

describe('최근 파일 열기의 순서', () => {
  let resolveId: (path: string | null) => void
  let rejectId: (error: Error) => void

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    resetRendererCancels()
    send.mockClear()
    mocks.readDoc.mockReset().mockImplementation((path: string) =>
      Promise.resolve({ name: path, ext: '.pdf', bytes: new ArrayBuffer(1), canonicalPath: path })
    )
    mocks.resolveRecentId.mockReset().mockReturnValue(
      new Promise((resolve, reject) => {
        resolveId = resolve
        rejectId = reject
      })
    )
  })

  it('위치를 찾기 전에 번호를 받고 시작을 알린 뒤 같은 번호로 결과를 보낸다', async () => {
    const opened = call('recent:open', 'id')
    expect(channels()).toEqual(['open-file-start'])
    const seq = send.mock.calls[0][1] as number
    resolveId('C:\\a.pdf')
    expect(await opened).toBe(true)
    expect(send).toHaveBeenLastCalledWith('open-file', expect.objectContaining({ seq }))
  })

  it('찾는 동안 취소하면 파일을 읽지 않고, 이후 시작 알림에 그 취소 번호를 싣는다', async () => {
    const opened = call('recent:open', 'id')
    call('open:cancel', 1)
    resolveId('C:\\a.pdf')
    expect(await opened).toBe(false)
    expect(mocks.readDoc).not.toHaveBeenCalled()
    expect(channels()).toEqual(['open-file-start', 'open-file-cancelled'])
    expect(send.mock.calls[0][2]).toBe(0)

    await openPath(win, 'C:\\b.pdf')
    expect(send.mock.calls[2]).toEqual(['open-file-start', expect.any(Number), 1])
  })

  it('찾는 동안 연 다른 문서를 덮지 않는다', async () => {
    const opened = call('recent:open', 'id')
    expect(await openPath(win, 'C:\\new.pdf')).toBe(true)
    resolveId('C:\\old.pdf')
    expect(await opened).toBe(false)
    expect(mocks.readDoc).toHaveBeenCalledTimes(1)
    expect(channels().filter((channel) => channel === 'open-file')).toHaveLength(1)
  })

  it.each(['없는 항목', '조회 실패'])('%s 도 시작을 끝맺는다', async (kind) => {
    const opened = call('recent:open', 'id')
    if (kind === '없는 항목') resolveId(null)
    else rejectId(new Error('EIO'))
    expect(await opened).toBe(false)
    expect(channels()).toEqual(['open-file-start', 'open-file-cancelled'])
  })
})

describe('열지 못한 파일', () => {
  // 시험 PC 에 없는 드라이브 글자
  const lostDrive = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    .split('')
    .reverse()
    .find((letter) => !existsSync(`${letter}:\\`))!
  const missing = Object.assign(new Error('x'), { code: 'ENOENT' })
  const failure = (): { seq: number; code: string } =>
    send.mock.calls.find(([channel]) => channel === 'open-file-failed')![1]

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.clearAllMocks()
  })

  it('최근 목록에서 연 파일을 읽지 못해도 항목을 지우지 않는다', async () => {
    mocks.resolveRecentId.mockResolvedValue(join(tmpdir(), '없는문서.pdf'))
    mocks.readDoc.mockRejectedValue(missing)
    expect(await call('recent:open', 'id')).toBe(false)
    expect(failure().code).toBe('missing')
    expect(mocks.removeRecent).not.toHaveBeenCalled()
  })

  // 드라이브 글자는 Windows 에만 있어 리눅스 검사 서버에서는 건너뛴다.
  it.runIf(process.platform === 'win32')('드라이브째 보이지 않으면 파일이 없다고 하지 않는다', async () => {
    mocks.readDoc.mockRejectedValue(missing)
    await openPath(win, `${lostDrive}:\\폴더\\문서.pdf`)
    expect(failure().code).toBe('unreachable')
  })

  it('구형 PPT 만, 화면에 있는 번호일 때만 기본 프로그램으로 넘기고 되돌아오면 알아챈다', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ssgkimchi-ppt-'))
    const path = join(dir, '발표.ppt')
    await writeFile(path, 'x')
    mocks.readDoc.mockRejectedValue(new Error('미리보기를 지원하지 않는 형식입니다.'))
    await openPath(win, path)
    const { seq, code } = failure()
    expect(code).toBe('preview-off')

    expect(await call('open:default-app', seq + 1)).toBe(false)
    expect(mocks.openPath).not.toHaveBeenCalled()
    expect(await call('open:default-app', seq)).toBe(true)
    expect(mocks.openPath).toHaveBeenCalledWith(path)

    send.mockClear()
    await openPath(win, path)
    expect(failure().code).toBe('preview-off-self')

    mocks.openPath.mockResolvedValueOnce('연결된 프로그램 없음')
    expect(await call('open:default-app', failure().seq)).toBe(false)
    await rm(dir, { recursive: true })
  })

  it('구형 PPT 가 아닌 파일은 기본 프로그램으로 넘기지 않는다', async () => {
    mocks.readDoc.mockRejectedValue(missing)
    await openPath(win, join(tmpdir(), '문서.pdf'))
    expect(await call('open:default-app', failure().seq)).toBe(false)
    expect(mocks.openPath).not.toHaveBeenCalled()
  })
})

it('보던 위치는 그 번호로 연 문서의 경로에만, 올바른 값만 저장한다', async () => {
  send.mockClear()
  mocks.saveRecentView.mockClear()
  mocks.readDoc.mockReset().mockImplementation(async (path: string) => ({
    name: path, ext: '.pdf', bytes: new ArrayBuffer(1), canonicalPath: path
  }))
  const view = { page: 2, offset: 0, scale: 1, fitWidth: true }
  await openPath(win, 'C:\\first.pdf')
  const { seq } = send.mock.calls.find(([channel]) => channel === 'open-file')![1] as { seq: number }
  await openPath(win, 'C:\\second.pdf')
  call('view:save', seq, view)
  call('view:save', seq, { ...view, page: 0 })
  call('view:save', 9_999, view)
  expect(mocks.saveRecentView.mock.calls).toEqual([['C:\\first.pdf', view]])
})

it('배너는 정해진 주소 하나만 열고 연달아 누르면 한 번만 연다', async () => {
  mocks.openExternal.mockClear()
  expect(await call('promo:open', 'https://example.com/')).toBe(true)
  expect(await call('promo:open')).toBe(false)
  expect(mocks.openExternal.mock.calls).toEqual([['https://www.offcut.dev/', { activate: true }]])
})
