import { afterAll, beforeEach, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { COPIED_RESOURCES, verifyPackagedResources } from '../../scripts/packaged-resources.mjs'

const base = await mkdtemp(join(tmpdir(), 'ssgkimchi-packaged-unit-'))
afterAll(() => rm(base, { recursive: true, force: true }))

let paths: { unpacked: string; root: string; runtime: string }

async function put(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, content)
}

beforeEach(async () => {
  const run = await mkdtemp(join(base, 'run-'))
  paths = { unpacked: join(run, 'unpacked'), root: join(run, 'root'), runtime: join(run, 'runtime') }
  for (const name of COPIED_RESOURCES) {
    await put(join(paths.root, name), `${name} 원문`)
    await put(join(paths.unpacked, 'resources', name), `${name} 원문`)
  }
  for (const name of ['app.asar', 'app-update.yml', 'installed-files.txt']) {
    await put(join(paths.unpacked, 'resources', name), name)
  }
  await put(join(paths.runtime, 'LICENSE'), 'electron')
  await put(join(paths.unpacked, 'LICENSE.electron.txt'), 'electron')
  await put(join(paths.runtime, 'LICENSES.chromium.html'), 'chromium')
  await put(join(paths.unpacked, 'LICENSES.chromium.html'), 'chromium')
})

it('원본과 같은 포장은 통과한다', () => {
  expect(() => verifyPackagedResources(paths)).not.toThrow()
})

it('대조 목록은 electron-builder.yml 의 extraResources 와 같다', async () => {
  const builder = await readFile(join(__dirname, '..', '..', 'electron-builder.yml'), 'utf8')
  const block = builder.split(/^extraResources:$/mu)[1].split(/^\S/mu)[0]
  expect([...block.matchAll(/- from: (\S+)/gu)].map((match) => match[1])).toEqual(COPIED_RESOURCES)
})

const packagedFiles = [
  ...['LICENSE', 'THIRD_PARTY_NOTICES.txt', 'LIBERATION_FONTS_LICENSE.txt', 'PRETENDARD_FONT_LICENSE.txt', 'PRIVACY.md', 'SUPPORT.md', 'sbom.cdx.json', 'release-policy.json'].map(
    (name) => `resources/${name}`
  ),
  'LICENSE.electron.txt',
  'LICENSES.chromium.html'
]

it.each(packagedFiles)('%s 가 없거나 비었거나 한 바이트만 달라도 실패한다', async (name) => {
  const target = join(paths.unpacked, name)
  const original = await readFile(target)

  const changed = Buffer.from(original)
  changed[0] ^= 1
  await writeFile(target, changed)
  expect(() => verifyPackagedResources(paths)).toThrow('does not match')

  await writeFile(target, '')
  expect(() => verifyPackagedResources(paths)).toThrow('non-empty regular file')

  await rm(target)
  expect(() => verifyPackagedResources(paths)).toThrow('non-empty regular file')

  await writeFile(target, original)
  expect(() => verifyPackagedResources(paths)).not.toThrow()
})
