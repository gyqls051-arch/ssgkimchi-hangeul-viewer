import { describe, expect, it } from 'vitest'
import { generateKeyPairSync } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  UpdateError,
  canonical,
  MAX_SIZE,
  PublisherUpdater,
  formatBytes,
  installedSize,
  isOfficialUrl,
  signManifest,
  verifyManifest,
  type ProductConfig
} from '../../src/main/publisher-update'

interface Vector {
  name: string
  manifest: string
  current: string
  minimum: string | null
  publicKey: string
  now: number
  expect: string
  version?: string
  size?: number
  sha256?: string
}
const vectors = JSON.parse(readFileSync(join(__dirname, '../fixtures/publisher-vectors.json'), 'utf8')) as {
  product: string
  cases: Vector[]
}
const config: ProductConfig = {
  product: vectors.product,
  repository: 'owner/repo',
  assetName: 'Setup-{version}.exe',
  installMarker: 'install-complete.txt',
  setupArgs: ['/S'],
  publicKey: ''
}

describe('파이썬 구현과 같은 시험 자료(정상·변조·다른 앱·낮은 버전 …)', () => {
  it.each(vectors.cases.map((item) => [item.name, item] as const))('%s', (_name, item) => {
    const raw = Buffer.from(item.manifest, 'base64')
    const run = () =>
      verifyManifest(raw, config, {
        current: item.current,
        minimum: item.minimum ?? undefined,
        publicKey: item.publicKey,
        now: item.now
      })
    if (item.expect === 'ok') {
      const release = run()
      expect(release).toMatchObject({ version: item.version, size: item.size, sha256: item.sha256 })
      expect(release.url).toBe(`https://github.com/owner/repo/releases/download/v${item.version}/Setup-${item.version}.exe`)
    } else {
      expect(run).toThrow(UpdateError)
      try {
        run()
      } catch (error) {
        expect((error as UpdateError).code).toBe(item.expect)
      }
    }
  })
})

describe('서명 도구와 같은 한 줄 형식', () => {
  it('새로 만든 시험 열쇠로 서명한 목록을 확인하고, 한 글자라도 바뀌면 거부한다', () => {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519')
    const hex = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex')
    const body = {
      schema: 1, product: 'P', version: '2.0.0', issued: 1000, expires: 1000 + 86400, size: 6_000_000,
      sha256: 'c'.repeat(64), source: 'd'.repeat(40)
    }
    const raw = signManifest(body, privateKey)
    expect(raw.toString()).toBe(canonical({ payload: body, signature: JSON.parse(raw.toString()).signature }).toString())
    const cfg = { ...config, product: 'P' }
    expect(verifyManifest(raw, cfg, { current: '1.0.0', publicKey: hex, now: 2000 }).version).toBe('2.0.0')
    const tampered = Buffer.from(raw.toString().replace('6000000', '6000001'))
    expect(() => verifyManifest(tampered, cfg, { current: '1.0.0', publicKey: hex, now: 2000 })).toThrow(/Publisher signature/)
  })
})

describe('공식 주소만', () => {
  it.each([
    ['https://github.com/o/r/releases/download/v1.0.0/a.exe', true],
    ['https://raw.githubusercontent.com/o/r/main/updates/stable.json', true],
    ['https://objects.githubusercontent.com/x', true],
    ['http://github.com/o/r', false],
    ['https://github.com.evil.example/o/r', false],
    ['https://user@github.com/o/r', false],
    ['https://github.com:8443/o/r', false],
    ['https://evil.example/github.com', false],
    ['https://github.com/a b', false]
  ])('%s → %s', (url, expected) => {
    expect(isOfficialUrl(url)).toBe(expected)
  })
})

describe('저장 공간 검사(공용 파일)', () => {
  const MB = 1024 * 1024
  const release = { version: '2.0.0', size: 8 * MB, sha256: 'a'.repeat(64), raw: Buffer.alloc(0), issued: 0, name: 'x.exe', url: 'https://github.com/o/r' }
  const make = (free: Record<string, number>, installed = 400 * MB) =>
    new PublisherUpdater({ ...config, publicKey: 'a'.repeat(64) }, '1.0.0', 'C:/work/publisher', {
      installDir: 'C:/work/app',
      tempDir: 'C:/work/tmp',
      installedBytes: () => installed,
      volumeOf: (p: string) => p.split('/').pop() as string,
      freeSpace: (p: string) => free[p.split('/').pop() as string] ?? 1e13
    })

  it('설치 폴더 드라이브가 모자라면 시작하지 않고 얼마가 더 필요한지 알린다', () => {
    const need = 64 * MB + 400 * MB + 100 * MB
    const updater = make({ app: need - 7 * MB })
    try {
      updater.ensureSpace(release)
      throw new Error('통과하면 안 된다')
    } catch (error) {
      expect(error).toBeInstanceOf(UpdateError)
      expect((error as UpdateError).code).toBe('disk_full')
      expect((error as UpdateError).short?.bytes).toBe(7 * MB)
      expect((error as UpdateError).friendly).toContain('더 필요해요')
    }
  })

  it('임시 폴더 드라이브도 따로 본다 · 받은 뒤에는 받는 폴더를 다시 세지 않는다', () => {
    // 임시 폴더가 설치 폴더와 다른 드라이브면 설치 파일 + 설치된 크기 × 1.25 (400MB → 500MB)
    expect(() => make({ tmp: 64 * MB + 8 * MB + 500 * MB - 1 }).ensureSpace(release)).toThrow()
    expect(() => make({ tmp: 64 * MB + 8 * MB + 500 * MB }).ensureSpace(release)).not.toThrow()
    expect(() => make({ publisher: 10 }).ensureSpace(release, true)).not.toThrow()
    expect(() => make({ publisher: 10 }).ensureSpace(release)).toThrow()
  })

  it('크기 한도 400MiB · 크기 표기 · 설치된 크기 세기', () => {
    expect(MAX_SIZE).toBe(400 * MB)
    expect(formatBytes(1)).toBe('10MB')
    expect(formatBytes(1500 * MB)).toBe('1.5GB')
    const dir = mkdtempSync(join(tmpdir(), 'size-'))
    try {
      mkdirSync(join(dir, 'a'))
      writeFileSync(join(dir, 'a', 'x.bin'), Buffer.alloc(300))
      writeFileSync(join(dir, 'y.bin'), Buffer.alloc(200))
      expect(installedSize(dir)).toBe(500)
      expect(installedSize(join(dir, 'missing'))).toBe(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
