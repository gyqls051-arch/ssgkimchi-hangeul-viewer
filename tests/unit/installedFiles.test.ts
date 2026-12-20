import { afterAll, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { MANIFEST_RELATIVE_PATH, writeInstalledFilesManifest } from '../../scripts/installed-files.mjs'

const base = await mkdtemp(join(tmpdir(), 'ssgkimchi-installed-files-'))
afterAll(() => rm(base, { recursive: true, force: true }))

async function put(path: string, content = 'x'): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, content)
}

describe('설치 파일 목록', () => {
  it('패키징 폴더의 파일과 설치 관리자가 더하는 파일을 UTF-16LE 로 기록한다', async () => {
    const unpacked = join(base, 'unpacked')
    await put(join(unpacked, '싹싹뷰어.exe'))
    await put(join(unpacked, 'locales', 'ko.pak'))
    await put(join(unpacked, 'resources', 'app.asar'))
    await writeInstalledFilesManifest(unpacked, { productFilename: '싹싹뷰어' })

    const bytes = await readFile(join(unpacked, MANIFEST_RELATIVE_PATH))
    expect(bytes[0]).toBe(0xff)
    expect(bytes[1]).toBe(0xfe)
    const lines = bytes.subarray(2).toString('utf16le').split('\r\n').filter(Boolean)
    expect(lines[0]).toMatch(/^# /u)
    expect(lines.slice(1)).toEqual(
      [
        'Uninstall 싹싹뷰어.exe',
        'locales\\ko.pak',
        'resources\\app.asar',
        'resources\\installed-files.txt',
        'uninstallerIcon.ico',
        '싹싹뷰어.exe'
      ].sort()
    )
  })
})

describe('공용 설치 조각(ssak-install-guard.nsh)', () => {
  const nsis = join(__dirname, '..', '..', 'resources', 'ssak-install-guard.nsh')
  const app = join(__dirname, '..', '..', 'resources', 'installer.nsh')

  it('앱 이름과 ID 를 고정하지 않고 electron-builder 변수를 쓴다', async () => {
    const shared = await readFile(nsis, 'utf8')
    expect(shared).not.toContain('싹싹뷰어')
    expect(shared).not.toContain('com.ssgkimchi')
    expect(shared).toContain('!define SSAK_GUARD_APP_NAME "${PRODUCT_NAME}"')
    expect(shared).toContain('Software\\${APP_GUID}')
    expect(shared).toContain('Uninstall\\${UNINSTALL_APP_KEY}')
    expect(shared).toContain('!macro customRemoveFiles')
    expect(shared).toContain('!macro customCheckAppRunning')
    expect(shared).toContain('Call un.ssakGuardRemoveInstalledFiles')
    expect(shared).not.toContain('RMDir /r')
    expect(shared).toContain('GetFileAttributesW')
  })

  it('싹싹뷰어 설치 스크립트는 공용 조각을 포함하고 옛 파일만 더한다', async () => {
    const script = await readFile(app, 'utf8')
    expect(script).toContain('!include "ssak-install-guard.nsh"')
    expect(script).toContain('!insertmacro SSAK_GUARD_CHECK_BEFORE_UNINSTALL')
    expect(script).toContain('!insertmacro SSAK_GUARD_MARK_SELECTIVE_UNINSTALL')
    expect(script).toContain('!define SSAK_GUARD_EXTRA_LEGACY_FILES')
    expect(script).not.toContain('customRemoveFiles')
  })
})
