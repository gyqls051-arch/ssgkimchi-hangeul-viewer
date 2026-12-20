import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import type { UpdatePrefs } from '../../src/preload/api'

const mocks = vi.hoisted(() => ({
  prefs: { autoCheck: true, snoozeUntil: null, skippedVersion: null } as UpdatePrefs,
  quit: vi.fn(),
  userData: ''
}))
vi.mock('electron', () => ({
  app: { isPackaged: true, getVersion: () => '0.2.2', getPath: () => mocks.userData, quit: mocks.quit },
  dialog: {},
  ipcMain: {},
  net: {}
}))
vi.mock('../../src/main/httpJson', () => ({ fetchSmallJson: vi.fn(async () => ({})) }))
vi.mock('../../src/main/store', () => ({
  getUpdatePrefs: async () => ({ ...mocks.prefs }),
  saveUpdatePrefs: async () => undefined
}))
vi.mock('../../release-policy.json', () => ({
  default: { channel: 'stable', repository: { slug: 'owner/repo' }, release: { allowDowngrade: false, blockedVersions: [] } }
}))
const { UpdateManager } = await import('../../src/main/updateManager')
const { signManifest } = await import('../../src/main/publisher-update')

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const publicHex = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex')
const config = {
  product: 'TestViewer',
  repository: 'owner/repo',
  assetName: 'viewer-{version}-setup.exe',
  installMarker: 'install-complete.txt',
  setupArgs: ['/S', '--updated', '--force-run'],
  publicKey: publicHex
}
const setupBytes = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(5 * 1024 * 1024 + 100, 7)])
const sha = createHash('sha256').update(setupBytes).digest('hex')

function manifest(version = '0.3.0', over: Record<string, unknown> = {}): Buffer {
  const now = Math.floor(Date.now() / 1000)
  return signManifest(
    { schema: 1, product: 'TestViewer', version, issued: now - 10, expires: now + 86400, size: setupBytes.length, sha256: sha, source: 'e'.repeat(40), ...over },
    privateKey
  )
}

let dir = ''
let installDir = ''
let served: Record<string, Buffer>
let spawned: Array<{ file: string; args: string[] }>
let installerExits = false
const realExecPath = process.execPath

const fakeGet = async (url: string): Promise<Readable & { statusCode: number; headers: Record<string, string> }> => {
  const body = served[url]
  const stream = Readable.from(body ? [body] : []) as Readable & { statusCode: number; headers: Record<string, string> }
  stream.statusCode = body ? 200 : 404
  stream.headers = {}
  return stream
}
const fakeSpawn = (file: string, args: string[]) => {
  spawned.push({ file, args })
  const child = new EventEmitter() as EventEmitter & { unref: () => void }
  child.unref = () => undefined
  setImmediate(() => {
    child.emit('spawn')
    if (installerExits) setImmediate(() => child.emit('exit', 1))
  })
  return child as never
}

const create = () => {
  const events = { prepare: vi.fn(), cancel: vi.fn() }
  const manager = new UpdateManager({
    publish: () => undefined,
    prepareInstall: events.prepare,
    cancelInstallPreparation: events.cancel,
    product: config,
    root: join(dir, 'updates'),
    updaterDeps: { get: fakeGet as never, spawn: fakeSpawn as never, confirmMs: 30, freeSpace: () => 1e12 }
  })
  return { manager, events }
}

const channel = 'https://raw.githubusercontent.com/owner/repo/main/updates/stable.json'
const asset = (v: string) => `https://github.com/owner/repo/releases/download/v${v}/viewer-${v}-setup.exe`

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'view-update-'))
  installDir = join(dir, 'app')
  mkdirSync(installDir)
  Object.defineProperty(process, 'execPath', { value: join(installDir, 'viewer.exe'), configurable: true })
  mocks.userData = dir
  served = { [channel]: manifest(), [asset('0.3.0')]: setupBytes }
  spawned = []
  installerExits = false
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  mocks.quit.mockClear()
})
afterEach(() => {
  Object.defineProperty(process, 'execPath', { value: realExecPath, configurable: true })
  rmSync(dir, { recursive: true, force: true })
  vi.restoreAllMocks()
})

