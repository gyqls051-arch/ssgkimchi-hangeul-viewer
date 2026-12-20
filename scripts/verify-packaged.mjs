#!/usr/bin/env node
/**
 * 패키징된(win-unpacked) 실제 앱을 띄워 asar→app:// 자산, updater 번들 및 고지 파일을 검증한다.
 * 실행: node scripts/verify-packaged.mjs [win-unpacked 폴더]  (기본 release/win-unpacked)
 * 파일은 argv(파일연결 경로)로 전달한다(패키지 모드는 SSGKIMCHI_OPEN_ON_START 미사용).
 */
import { _electron as electron } from 'playwright-core'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { verifyPackagedResources } from './packaged-resources.mjs'

const root = process.cwd()
const unpacked = resolve(process.argv[2] ?? join(root, 'release', 'win-unpacked'))
const resources = join(unpacked, 'resources')
const releasePolicy = JSON.parse(readFileSync(join(root, 'release-policy.json'), 'utf8'))
const exe = join(unpacked, releasePolicy.windows.productExecutable)

// 배포 고지·정책은 저장소 원본과, Electron·Chromium 고지는 이번에 포장한 런타임의 원문과 바이트까지 대조한다.
const electronPackage = join(root, 'node_modules', 'electron')
verifyPackagedResources({ unpacked, root, runtime: join(electronPackage, 'dist') })
const electronVersion = JSON.parse(readFileSync(join(electronPackage, 'package.json'), 'utf8')).version

// 뺀 라이브러리의 이름이나 고유 문자열이 앱 묶음에 남아 있으면 실패한다.
const removedMarkers = ['pptx-preview', 'echarts', 'zrender']
for (const name of readdirSync(resources, { recursive: true, withFileTypes: true })) {
  if (!name.isFile()) continue
  const bytes = readFileSync(join(name.parentPath, name.name))
  for (const marker of removedMarkers) {
    if (bytes.includes(marker)) throw new Error(`Packaged ${name.name} still contains ${marker}`)
  }
}
console.log(`OK   resources 에 ${removedMarkers.join(', ')} 없음`)

const signingRequired = releasePolicy.windows?.signing !== false

const appUpdate = readFileSync(join(resources, 'app-update.yml'), 'utf8')
if (signingRequired && !/^publisherName:(?:\s+.+|\s*\r?\n\s+-\s+.+)$/mu.test(appUpdate)) {
  throw new Error('Packaged app-update.yml has no publisherName')
}
if (/REPLACE_|CONFIGURE_|CHANGEME|TODO/iu.test(appUpdate)) {
  throw new Error('Packaged app-update.yml still contains a publisher placeholder')
}

const cases = [
  ['sample.pdf', '.pdf-page__canvas'],
  ['biz_plan.hwp', '.hwp-page svg'],
  ['sample.xlsx', '.xlsx-host table'],
  ['sample.docx', '.docx-host .docx-wrapper > *'],
  ['sample.pptx', '.pptx-slide__canvas']
]

let failed = 0
for (const [file, selector] of cases) {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  env.SSGKIMCHI_SKIP_EXIT_CONFIRM = '1' // 종료 확인 팝업 끔 (app.close 가 즉시 닫히도록)
  const app = await electron.launch({
    executablePath: exe,
    // 쓰던 설치본의 설정·최근 목록을 건드리지 않게 빈 프로필로 띄운다.
    args: [`--user-data-dir=${mkdtempSync(join(tmpdir(), 'ssgkimchi-packaged-'))}`, join(root, 'tests', 'fixtures', file)],
    env
  })
  try {
    const runtime = await app.evaluate(() => process.versions.electron)
    if (runtime !== electronVersion) {
      throw new Error(`Packaged Electron ${runtime} differs from installed ${electronVersion}`)
    }
    const win = await app.firstWindow()
    await win.waitForSelector(selector, { timeout: 45000 })
    console.log(`OK   ${file} → ${selector}`)
  } catch (error) {
    failed += 1
    console.error(`FAIL ${file} → ${selector}: ${error?.message ?? error}`)
  } finally {
    await app.close()
  }
}

console.log(failed === 0 ? 'PACKAGED VERIFY: ALL OK' : `PACKAGED VERIFY: ${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
