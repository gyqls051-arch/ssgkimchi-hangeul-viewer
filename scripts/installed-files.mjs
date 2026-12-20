/**
 * 설치 폴더에 우리가 설치한 파일 목록(resources/installed-files.txt)을 만든다.
 * 제거·덮어쓰기 설치 때 제거 관리자(ssak-install-guard.nsh)가 이 목록에 있는 파일만 지운다.
 * 목록은 UTF-16LE(BOM) + CRLF 로 써서 NSIS FileReadUTF16LE 가 한글 경로도 그대로 읽게 한다.
 */
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'

export const MANIFEST_RELATIVE_PATH = 'resources/installed-files.txt'
const HEADER = '# ssak installed files v1'
const BOM = Buffer.from([0xff, 0xfe])

/** unpacked 폴더의 모든 파일과 설치 관리자가 더하는 파일을 상대 경로(\) 목록으로 만든다. */
export async function buildInstalledFiles(unpacked, { productFilename, manifestRelativePath = MANIFEST_RELATIVE_PATH }) {
  const entries = await readdir(unpacked, { recursive: true, withFileTypes: true })
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(unpacked, join(entry.parentPath, entry.name)).replace(/\//gu, '\\'))
  // 설치 관리자가 설치 폴더에 더하는 파일(제거 관리자, 제거 아이콘)과 목록 자신.
  files.push(`Uninstall ${productFilename}.exe`, 'uninstallerIcon.ico', manifestRelativePath.replace(/\//gu, '\\'))
  return [...new Set(files)].sort()
}

/** 설치 파일 목록을 UTF-16LE(BOM) 로 쓴다. 목록 경로를 돌려준다. */
export async function writeInstalledFilesManifest(unpacked, options) {
  const manifestPath = join(unpacked, options.manifestRelativePath ?? MANIFEST_RELATIVE_PATH)
  const files = await buildInstalledFiles(unpacked, options)
  const text = [HEADER, ...files].join('\r\n') + '\r\n'
  await mkdir(dirname(manifestPath), { recursive: true })
  await writeFile(manifestPath, Buffer.concat([BOM, Buffer.from(text, 'utf16le')]))
  return manifestPath
}
