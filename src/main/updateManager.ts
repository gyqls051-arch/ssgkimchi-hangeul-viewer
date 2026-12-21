import { app, dialog, ipcMain, type BrowserWindow } from 'electron'
import { fetchSmallJson } from './httpJson'
import { isTrustedIpcEvent } from './rendererTrust'
import { compareVersions, parseStableVersion, stableVersionFromRelease } from './version'
import { getUpdatePrefs, saveUpdatePrefs } from './store'
import {
  DEFAULT_UPDATE_PREFS,
  plainReleaseNotes,
  SNOOZE_MS,
  suppression
} from '../shared/updatePrefs'
import {
  PublisherUpdater,
  UpdateError,
  atomicJson,
  dropOldDownloads,
  installedVersion,
  updateOutcome,
  type ProductConfig,
  type UpdaterDeps,
  type VerifiedRelease
} from './publisher-update'
import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { version as developmentVersion } from '../../package.json'
import productJson from './update-product.json'
import releasePolicy from '../../release-policy.json'
import type { UpdateErrorCode, UpdatePrefs, UpdateSnapshot } from '../preload/api'

const CHECK_COOLDOWN_MS = 10_000
const RETRY_BASE_MS = 30_000
const RETRY_MAX_MS = 15 * 60_000
const PROGRESS_THROTTLE_MS = 250
const LATEST_RELEASE_API = `https://api.github.com/repos/${releasePolicy.repository.slug}/releases/latest`

/** 상태 변화마다 정하는 값. 설정과 알림 여부는 내보낼 때 지금 값으로 채운다. */
type UpdateState = Omit<UpdateSnapshot, 'prefs' | 'suppressed'>

/** 개발·시험 실행이 시작할 때 쓸 배포 응답. 없으면 시작할 때 인터넷에 요청하지 않는다. */
function sampleRelease(): string | undefined {
  return app.isPackaged ? undefined : process.env['SSGKIMCHI_RELEASE_JSON']
}

export interface UpdateManagerOptions {
  publish(snapshot: UpdateSnapshot): void
  prepareInstall(): void
  cancelInstallPreparation(): void
  /** 시험·앱 연결용: 설정(공개키 포함)과 전송을 바꾼다. 없으면 update-product.json 과 공식 주소를 쓴다. */
  product?: ProductConfig
  updaterDeps?: UpdaterDeps
  /** 업데이트 폴더. 없으면 사용자 데이터 폴더 아래 updates. */
  root?: string
}

/** 설치 프로그램이 있는 설치본인지(압축 푼 폴더·개발 실행이 아닌지). 설치 폴더에는 NSIS 제거 프로그램이 같이 있다. */
function isInstalledLayout(): boolean {
  try {
    return readdirSync(dirname(process.execPath)).some((name) => /^Uninstall .+\.exe$/iu.test(name))
  } catch {
    return false
  }
}

function classifyError(error: unknown): UpdateErrorCode {
  if (error instanceof UpdateError) {
    switch (error.code) {
      case 'offline':
      case 'timeout':
      case 'no_channel':
        return 'network'
      case 'bad_signature':
        return 'signature'
      case 'disk_full':
        return 'disk'
      case 'official_url':
      case 'unsafe_install':
      case 'not_newer':
      case 'replay':
        return 'policy'
      case 'no_key':
      case 'not_installed':
        return 'configuration'
      case 'launch':
        return 'install'
      case 'install_blocked':
        return 'blocked'
      case 'expired':
      case 'bad_manifest':
      case 'bad_size':
      case 'bad_digest':
      case 'bad_file':
      case 'changed':
      case 'not_ready':
        return 'metadata'
      default:
        return 'internal'
    }
  }
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error)
  if (/ENOTFOUND|ECONN|ETIMEDOUT|network|net::|HTTP|fetch/iu.test(text)) return 'network'
  return 'internal'
}

interface DownloadedInstaller {
  setup: string
  release: VerifiedRelease
}

