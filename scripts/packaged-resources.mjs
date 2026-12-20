import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** electron-builder.yml 의 extraResources 로 그대로 복사하는 파일. 저장소 원본과 바이트까지 같아야 한다. */
export const COPIED_RESOURCES = [
  'LICENSE',
  'THIRD_PARTY_NOTICES.txt',
  'LIBERATION_FONTS_LICENSE.txt',
  'PRETENDARD_FONT_LICENSE.txt',
  'PRIVACY.md',
  'SUPPORT.md',
  'sbom.cdx.json',
  'release-policy.json'
]

/** 포장 과정에서 만들어져 저장소에 원본이 없는 파일 */
const GENERATED_RESOURCES = ['app-update.yml', 'app.asar', 'installed-files.txt']

/** 실행 파일 옆에 놓이는 Electron·Chromium 고지와 설치된 런타임 안의 원문 이름 */
const RUNTIME_NOTICES = [
  ['LICENSE.electron.txt', 'LICENSE'],
  ['LICENSES.chromium.html', 'LICENSES.chromium.html']
]

function requireRegularFile(path, name) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat?.isFile() || stat.size === 0) {
    throw new Error(`Packaged resource must be a non-empty regular file: ${name}`)
  }
}

function requireSameBytes(packaged, original, name) {
  requireRegularFile(packaged, name)
  requireRegularFile(original, `original of ${name}`)
  if (!readFileSync(packaged).equals(readFileSync(original))) {
    throw new Error(`Packaged ${name} does not match its verified original`)
  }
}

/**
 * 포장 폴더의 고지·정책 파일을 원본과 대조한다. 하나라도 없거나 비었거나 다르면 던진다.
 * @param {{ unpacked: string, root: string, runtime: string }} paths 포장 폴더, 저장소, Electron dist 폴더
 */
export function verifyPackagedResources({ unpacked, root, runtime }) {
  const resources = join(unpacked, 'resources')
  for (const name of GENERATED_RESOURCES) requireRegularFile(join(resources, name), name)
  for (const name of COPIED_RESOURCES) requireSameBytes(join(resources, name), join(root, name), name)
  for (const [packaged, original] of RUNTIME_NOTICES) {
    requireSameBytes(join(unpacked, packaged), join(runtime, original), packaged)
  }
}
