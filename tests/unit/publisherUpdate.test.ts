import { describe, expect, it } from 'vitest'
import { generateKeyPairSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  UpdateError,
  canonical,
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