export class UpdateManager {
  private readonly product: ProductConfig
  private readonly updater: PublisherUpdater
  private readonly rootDir: string
  // 빌드 결과를 파일 경로로 바로 켜면 getVersion() 이 Electron 의 버전을 돌려준다.
  private readonly currentVersion = app.isPackaged ? app.getVersion() : developmentVersion
  private readonly currentTuple = parseStableVersion(this.currentVersion)
  private readonly blockedVersions = new Set<string>(releasePolicy.release.blockedVersions)
  private readonly quarantinedVersions = new Set<string>()
  private prefs: UpdatePrefs = { ...DEFAULT_UPDATE_PREFS }
  private releaseNotes = ''
  /** 시작할 때의 자동 확인. 실패해도 화면에 알리지 않는다. 사용자가 직접 확인하면 풀린다. */
  private quietCheck = false
  private snapshot: UpdateState = {
    revision: 0,
    phase: 'idle',
    delivery: 'manual',
    currentVersion: this.currentVersion
  }
  private initialized = false
  private supported = false
  /** 이번 확인 결과를 앱 안에서 받을 수 있나. 서명된 목록이 없어 페이지 비교로 알게 된 새 버전은 false. */
  private deliveryAuto = true
  private disposed = false
  private checkPromise: Promise<unknown> | null = null
  private downloadPromise: Promise<unknown> | null = null
  private cancelFlag = false
  private resume = false
  private signedRelease: VerifiedRelease | null = null
  private downloaded: DownloadedInstaller | null = null
  private availableVersion: string | null = null
  private nextCheckAllowedAt = 0
  private failureCount = 0
  private lastProgressAt = 0
  private lastProgressPercent = -1
  private prefsTail: Promise<void> = Promise.resolve()

  constructor(private readonly options: UpdateManagerOptions) {
    this.product = options.product ?? (productJson as ProductConfig)
    this.rootDir = options.root ?? join(app.getPath('userData'), 'updates')
    this.updater = new PublisherUpdater(this.product, this.currentVersion, this.rootDir, {
      installDir: dirname(process.execPath),
      ...options.updaterDeps
    })
  }

  async initialize(): Promise<void> {
    if (this.initialized || this.disposed) return
    this.initialized = true
    this.prefs = await getUpdatePrefs()

    // 공개키가 비어 있거나 설치본이 아니면 앱 안 설치를 아예 켜지 않는다(공식 배포 페이지 안내 유지).
    const overridden = this.options.product !== undefined
    if (
      !this.updater.enabled() ||
      !this.currentTuple ||
      this.blockedVersions.has(this.currentVersion) ||
      (!overridden && (!app.isPackaged || process.platform !== 'win32' || !isInstalledLayout()))
    ) {
      return
    }

    this.supported = true
    this.reconcileLastAttempt()
  }

  /** 지난 업데이트 시도의 결과를 설치 프로그램이 남긴 완료 표시로 판정한다. */
  private reconcileLastAttempt(): void {
    try {
      const state = this.updater.state()
      const marker = installedVersion(dirname(process.execPath), this.product)
      const outcome = updateOutcome(state, this.currentVersion, marker)
      if (outcome === 'unfinished') {
        const pending = state.installing ? this.updater.pendingSetup(state.installing) : null
        this.transition('error', { errorCode: 'install', canReinstall: pending !== null })
        return
      }
      if (outcome !== 'none') {
        const rest = { ...state }
        delete rest.installing
        atomicJson(join(this.rootDir, 'state.json'), rest)
        dropOldDownloads(this.rootDir)
      }
      this.transition('idle', outcome === 'done' ? { updatedTo: this.currentVersion } : {})
    } catch (error: unknown) {
      console.error('[updater] last attempt reconciliation failed:', error)
      this.transition('idle')
    }
  }

  getSnapshot(): UpdateSnapshot {
    const { phase, availableVersion } = this.snapshot
    const reason =
      phase === 'available' && availableVersion
        ? suppression(this.prefs, availableVersion, Date.now())
        : null
    return {
      ...this.snapshot,
      ...(availableVersion && this.releaseNotes ? { releaseNotes: this.releaseNotes } : {}),
      prefs: { ...this.prefs },
      ...(reason ? { suppressed: reason } : {})
    }
  }

  /** 저장에 성공한 설정만 적용한다. 저장하지 못하면 이전 설정 그대로 두고 호출한 쪽에 알린다. */
  private async changePrefs(change: Partial<UpdatePrefs>): Promise<UpdateSnapshot> {
    const operation = this.prefsTail.then(async () => {
      const next = { ...this.prefs, ...change }
      await saveUpdatePrefs(next)
      this.prefs = next
      this.republish()
    })
    this.prefsTail = operation.catch(() => undefined)
    await operation
    return this.getSnapshot()
  }