describe('서명된 목록으로 앱 안 업데이트', () => {
  it('확인 → 받기 → 설치 파일 실행(/S --updated --force-run) → 앱 종료', async () => {
    const { manager, events } = create()
    await manager.initialize()
    expect(manager.isSupported()).toBe(true)
    expect(await manager.checkForUpdates()).toMatchObject({ phase: 'available', delivery: 'auto', availableVersion: '0.3.0' })
    expect(await manager.downloadUpdate()).toMatchObject({ phase: 'downloaded' })
    await manager.installUpdate()
    expect(spawned).toHaveLength(1)
    expect(spawned[0].args).toEqual(['/S', '--updated', '--force-run'])
    expect(spawned[0].file.endsWith('viewer-0.3.0-setup.exe')).toBe(true)
    expect(events.prepare).toHaveBeenCalledTimes(1)
    expect(mocks.quit).toHaveBeenCalledTimes(1)
    expect(JSON.parse(readFileSync(join(dir, 'updates', 'state.json'), 'utf8'))).toMatchObject({ installing: '0.3.0', highest: '0.3.0' })
  })

  it('받은 파일이 서명된 SHA256 과 다르면 쓰지 않고 지운다', async () => {
    served[asset('0.3.0')] = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(5 * 1024 * 1024 + 100, 8)])
    const { manager } = create()
    await manager.initialize()
    await manager.checkForUpdates()
    expect(await manager.downloadUpdate()).toMatchObject({ phase: 'error', errorCode: 'metadata' })
    expect(readdirSync(join(dir, 'updates')).filter((name) => name.startsWith('verified-'))).toEqual([])
    expect(spawned).toHaveLength(0)
  })

  it('다른 앱의 목록이나 변조된 목록은 쓰지 않는다', async () => {
    served[channel] = manifest('0.3.0', { product: 'OtherApp' })
    const { manager } = create()
    await manager.initialize()
    expect(await manager.checkForUpdates()).toMatchObject({ phase: 'error', errorCode: 'metadata' })
  })

  it('서명된 목록이 아직 없으면 오류 없이 배포 페이지 안내로 바뀐다', async () => {
    delete served[channel]
    const { manager } = create()
    await manager.initialize()
    expect(await manager.checkForUpdates()).toMatchObject({ phase: 'error' })
  })

  it('조용한 설치가 바로 끝나 버리면 알리고, 받아 둔 파일로 다시 설치할 수 있다', async () => {
    const { manager, events } = create()
    await manager.initialize()
    await manager.checkForUpdates()
    await manager.downloadUpdate()
    installerExits = true
    expect(await manager.installUpdate()).toMatchObject({ phase: 'error', errorCode: 'install', canReinstall: true })
    expect(events.cancel).toHaveBeenCalledTimes(1)
    expect(mocks.quit).not.toHaveBeenCalled()
    installerExits = false
    expect(manager.prepareReinstall()).toBe(true)
    expect(await manager.installUpdate()).toMatchObject({ phase: 'installing' })
    expect(spawned).toHaveLength(2)
    expect(mocks.quit).toHaveBeenCalledTimes(1)
  })
})

describe('다음에 켰을 때 설치 결과', () => {
  const state = (installing: string) => {
    mkdirSync(join(dir, 'updates'), { recursive: true })
    writeFileSync(join(dir, 'updates', 'state.json'), JSON.stringify({ installing }))
  }

  it('완료 표시가 지금 버전과 같으면 "업데이트했어요"', async () => {
    state('0.2.2')
    writeFileSync(join(installDir, 'install-complete.txt'), '0.2.2')
    const { manager } = create()
    await manager.initialize()
    expect(manager.getSnapshot()).toMatchObject({ phase: 'idle', updatedTo: '0.2.2' })
    expect(JSON.parse(readFileSync(join(dir, 'updates', 'state.json'), 'utf8')).installing).toBeUndefined()
  })

  it('완료 표시가 없거나 다른 버전이면 "다시 설치하기"', async () => {
    state('0.3.0')
    writeFileSync(join(installDir, 'install-complete.txt'), '0.2.1')
    const { manager } = create()
    await manager.initialize()
    expect(manager.getSnapshot()).toMatchObject({ phase: 'error', errorCode: 'install' })
    expect(manager.getSnapshot().updatedTo).toBeUndefined()
  })

  it('시도한 적이 없으면 아무 표시도 하지 않는다', async () => {
    const { manager } = create()
    await manager.initialize()
    expect(manager.getSnapshot()).toMatchObject({ phase: 'idle' })
    expect(manager.getSnapshot().updatedTo).toBeUndefined()
  })
})
