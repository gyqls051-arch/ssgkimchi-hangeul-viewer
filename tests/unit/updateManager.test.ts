import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpdatePrefs } from '../../src/preload/api'

const mocks = vi.hoisted(() => ({
  fetchSmallJson: vi.fn(),
  prefs: { autoCheck: true, snoozeUntil: null, skippedVersion: null } as UpdatePrefs,
  savePrefs: vi.fn<(prefs: UpdatePrefs) => Promise<void>>(async () => undefined),
  quit: vi.fn(),
  userData: ''
}))
vi.mock('electron', () => ({
  app: {
    isPackaged: true,
    getVersion: () => '0.2.2',
    getPath: () => mocks.userData,
    quit: mocks.quit
  },
  dialog: {},
  ipcMain: {},
  net: {}
}))
vi.mock('../../src/main/httpJson', () => ({ fetchSmallJson: mocks.fetchSmallJson }))
vi.mock('../../src/main/store', () => ({
  getUpdatePrefs: async () => ({ ...mocks.prefs }),
  saveUpdatePrefs: mocks.savePrefs
}))
vi.mock('../../release-policy.json', () => ({
  default: {
    channel: 'stable',
    repository: { slug: 'owner/repo' },
    release: { allowDowngrade: false, blockedVersions: [] }
  }
}))
const { UpdateManager } = await import('../../src/main/updateManager')

// 공개키가 비어 있는 배포본(지금 상태)과 같다
const create = () =>
  new UpdateManager({
    publish: () => undefined,
    prepareInstall: () => undefined,
    cancelInstallPreparation: () => undefined
  })

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 })
  vi.clearAllMocks()
  mocks.prefs = { autoCheck: true, snoozeUntil: null, skippedVersion: null }
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
})

describe('앱 안 업데이트 시작 조건', () => {
  it('공개키가 비어 있으면 켜지지 않고 직접 확인은 페이지 비교만 한다', async () => {
    mocks.fetchSmallJson.mockResolvedValue({ draft: false, prerelease: false, tag_name: 'v0.3.0' })
    const manager = create()
    await manager.initialize()
    expect(manager.isSupported()).toBe(false)
    expect(await manager.checkForUpdates()).toMatchObject({ phase: 'available', delivery: 'manual' })
    expect(await manager.downloadUpdate()).toMatchObject({ phase: 'available' })
  })
})

describe('수동 확인의 다시 확인 대기', () => {
  it.each([
    ['새 버전이 있을 때', 'v0.3.0', 'available'],
    ['최신일 때', 'v0.2.2', 'no-update']
  ])('%s도 10초 동안 다시 요청하지 않고 그 시각을 알린다', async (_name, tag, phase) => {
    mocks.fetchSmallJson.mockResolvedValue({ draft: false, prerelease: false, tag_name: tag })
    const manager = create()
    await manager.initialize()

    expect(await manager.checkForUpdates()).toMatchObject({ phase, retryAt: 1_010_000 })
    await manager.checkForUpdates()
    expect(mocks.fetchSmallJson).toHaveBeenCalledTimes(1)

    vi.setSystemTime(1_010_000)
    await manager.checkForUpdates()
    expect(mocks.fetchSmallJson).toHaveBeenCalledTimes(2)
  })
})

describe('새 버전 알림 (서명 없는 설치본)', () => {
  const release = (tag: string) => ({
    draft: false,
    prerelease: false,
    tag_name: tag,
    body: '## 바뀐 점\r\n- <b>하나</b>'
  })
  const start = async () => {
    const manager = create()
    await manager.initialize()
    await manager.checkAtStart()
    return manager
  }

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    mocks.fetchSmallJson.mockReset().mockResolvedValue(release('v0.3.0'))
  })

  it('시작할 때 한 번 확인하고 버전과 변경 내용을 알린다', async () => {
    const manager = await start()
    expect(mocks.fetchSmallJson).toHaveBeenCalledTimes(1)
    const snapshot = manager.getSnapshot()
    expect(snapshot).toMatchObject({
      phase: 'available',
      availableVersion: '0.3.0',
      releaseNotes: '## 바뀐 점\n- 하나'
    })
    expect(snapshot.suppressed).toBeUndefined()
  })

  it('꺼져 있으면 시작할 때 아무 요청도 보내지 않고, 직접 확인은 된다', async () => {
    mocks.prefs.autoCheck = false
    const manager = await start()
    expect(mocks.fetchSmallJson).not.toHaveBeenCalled()
    expect(manager.getSnapshot().phase).toBe('idle')
    expect(await manager.checkForUpdates()).toMatchObject({ phase: 'available' })
  })

  it('시작할 때 실패하면 알리지 않고 바로 직접 확인할 수 있다', async () => {
    mocks.fetchSmallJson.mockRejectedValueOnce(new Error('offline'))
    const manager = await start()
    expect(manager.getSnapshot()).toMatchObject({ phase: 'idle' })
    expect(manager.getSnapshot().retryAt).toBeUndefined()
    mocks.fetchSmallJson.mockRejectedValueOnce(new Error('offline'))
    expect(await manager.checkForUpdates()).toMatchObject({ phase: 'error', errorCode: 'network' })
  })

  it('시작 확인 중에 직접 누르면 요청을 늘리지 않고 실패를 알린다', async () => {
    let fail!: (error: Error) => void
    mocks.fetchSmallJson.mockReturnValueOnce(new Promise((_resolve, reject) => (fail = reject)))
    const manager = create()
    await manager.initialize()
    const atStart = manager.checkAtStart()
    await manager.checkForUpdates()
    fail(new Error('offline'))
    await atStart
    expect(mocks.fetchSmallJson).toHaveBeenCalledTimes(1)
    expect(manager.getSnapshot()).toMatchObject({ phase: 'error', errorCode: 'network' })
  })

  it('7일 미루기와 건너뛰기를 저장하고, 다시 받기로 모두 푼다', async () => {
    const manager = await start()
    expect(await manager.snooze()).toMatchObject({ suppressed: 'snoozed' })
    expect(mocks.savePrefs).toHaveBeenLastCalledWith({
      autoCheck: true,
      snoozeUntil: 1_000_000 + 7 * 24 * 60 * 60 * 1000,
      skippedVersion: null
    })
    expect(await manager.skipAvailable()).toMatchObject({ suppressed: 'skipped' })
    expect((await manager.resumeAlerts()).suppressed).toBeUndefined()
  })

  it('건너뛴 버전이라도 직접 확인하면 새 버전을 보여 주고, 다음 버전은 다시 알린다', async () => {
    mocks.prefs.skippedVersion = '0.3.0'
    const manager = await start()
    expect(await manager.checkForUpdates()).toMatchObject({
      phase: 'available',
      availableVersion: '0.3.0',
      suppressed: 'skipped'
    })
    vi.setSystemTime(2_000_000)
    mocks.fetchSmallJson.mockResolvedValue(release('v0.3.1'))
    expect((await manager.checkForUpdates()).suppressed).toBeUndefined()
  })

  it('저장하지 못하면 이전 설정 그대로 두고 거부한다', async () => {
    const manager = await start()
    mocks.savePrefs.mockRejectedValueOnce(new Error('EPERM'))
    await expect(manager.setAutoCheck(false)).rejects.toThrow()
    expect(manager.getSnapshot().prefs.autoCheck).toBe(true)
    await manager.setAutoCheck(false)
    expect(manager.getSnapshot().prefs.autoCheck).toBe(false)
  })
})