  setAutoCheck(enabled: boolean): Promise<UpdateSnapshot> {
    return this.changePrefs({ autoCheck: enabled })
  }

  async snooze(): Promise<UpdateSnapshot> {
    if (this.snapshot.phase !== 'available') return this.getSnapshot()
    return this.changePrefs({ snoozeUntil: Date.now() + SNOOZE_MS })
  }

  async skipAvailable(): Promise<UpdateSnapshot> {
    const version = this.snapshot.availableVersion
    if (this.snapshot.phase !== 'available' || !version) return this.getSnapshot()
    return this.changePrefs({ skippedVersion: version })
  }

  resumeAlerts(): Promise<UpdateSnapshot> {
    return this.changePrefs({ snoozeUntil: null, skippedVersion: null })
  }

  private republish(): void {
    this.snapshot = { ...this.snapshot, revision: this.snapshot.revision + 1 }
    this.broadcastCurrent()
  }

  /** 설정이 켜져 있을 때만 시작하면서 한 번 확인한다. 꺼져 있으면 아무 요청도 보내지 않는다. */
  async checkAtStart(): Promise<void> {
    if (!this.prefs.autoCheck || (!app.isPackaged && !sampleRelease() && !this.supported)) return
    // 지난 설치를 끝내지 못한 안내가 떠 있어도 새 버전 확인은 계속한다. 더 새 버전이 있으면 그것을 알리고(받으면 그 버전으로 바로 간다),
    // 없거나 확인하지 못하면 "다시 설치하기" 안내를 그대로 둔다.
    const unfinished = this.snapshot.phase === 'error' && this.snapshot.errorCode === 'install' ? this.snapshot : null
    if (this.snapshot.phase === 'error' && !unfinished) return
    this.quietCheck = true
    try {
      await this.check()
    } finally {
      this.quietCheck = false
    }
    if (unfinished && this.snapshot.phase !== 'available') {
      this.transition('error', { errorCode: 'install', canReinstall: unfinished.canReinstall })
    } else if (unfinished && unfinished.canReinstall && this.availableVersion === this.updater.state().installing) {
      // 새로 찾은 것이 이미 받아 둔 그 버전이면 다시 받지 않고 받아 둔 설치 파일로 다시 설치하게 둔다
      this.availableVersion = null
      this.transition('error', { errorCode: 'install', canReinstall: true })
    }
  }

  broadcastCurrent(): void {
    this.options.publish(this.getSnapshot())
  }

  /** 앱 안에서 내려받아 설치할 수 있는 설치본인지 (서명 공개키가 있고 설치본인 경우만) */
  isSupported(): boolean {
    return this.supported && !this.disposed
  }

  /** 사용자가 직접 누른 확인. 미루기·건너뛰기와 상관없이 결과를 보여 준다. */
  checkForUpdates(): Promise<UpdateSnapshot> {
    this.quietCheck = false
    return this.check()
  }

  private async check(): Promise<UpdateSnapshot> {
    if (this.disposed) return this.getSnapshot()
    if (!this.isSupported()) {
      // 앱 안 업데이트를 쓰지 않는 설치본: 공개된 최신 버전 번호만 비교하고 받기는 공식 배포 페이지에서 한다.
      if (this.snapshot.phase === 'checking' || Date.now() < this.nextCheckAllowedAt) return this.getSnapshot()
      this.deliveryAuto = false
      return this.checkLatestRelease()
    }
    if (this.checkPromise || this.downloadPromise) return this.getSnapshot()
    if (['checking', 'available', 'downloading', 'downloaded', 'installing'].includes(this.snapshot.phase)) {
      return this.getSnapshot()
    }
    if (Date.now() < this.nextCheckAllowedAt) return this.getSnapshot()

    this.availableVersion = null
    this.signedRelease = null
    this.downloaded = null
    this.deliveryAuto = true
    this.transition('checking')
    const operation = this.checkSigned()
    this.checkPromise = operation
    try {
      await operation
    } finally {
      if (this.checkPromise === operation) this.checkPromise = null
    }
    return this.getSnapshot()
  }

