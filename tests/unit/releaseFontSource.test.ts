import { afterAll, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// 릴리스 검사 명령을 그대로 실행한다. 글꼴 소스 검사는 설치 파일 검사보다 먼저라서 빌드가 없어도 볼 수 있다.
const root = join(__dirname, '..', '..')
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }
const base = mkdtempSync(join(tmpdir(), 'ssgkimchi-font-source-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

const FILE = 'liberation-1.7-fonts-b72da688058b451a9aef8baf0fc1d4ddc49060e5.tar.gz'
const SIZE = 2_946_383

function check(...args: string[]): string {
  const result = spawnSync(
    process.execPath,
    ['scripts/verify-release-artifacts.mjs', ...args, '--tag', `v${version}`, '--sha', 'a'.repeat(40)],
    { cwd: root, encoding: 'utf8' }
  )
  expect(result.status).toBe(1)
  return result.stderr
}

it('글꼴 소스 묶음을 넘기지 않았거나 없으면 릴리스를 준비하지 않는다', () => {
  const assets = join(base, 'none')
  expect(check('prepare', '--assets-dir', assets)).toContain('--font-source')
  expect(check('prepare', '--assets-dir', assets, '--font-source', join(base, FILE))).toContain(
    'font source archive is missing'
  )
})

it('크기가 같아도 내용이 다르면 막는다', () => {
  const wrong = join(base, FILE)
  writeFileSync(wrong, Buffer.alloc(SIZE))
  expect(check('prepare', '--assets-dir', join(base, 'none'), '--font-source', wrong)).toContain(
    'not the reviewed file'
  )
})

it('다 만든 릴리스 묶음에서 빠졌거나 바뀌어도 막는다', () => {
  const assets = join(base, 'assets')
  mkdirSync(assets)
  expect(check('verify', '--assets-dir', assets)).toContain('font source archive is missing')
  writeFileSync(join(assets, FILE), 'x')
  expect(check('verify', '--assets-dir', assets)).toContain('not the reviewed file')
})
