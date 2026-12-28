import { afterEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'

const root = join(__dirname, '..', '..')
const script = join(root, 'resources', 'safe-installed-files.ps1')
const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const runnable = process.platform === 'win32' && existsSync(powershell)
const require = createRequire(import.meta.url)
const { installedFiles } = require('../../scripts/installed-file-manifest.cjs') as {
  installedFiles(root: string): Promise<Array<{ path: string; sha256: string }>>
}

const directories: string[] = []
function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ssak-guard-'))
  directories.push(dir)
  return dir
}
function put(file: string, content: string): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
}
function digest(content: string): string {
  return createHash('sha256').update(content).digest('hex')
}
function guard(mode: 'CheckInstall' | 'RemoveOwned', guardRoot: string, manifest?: string) {
  const args = [
    '-NoLogo',
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    script,
    '-Mode',
    mode
  ]
  if (manifest) args.push('-Manifest', manifest)
  const result = spawnSync(powershell, args, {
    env: { ...process.env, SSAK_INSTALL_GUARD_ROOT: guardRoot },
    encoding: 'utf8',
    windowsHide: true
  })
  return { status: result.status, output: `${result.stdout}\n${result.stderr}` }
}

afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true })
})

// 시험마다 PowerShell 을 네댓 번 켠다. 느린 PC 에서는 한 번에 1초가 넘는다.
describe.skipIf(!runnable)('설치 보호 스크립트', { timeout: 60_000 }, () => {
  it('CheckInstall 은 빈 설치 경로만 허용하고 내용·파일·링크 경로를 거부한다', () => {
    const work = temp()
    const install = join(work, 'installed')
    const outside = join(work, 'outside')
    mkdirSync(install)
    mkdirSync(outside)
    expect(guard('CheckInstall', install).status).toBe(0)

    put(join(install, 'memo.txt'), 'user')
    expect(guard('CheckInstall', install).status).toBe(1)

    const linked = join(work, 'linked')
    symlinkSync(outside, linked, 'junction')
    expect(guard('CheckInstall', linked).status).toBe(1)

    const file = join(work, 'plain-file')
    writeFileSync(file, 'not a directory')
    expect(guard('CheckInstall', file).status).toBe(1)
  })

  it('RemoveOwned 는 포장 목록과 해시가 같은 파일과 빈 포장 폴더만 지우고 사용자 파일·바뀐 파일·링크 대상은 남긴다', async () => {
    const work = temp()
    const staging = join(work, 'staging')
    const installed = join(work, 'installed')
    const outside = join(work, 'outside')
    const owned: Record<string, string> = {
      'owned.dat': 'owned',
      'resources/known.dat': 'known',
      'resources/nested/deep.dat': 'deep',
      'install-complete.txt': '0.2.6',
      'uninstallerIcon.ico': 'icon bytes'
    }
    for (const [rel, content] of Object.entries(owned)) {
      put(join(staging, rel), content)
      put(join(installed, rel), content)
    }
    put(join(installed, 'changed.dat'), 'user replace')
    put(join(installed, 'resources/notes.txt'), 'user notes')
    put(join(outside, 'known.dat'), 'known')
    symlinkSync(outside, join(installed, 'redirected'), 'junction')

    const records = await installedFiles(staging)
    records.push({ path: 'redirected/known.dat', sha256: digest('known') })
    const manifest = join(work, 'manifest.json')
    writeFileSync(manifest, JSON.stringify(records))

    const bad = join(work, 'bad.json')
    writeFileSync(bad, JSON.stringify([...records, { path: '../outside/known.dat', sha256: digest('known') }]))
    expect(guard('RemoveOwned', installed, bad).status).toBe(1)
    expect(existsSync(join(installed, 'owned.dat'))).toBe(true)
    expect(existsSync(join(installed, 'resources/known.dat'))).toBe(true)

    expect(guard('RemoveOwned', installed, manifest).status).toBe(0)
    for (const rel of Object.keys(owned)) expect(existsSync(join(installed, rel)), rel).toBe(false)
    expect(readFileSync(join(installed, 'changed.dat'), 'utf8')).toBe('user replace')
    expect(readFileSync(join(installed, 'resources/notes.txt'), 'utf8')).toBe('user notes')
    expect(readFileSync(join(outside, 'known.dat'), 'utf8')).toBe('known')
    expect(existsSync(join(installed, 'resources/nested'))).toBe(false)
    expect(existsSync(join(installed, 'resources'))).toBe(true)

    rmSync(join(installed, 'resources/notes.txt'))
    rmSync(join(installed, 'changed.dat'))
    expect(guard('RemoveOwned', installed, manifest).status).toBe(0)
    expect(existsSync(join(installed, 'resources'))).toBe(false)

    put(join(installed, 'owned.dat'), 'owned')
    expect(guard('RemoveOwned', installed, join(work, 'missing.json')).status).toBe(1)
    expect(existsSync(join(installed, 'owned.dat'))).toBe(true)
  })
})