  /** 서명된 목록을 확인한다. 목록이 없거나 아직 새 버전이 아니면 공개된 최신 버전 번호만 비교한다(받기는 공식 배포 페이지). */
  private async checkSigned(): Promise<void> {
    try {
      const release = await this.updater.check()
      if (this.snapshot.phase !== 'checking') return
      if (this.blockedVersions.has(release.version) || this.quarantinedVersions.has(release.version)) {
        this.fail('policy', new Error('Blocked update version rejected'), release.version)
        return
      }
      this.signedRelease = release
      this.failureCount = 0
      this.nextCheckAllowedAt = Date.now() + CHECK_COOLDOWN_MS
      this.availableVersion = release.version
      this.releaseNotes = await this.notesFor(release.version)
      this.transition('available', { availableVersion: release.version, retryAt: this.nextCheckAllowedAt })
    } catch (error: unknown) {
      if (this.snapshot.phase !== 'checking') return
      if (
        error instanceof UpdateError &&
        ['not_newer', 'no_channel', 'expired', 'not_ready', 'changed'].includes(error.code)
      ) {
        this.deliveryAuto = false
        await this.checkLatestRelease()
        return
      }
      this.fail(classifyError(error), error)
    }
  }

  private async notesFor(version: string): Promise<string> {
    try {
      const release = await fetchSmallJson(LATEST_RELEASE_API, { timeoutMs: 10_000, maxBytes: 256 * 1024 })
      return stableVersionFromRelease(release) === version
        ? plainReleaseNotes((release as Record<string, unknown>)['body'])
        : ''
    } catch {
      return ''
    }
  }

  /** 설치 파일은 건드리지 않고 공개된 최신 버전 번호만 비교한다. */
  private async checkLatestRelease(): Promise<UpdateSnapshot> {
    if (this.snapshot.phase !== 'checking') this.transition('checking')
    try {
      const sample = sampleRelease()
      const release = sample
        ? (JSON.parse(sample) as unknown)
        : await fetchSmallJson(LATEST_RELEASE_API, { timeoutMs: 10_000, maxBytes: 256 * 1024 })
      const version = stableVersionFromRelease(release)
      const candidate = version ? parseStableVersion(version) : null
      if (!version || !candidate || !this.currentTuple) {
        this.fail('metadata', new Error('Latest release response is not a stable version'))
      } else if (
        compareVersions(candidate, this.currentTuple) > 0 &&
        !this.blockedVersions.has(version)
      ) {
        this.failureCount = 0
        this.nextCheckAllowedAt = Date.now() + CHECK_COOLDOWN_MS
        this.availableVersion = version
        this.releaseNotes = plainReleaseNotes((release as Record<string, unknown>)['body'])
        this.transition('available', { availableVersion: version, retryAt: this.nextCheckAllowedAt })
      } else {
        this.markNoUpdate()
      }
    } catch (error: unknown) {
      this.fail('network', error)
    }
    return this.getSnapshot()
  }

  async downloadUpdate(): Promise<UpdateSnapshot> {
    const release = this.signedRelease
    if (
      !this.isSupported() ||
      !this.deliveryAuto ||
      this.snapshot.phase !== 'available' ||
      !this.availableVersion ||
      !release ||
      release.version !== this.availableVersion ||
      this.downloadPromise
    ) {
      return this.getSnapshot()
    }

    const version = release.version
    this.cancelFlag = false
    this.lastProgressAt = 0
    this.lastProgressPercent = -1
    this.transition('downloading', { availableVersion: version, progressPercent: 0 })

    const operation = this.updater.download(release, {
      isCancelled: () => this.cancelFlag,
      onProgress: (done, total) => this.onProgress(done, total, version)
    })
    this.downloadPromise = operation
    try {
      const setup = await operation
      if (this.cancelFlag) {
        this.transition('available', { availableVersion: version })
      } else if (this.currentPhase() === 'downloading') {
        this.downloaded = { setup, release }
        this.resume = false
        this.transition('downloaded', { availableVersion: version })
      }
    } catch (error: unknown) {
      if (this.cancelFlag || (error instanceof UpdateError && error.code === 'cancelled')) {
        this.transition('available', { availableVersion: version })
      } else if (this.currentPhase() === 'downloading') {
        this.fail(classifyError(error), error, version)
      }
    } finally {
      if (this.downloadPromise === operation) this.downloadPromise = null
      this.cancelFlag = false
    }
    return this.getSnapshot()
  }

  /** await 를 건너면 상태가 바뀌어 있을 수 있어 좁혀진 타입 대신 지금 값을 읽는다. */
  private currentPhase(): UpdateSnapshot['phase'] {
    return this.snapshot.phase
  }

  private onProgress(done: number, total: number, version: string): void {
    if (this.snapshot.phase !== 'downloading' || this.snapshot.cancelRequested) return
    const now = Date.now()
    const percent = Math.round(Math.min(100, Math.max(0, (done / total) * 100)) * 10) / 10
    if (
      percent < 100 &&
      now - this.lastProgressAt < PROGRESS_THROTTLE_MS &&
      Math.abs(percent - this.lastProgressPercent) < 1
    ) {
      return
    }
    this.lastProgressAt = now
    this.lastProgressPercent = percent
    this.transition('downloading', { availableVersion: version, progressPercent: percent })
  }

  cancelDownload(): UpdateSnapshot {
    if (this.snapshot.phase !== 'downloading' || !this.downloadPromise) return this.getSnapshot()
    this.cancelFlag = true
    this.transition('downloading', {
      availableVersion: this.availableVersion ?? undefined,
      progressPercent: this.snapshot.progressPercent,
      cancelRequested: true
    })
    return this.getSnapshot()
  }

  /** 지난 설치를 끝내지 못했을 때 받아 둔 설치 파일로 다시 설치할 준비를 한다. 파일이 없으면 false. */
  prepareReinstall(): boolean {
    if (!this.isSupported() || this.snapshot.phase !== 'error' || !this.snapshot.canReinstall) return false
    const target = this.downloaded?.release.version ?? this.updater.state().installing
    const pending = this.downloaded ?? (target ? this.updater.pendingSetup(target) : null)
    if (!pending) {
      this.transition('error', { errorCode: 'install', canReinstall: false })
      return false
    }
    this.downloaded = pending
    this.resume = true
    this.availableVersion = pending.release.version
    this.transition('downloaded', { availableVersion: pending.release.version })
    return true
  }

  async confirmInstall(win: BrowserWindow): Promise<boolean> {
    if (
      !this.isSupported() ||
      this.snapshot.phase !== 'downloaded' ||
      !this.availableVersion ||
      win.isDestroyed()
    ) {
      return false
    }

    const version = this.availableVersion
    const result = await dialog.showMessageBox(win, {
      type: 'question',
      title: '업데이트 설치',
      message: `${version} 업데이트를 설치할까요?`,
      detail: '앱을 종료하고 서명을 확인한 업데이트를 설치한 뒤 다시 실행합니다.',
      buttons: ['재시작 후 설치', '취소'],
      defaultId: 1,
      cancelId: 1,
      noLink: true
    })
    return (
      result.response === 0 &&
      !win.isDestroyed() &&
      this.snapshot.phase === 'downloaded' &&
      this.availableVersion === version
    )
  }

  async installUpdate(): Promise<UpdateSnapshot> {
    const artifact = this.downloaded
    if (
      !this.isSupported() ||
      this.snapshot.phase !== 'downloaded' ||
      !this.availableVersion ||
      !artifact ||
      artifact.release.version !== this.availableVersion
    ) {
      return this.getSnapshot()
    }

    const version = this.availableVersion
    this.transition('installing', { availableVersion: version })
    try {
      // 서명·크기·SHA256 을 한 번 더 확인하고 실행한다. 실행이 확인된 뒤에만 앱을 닫는다.
      await this.updater.launchInstaller(artifact.setup, artifact.release, { resume: this.resume })
      this.options.prepareInstall()
      app.quit()
    } catch (error: unknown) {
      this.options.cancelInstallPreparation()
      const code = error instanceof UpdateError ? classifyError(error) : 'install'
      this.fail(code, error, version, code !== 'blocked')
    }
    return this.getSnapshot()
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.supported = false
    this.cancelFlag = true
    this.downloaded = null
  }

  private transition(
    phase: UpdateSnapshot['phase'],
    details: Omit<UpdateState, 'revision' | 'phase' | 'delivery' | 'currentVersion'> = {}
  ): void {
    this.snapshot = {
      revision: this.snapshot.revision + 1,
      phase,
      delivery: this.supported && this.deliveryAuto ? 'auto' : 'manual',
      currentVersion: this.currentVersion,
      ...details
    }
    this.options.publish(this.getSnapshot())
  }

  private markNoUpdate(): void {
    this.failureCount = 0
    this.nextCheckAllowedAt = Date.now() + CHECK_COOLDOWN_MS
    this.availableVersion = null
    this.downloaded = null
    this.transition('no-update', { retryAt: this.nextCheckAllowedAt })
  }

  private fail(
    code: UpdateErrorCode,
    error: unknown,
    version = this.availableVersion ?? undefined,
    keepDownload = false
  ): void {
    console.error(`[updater] ${code}:`, error)
    if ((code === 'signature' || code === 'metadata' || code === 'policy') && version) {
      this.quarantinedVersions.add(version)
    }
    if (this.quietCheck && this.snapshot.phase === 'checking') {
      // 오프라인으로 켠 것은 오류가 아니다. 화면에 알리지 않고, 바로 직접 확인할 수 있게 둔다.
      this.availableVersion = null
      this.transition('idle')
      return
    }
    this.failureCount = Math.min(this.failureCount + 1, 10)
    const retryDelay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (this.failureCount - 1))
    this.nextCheckAllowedAt = Date.now() + retryDelay
    if (!keepDownload) this.downloaded = null
    this.availableVersion = keepDownload ? (version ?? null) : null
    this.transition('error', {
      errorCode: code,
      retryAt: this.nextCheckAllowedAt,
      ...(keepDownload && this.downloaded ? { canReinstall: true } : {}),
      ...(error instanceof UpdateError && error.short ? { shortage: error.short } : {})
    })
  }
}

/** updater 명령은 현재 신뢰된 top-frame renderer에만 노출한다. */
export function registerUpdateIpc(
  manager: UpdateManager,
  getMainWindow: () => BrowserWindow | null
): void {
  const trusted = (event: Parameters<typeof isTrustedIpcEvent>[0]): boolean =>
    isTrustedIpcEvent(event, getMainWindow)

  ipcMain.handle('update:get-state', (event): UpdateSnapshot | null => {
    if (!trusted(event)) return null
    return manager.getSnapshot()
  })

  ipcMain.handle('update:check', async (event): Promise<UpdateSnapshot | null> => {
    if (!trusted(event)) return null
    return manager.checkForUpdates()
  })

  ipcMain.handle('update:set-auto-check', async (event, enabled: unknown) => {
    if (!trusted(event) || typeof enabled !== 'boolean') return null
    return manager.setAutoCheck(enabled)
  })

  ipcMain.handle('update:snooze', async (event) => (trusted(event) ? manager.snooze() : null))
  ipcMain.handle('update:skip', async (event) => (trusted(event) ? manager.skipAvailable() : null))
  ipcMain.handle('update:resume-alerts', async (event) =>
    trusted(event) ? manager.resumeAlerts() : null
  )

  ipcMain.handle('update:download', async (event): Promise<UpdateSnapshot | null> => {
    if (!trusted(event)) return null
    return manager.downloadUpdate()
  })

  ipcMain.handle('update:cancel', (event): UpdateSnapshot | null => {
    if (!trusted(event)) return null
    return manager.cancelDownload()
  })

  const installFlow = async (event: Parameters<typeof isTrustedIpcEvent>[0]): Promise<UpdateSnapshot | null> => {
    if (!trusted(event)) return null
    const win = getMainWindow()
    if (!win || win.isDestroyed()) return manager.getSnapshot()

    const approved = await manager.confirmInstall(win)
    if (
      !approved ||
      !trusted(event) ||
      getMainWindow() !== win ||
      win.isDestroyed() ||
      win.webContents.isDestroyed()
    ) {
      return manager.getSnapshot()
    }
    return manager.installUpdate()
  }
  ipcMain.handle('update:install', installFlow)
  // 지난 설치를 끝내지 못했을 때 받아 둔 설치 파일로 다시 설치한다. 화면은 파일 경로를 다루지 않는다.
  ipcMain.handle('update:reinstall', async (event): Promise<UpdateSnapshot | null> => {
    if (!trusted(event)) return null
    if (!manager.prepareReinstall()) return manager.getSnapshot()
    return installFlow(event)
  })
}
