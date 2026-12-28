#!/usr/bin/env node
import { createHash } from 'node:crypto'
import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { dirname, join, posix, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const NOTICE_PATH = 'THIRD_PARTY_NOTICES.txt'
export const SBOM_PATH = 'sbom.cdx.json'
export const FONT_LICENSE_PATH = 'LIBERATION_FONTS_LICENSE.txt'
export const UI_FONT_LICENSE_PATH = 'PRETENDARD_FONT_LICENSE.txt'

/**
 * PDF.js 에 들어 있는 Liberation Sans 의 출처. 네 글꼴의 이름표에 적힌 값과 대조하며, 다르면 생성이 실패한다.
 * 소스는 2026-12-16 에 확인했다: 이 커밋의 SFD 수정 시각이 네 TTF 의 수정 시각과 초까지 같고,
 * 글리프 목록·문자표·글자 폭도 같다. 1.07.4 공식 묶음은 이보다 조금 앞선 커밋이다.
 */
export const LIBERATION = Object.freeze({
  version: 'Version 1.07.4',
  copyright:
    'Copyright (c) 2007 Red Hat, Inc. All rights reserved. LIBERATION is a trademark of Red Hat, Inc.',
  commit: 'b72da688058b451a9aef8baf0fc1d4ddc49060e5',
  sourceUrl:
    'https://github.com/liberationfonts/liberation-1.7-fonts/archive/b72da688058b451a9aef8baf0fc1d4ddc49060e5.tar.gz',
  /** 위 주소에서 받은 묶음. 릴리스마다 설치 파일과 함께 올리며, 크기나 해시가 다르면 게시하지 않는다. */
  sourceFile: 'liberation-1.7-fonts-b72da688058b451a9aef8baf0fc1d4ddc49060e5.tar.gz',
  sourceSize: 2946383,
  sourceSha256: 'ad2a32a3b44777dd08ae0b5479fa7d7febfcf93d1cc17deb69a731db07eac941',
  releasesUrl: 'https://github.com/gyqls051-arch/ssgkimchi-hangeul-viewer/releases',
  repositoryUrl: 'https://github.com/liberationfonts/liberation-1.7-fonts',
  officialSourceUrl:
    'https://src.fedoraproject.org/repo/pkgs/liberation-fonts/liberation-fonts-1.07.4.tar.gz/29e1482c6e568503138f7420597e635d/liberation-fonts-1.07.4.tar.gz'
})

const LOCK_PATH = 'package-lock.json'
const UI_FONT_PATH = 'src/renderer/src/assets/fonts/PretendardVariable.woff2'
const ELECTRON_PACKAGE_PATH = 'node_modules/electron'
const PDFJS_PACKAGE_PATH = 'node_modules/pdfjs-dist'
const RHWP_PACKAGE_PATH = 'node_modules/@rhwp/core'
const RHWP_CRATES_PATH = 'compliance/rhwp-core-crates.json'
const SILURUS_PACKAGE_PATH = 'node_modules/@silurus/ooxml'
const SILURUS_CRATES_PATH = 'compliance/silurus-ooxml-crates.json'
const LICENSE_FILE_PATTERN = /^(?:licen[cs]e|copying|notice)(?:$|[._-])/i

const ASSET_REFS = Object.freeze({
  chromium: 'asset:electron:chromium-runtime',
  foxitFonts: 'asset:pdfjs:foxit-standard-fonts',
  liberationFonts: 'asset:pdfjs:liberation-sans-fonts',
  cmaps: 'asset:pdfjs:adobe-cmaps',
  jbig2Decoder: 'asset:pdfjs:jbig2-decoder',
  openjpegDecoder: 'asset:pdfjs:openjpeg-decoder',
  uiFont: 'asset:app:pretendard-variable',
  rhwpWasm: 'asset:rhwp:rhwp-bg-wasm',
  silurusWasm: 'asset:silurus:pptx-parser-bg-wasm',
  silurusPresets: 'asset:silurus:preset-shape-definitions'
})

export const FREEWARE_LICENSE_TEXT = `싹싹김치 프리웨어 라이선스
(SsakSsak Kimchi Freeware License)

Copyright (c) 2026 싹싹김치 (SsakSsak Kimchi). All rights reserved.

제1조 (사용권)
저작권자는 사용자에게 본 소프트웨어를 무료로 사용할 수 있는
비독점적이고 양도 및 서브라이선스가 불가능한 권리를 부여합니다.
개인 및 조직 내부의 사용 모두 허용됩니다.

제2조 (배포)
본 소프트웨어의 공식 배포 경로는 https://www.ssakkimchi.com 및 각
프로그램의 공식 GitHub 릴리스 페이지입니다. 공식 경로에서 얻은
파일을 수정 없이 그대로 전달하는 것은 허용됩니다. 그 외 경로에서
배포되는 파일에 대해서는 무결성과 안전성을 보증하지 않습니다.

제3조 (금지 행위)
다음 행위는 허용되지 않습니다.
- 본 소프트웨어 또는 그 일부를 유료로 판매·재판매·재배포하는 행위
- 수정·변조한 파일을 원본인 것처럼 배포하는 행위
- 본 소프트웨어를 유료 상품 또는 서비스의 구성 요소로 포함·제공하는 행위
- 저작권자를 사칭하거나 출처를 허위로 표시하는 행위
- 소스 코드가 공개된 경우에도 본 라이선스가 허용한 범위를 넘는
  복제·수정·2차 저작물의 배포

제4조 (제3자 구성요소)
본 소프트웨어에 포함된 오픈소스 등 제3자 구성요소에는 각 구성요소의
라이선스가 적용되며, 그 내용은 동봉된 제3자 고지 파일
(THIRD_PARTY_LICENSES / THIRD_PARTY_NOTICES 등)을 따릅니다.
제3자 라이선스가 본 라이선스와 충돌하는 경우 해당 구성요소에는
제3자 라이선스가 우선합니다.

제5조 (보증의 부인 및 책임의 제한)
본 소프트웨어는 "있는 그대로(AS-IS)" 제공되며, 저작권자는 상품성·
특정 목적에의 적합성·비침해성 등 어떠한 명시적 또는 묵시적 보증도
하지 않습니다. 적용 법률이 허용하는 최대 범위에서 저작권자는 본
소프트웨어의 사용 또는 사용 불능으로 인해 발생하는 어떠한 손해에
대해서도 책임을 지지 않습니다.

제6조 (준거법)
본 라이선스는 대한민국 법령에 따라 해석·적용됩니다.
`

function fail(message) {
  throw new Error(`[compliance] ${message}`)
}

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0
}

function absolutePath(repositoryPath) {
  const absolute = resolve(REPO_ROOT, repositoryPath)
  if (absolute !== REPO_ROOT && !absolute.startsWith(`${REPO_ROOT}${sep}`)) {
    fail(`path escapes repository: ${repositoryPath}`)
  }
  return absolute
}

function readRequiredBuffer(repositoryPath) {
  try {
    return readFileSync(absolutePath(repositoryPath))
  } catch (error) {
    fail(`cannot read ${repositoryPath}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function readRequiredText(repositoryPath) {
  return normalizeText(readRequiredBuffer(repositoryPath).toString('utf8'))
}

function readJson(repositoryPath) {
  try {
    return JSON.parse(readRequiredText(repositoryPath))
  } catch (error) {
    fail(`invalid JSON in ${repositoryPath}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function normalizeText(value) {
  return value.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
}

function textBlock(value) {
  return normalizeText(value).replace(/\n+$/g, '')
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

function hashFiles(repositoryPaths) {
  const hash = createHash('sha256')
  for (const repositoryPath of [...repositoryPaths].sort()) {
    const bytes = readRequiredBuffer(repositoryPath)
    hash.update(repositoryPath, 'utf8')
    hash.update('\0')
    hash.update(String(bytes.length), 'utf8')
    hash.update('\0')
    hash.update(bytes)
    hash.update('\0')
  }
  return hash.digest('hex')
}

function listFiles(repositoryDirectory, predicate) {
  const directory = absolutePath(repositoryDirectory)
  let entries
  try {
    entries = readdirSync(directory, { withFileTypes: true })
  } catch (error) {
    fail(`cannot list ${repositoryDirectory}: ${error instanceof Error ? error.message : String(error)}`)
  }

  return entries
    .filter((entry) => {
      if (!predicate(entry.name)) return false
      if (entry.isFile()) return true
      if (!entry.isSymbolicLink()) return false
      try {
        return statSync(join(directory, entry.name)).isFile()
      } catch {
        return false
      }
    })
    .map((entry) => posix.join(repositoryDirectory, entry.name))
    .sort()
}

function packageNameFromPath(packagePath) {
  const marker = 'node_modules/'
  const index = packagePath.lastIndexOf(marker)
  if (index < 0) fail(`unsupported lockfile package path: ${packagePath}`)
  const suffix = packagePath.slice(index + marker.length)
  const parts = suffix.split('/')
  const name = suffix.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
  if (!name || name.includes('..')) fail(`invalid package name derived from ${packagePath}`)
  return name
}

function npmPurl(name, version) {
  const encodedName = name
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/')
  return `pkg:npm/${encodedName}@${encodeURIComponent(version)}`
}

function packageBomRef(name, version, packagePath) {
  return `npm:${name}@${version}:${packagePath}`
}

function dependencyDeclarations(record) {
  const declarations = new Map()
  const priorities = { required: 0, optional: 1, peer: 2, 'optional-peer': 3 }

  const add = (field, kind) => {
    const value = record[field]
    if (!value || typeof value !== 'object' || Array.isArray(value)) return
    for (const name of Object.keys(value).sort()) {
      const previous = declarations.get(name)
      if (!previous || priorities[kind] < priorities[previous.kind]) {
        declarations.set(name, { name, kind })
      }
    }
  }

  add('dependencies', 'required')
  add('optionalDependencies', 'optional')

  const peers = record.peerDependencies
  if (peers && typeof peers === 'object' && !Array.isArray(peers)) {
    for (const name of Object.keys(peers).sort()) {
      if (declarations.has(name)) continue
      const optional = record.peerDependenciesMeta?.[name]?.optional === true
      declarations.set(name, { name, kind: optional ? 'optional-peer' : 'peer' })
    }
  }

  return [...declarations.values()].sort((left, right) => compareText(left.name, right.name))
}

function resolveLockedDependency(packages, parentPath, dependencyName) {
  if (
    typeof dependencyName !== 'string' ||
    dependencyName.length === 0 ||
    dependencyName.includes('\\') ||
    dependencyName.split('/').includes('..')
  ) {
    fail(`invalid dependency name ${JSON.stringify(dependencyName)} under ${parentPath || '<root>'}`)
  }

  let cursor = parentPath
  while (true) {
    const candidate = posix.join(cursor, 'node_modules', dependencyName)
    if (Object.hasOwn(packages, candidate)) return candidate
    if (cursor === '') break
    const parent = posix.dirname(cursor)
    cursor = parent === '.' || parent === cursor ? '' : parent
  }
  return null
}

function collectProductionClosure(packages, rootRecord) {
  const rootDependencies = rootRecord.dependencies
  if (!rootDependencies || typeof rootDependencies !== 'object' || Array.isArray(rootDependencies)) {
    fail('package-lock root record has no dependencies object')
  }

  const directPaths = []
  for (const name of Object.keys(rootDependencies).sort()) {
    const packagePath = resolveLockedDependency(packages, '', name)
    if (!packagePath) fail(`root production dependency is missing from lockfile: ${name}`)
    directPaths.push(packagePath)
  }

  const closure = new Set()
  const unresolved = []
  const queue = [...directPaths]

  while (queue.length > 0) {
    queue.sort()
    const packagePath = queue.shift()
    if (closure.has(packagePath)) continue
    closure.add(packagePath)

    const record = packages[packagePath]
    if (!record || typeof record !== 'object') fail(`missing lockfile record for ${packagePath}`)

    for (const declaration of dependencyDeclarations(record)) {
      const resolvedPath = resolveLockedDependency(packages, packagePath, declaration.name)
      if (resolvedPath) {
        if (!closure.has(resolvedPath)) queue.push(resolvedPath)
        continue
      }

      if (declaration.kind === 'required') {
        fail(`required dependency ${declaration.name} of ${packagePath} is missing from lockfile`)
      }
      unresolved.push({
        parentPath: packagePath,
        name: declaration.name,
        kind: declaration.kind
      })
    }
  }

  unresolved.sort((left, right) =>
    compareText(
      `${left.parentPath}\0${left.name}\0${left.kind}`,
      `${right.parentPath}\0${right.name}\0${right.kind}`
    )
  )
  return { closure, directPaths, unresolved }
}

function isPlatformConstrainedOptional(record) {
  return (
    record.optional === true &&
    ['os', 'cpu', 'libc'].some(
      (field) => Array.isArray(record[field]) && record[field].length > 0
    )
  )
}

function packageLicenseFiles(packagePath, record) {
  // Platform-constrained optional packages are represented on every host by lock metadata,
  // but npm extracts only matching variants. Omitting just those host-specific texts keeps
  // checked output stable while preserving available licenses for platform-neutral optionals.
  if (isPlatformConstrainedOptional(record)) return []

  const directory = absolutePath(packagePath)
  if (!existsSync(directory)) fail(`installed production package is missing: ${packagePath}`)

  return listFiles(packagePath, (name) => LICENSE_FILE_PATTERN.test(name)).map((repositoryPath) => {
    const content = readRequiredText(repositoryPath)
    return {
      path: repositoryPath,
      sha256: sha256(Buffer.from(content, 'utf8')),
      content
    }
  })
}

function readInstalledManifest(packagePath, record) {
  if (isPlatformConstrainedOptional(record)) return null
  const manifestPath = posix.join(packagePath, 'package.json')
  if (!existsSync(absolutePath(manifestPath))) fail(`installed package manifest is missing: ${manifestPath}`)
  const manifest = readJson(manifestPath)
  if (manifest.version !== record.version) {
    fail(
      `installed version mismatch for ${packagePath}: lock=${record.version}, installed=${String(manifest.version)}`
    )
  }
  return manifest
}

function parseIntegrity(integrity) {
  if (typeof integrity !== 'string') return null
  for (const token of integrity.trim().split(/\s+/)) {
    const match = /^(sha(?:256|384|512))-(.+)$/i.exec(token)
    if (!match) continue
    const bytes = Buffer.from(match[2], 'base64')
    if (bytes.length === 0) continue
    return {
      alg: match[1].toUpperCase().replace('SHA', 'SHA-'),
      content: bytes.toString('hex').toUpperCase()
    }
  }
  return null
}

function licenseChoice(license) {
  if (typeof license !== 'string' || license.length === 0 || license === 'NOASSERTION') {
    return [{ license: { name: 'NOASSERTION' } }]
  }
  if (/^[A-Za-z0-9.+-]+$/.test(license)) return [{ license: { id: license } }]
  return [{ expression: license }]
}

function extractRhwpCrateTable(readme) {
  const normalized = normalizeText(readme)
  const sectionStart = normalized.indexOf('## Third-Party Licenses')
  if (sectionStart < 0) fail('@rhwp/core README has no Third-Party Licenses section')
  const sectionEnd = normalized.indexOf('\n## ', sectionStart + 3)
  const section = normalized.slice(sectionStart, sectionEnd < 0 ? undefined : sectionEnd)
  const lines = section.split('\n')
  const tableStart = lines.findIndex((line) => line.startsWith('| 크레이트'))
  if (tableStart < 0) fail('@rhwp/core README third-party crate table is missing')
  const table = []
  for (const line of lines.slice(tableStart)) {
    if (!line.startsWith('|')) break
    table.push(line)
  }
  if (table.length < 3) fail('@rhwp/core README third-party crate table is incomplete')
  return table.join('\n')
}

/** TTF 이름표(name)에서 Windows 영어 항목을 읽는다. 0 = 저작권, 5 = 버전. */
export function readFontName(font, nameId) {
  const tables = font.readUInt16BE(4)
  for (let index = 0; index < tables; index += 1) {
    const entry = 12 + index * 16
    if (font.toString('latin1', entry, entry + 4) !== 'name') continue
    const table = font.readUInt32BE(entry + 8)
    const strings = table + font.readUInt16BE(table + 4)
    for (let item = 0; item < font.readUInt16BE(table + 2); item += 1) {
      const record = table + 6 + item * 12
      if (font.readUInt16BE(record) !== 3 || font.readUInt16BE(record + 6) !== nameId) continue
      const start = strings + font.readUInt16BE(record + 10)
      return Buffer.from(font.subarray(start, start + font.readUInt16BE(record + 8)))
        .swap16()
        .toString('utf16le')
    }
  }
  return null
}

function loadLiberationFonts(paths) {
  return paths.map((path) => {
    const font = readRequiredBuffer(path)
    if (
      readFontName(font, 5) !== LIBERATION.version ||
      readFontName(font, 0) !== LIBERATION.copyright
    ) {
      fail(`${path} is not the reviewed Liberation Sans ${LIBERATION.version}; find its matching source first`)
    }
    return { name: posix.basename(path), sha256: sha256(font) }
  })
}

/** scripts/collect-rhwp-crates.mjs 가 모아 커밋한 크레이트 증빙. 설치된 WASM 과 다르면 쓰지 않는다. */
function loadRhwpCrates(rhwpVersion, wasmSha256) {
  const evidence = readJson(RHWP_CRATES_PATH)
  if (evidence.package !== `@rhwp/core@${rhwpVersion}` || evidence.wasmSha256 !== wasmSha256) {
    fail(`${RHWP_CRATES_PATH} does not match the installed @rhwp/core; run node scripts/collect-rhwp-crates.mjs`)
  }
  for (const crate of evidence.crates) {
    if (!crate.license || crate.licenseFiles.length === 0) fail(`crate license evidence is missing: ${crate.name}`)
    for (const file of crate.licenseFiles) {
      const text = evidence.licenseTexts[file.sha256]
      if (typeof text !== 'string' || sha256(Buffer.from(text, 'utf8')) !== file.sha256) {
        fail(`crate license text is missing or altered: ${crate.name}/${file.name}`)
      }
    }
  }
  return evidence
}

/** scripts/collect-silurus-crates.mjs 가 모아 커밋한 @silurus/ooxml 증빙. 설치된 파일과 다르면 쓰지 않는다. */
function loadSilurusCrates(silurusVersion, wasmSha256, licenseSha256, noticesSha256) {
  const evidence = readJson(SILURUS_CRATES_PATH)
  if (
    evidence.package !== `@silurus/ooxml@${silurusVersion}` ||
    evidence.wasmSha256 !== wasmSha256 ||
    evidence.licenseSha256 !== licenseSha256 ||
    evidence.noticesSha256 !== noticesSha256
  ) {
    fail(
      `${SILURUS_CRATES_PATH} does not match the installed @silurus/ooxml; run node scripts/collect-silurus-crates.mjs`
    )
  }
  const preset = evidence.presetDefinitions
  if (
    !preset ||
    preset.license !== 'MPL-2.0' ||
    typeof preset.licenseText !== 'string' ||
    sha256(Buffer.from(preset.licenseText, 'utf8')) !== preset.licenseSha256
  ) {
    fail(`${SILURUS_CRATES_PATH} is missing verified MPL-2.0 preset license evidence`)
  }
  for (const crate of evidence.crates) {
    if (!crate.license || crate.licenseFiles.length === 0) {
      fail(`silurus crate license evidence is missing: ${crate.name}`)
    }
    for (const file of crate.licenseFiles) {
      const text = evidence.licenseTexts[file.sha256]
      if (typeof text !== 'string' || sha256(Buffer.from(text, 'utf8')) !== file.sha256) {
        fail(`silurus crate license text is missing or altered: ${crate.name}/${file.name}`)
      }
    }
  }
  return evidence
}

function cratePurl(crate) {
  return `pkg:cargo/${crate.name}@${crate.version}`
}

function deterministicUuid(hexDigest) {
  const bytes = Buffer.from(hexDigest.slice(0, 32), 'hex')
  bytes[6] = (bytes[6] & 0x0f) | 0x50
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = bytes.toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** scripts/copy-pdfjs-assets.mjs 가 앱에 넣는 PDF.js 그림 디코더 하나(wasm, 대신 쓰는 JS)와 라이선스 원문 두 개 */
function loadPdfjsDecoder({ key, id, name, licenseName, version }) {
  const directory = `${PDFJS_PACKAGE_PATH}/wasm`
  const [license, buildLicense] = [`LICENSE_${id.toUpperCase()}`, `LICENSE_PDFJS_${id.toUpperCase()}`].map((file) => {
    const path = `${directory}/${file}`
    const text = readRequiredText(path)
    return { path, text, sha256: sha256(Buffer.from(text, 'utf8')) }
  })
  return {
    key,
    bomRef: ASSET_REFS[key],
    type: 'file',
    name,
    version,
    ownerPath: PDFJS_PACKAGE_PATH,
    hash: hashFiles([`${directory}/${id}.wasm`, `${directory}/${id}_nowasm_fallback.js`]),
    hashScope: `${id}.wasm and ${id}_nowasm_fallback.js`,
    licenseName,
    licensePath: license.path,
    licenseSha256: license.sha256,
    licenseText: license.text,
    buildLicense
  }
}

function loadAssets(pdfjsVersion, rhwpVersion, silurusVersion, electronVersion) {
  const foxitLicensePath = `${PDFJS_PACKAGE_PATH}/standard_fonts/LICENSE_FOXIT`
  const liberationLicensePath = `${PDFJS_PACKAGE_PATH}/standard_fonts/LICENSE_LIBERATION`
  const cmapLicensePath = `${PDFJS_PACKAGE_PATH}/cmaps/LICENSE`
  const rhwpWasmPath = `${RHWP_PACKAGE_PATH}/rhwp_bg.wasm`
  const rhwpReadmePath = `${RHWP_PACKAGE_PATH}/README.md`
  const silurusWasmPath = `${SILURUS_PACKAGE_PATH}/dist/pptx_parser_bg.wasm`
  const silurusLicensePath = `${SILURUS_PACKAGE_PATH}/LICENSE`
  const silurusNoticesPath = `${SILURUS_PACKAGE_PATH}/THIRD_PARTY_NOTICES.md`
  const chromiumNoticePath = `${ELECTRON_PACKAGE_PATH}/dist/LICENSES.chromium.html`

  const foxitFiles = listFiles(`${PDFJS_PACKAGE_PATH}/standard_fonts`, (name) => /^Foxit.*\.pfb$/.test(name))
  const liberationFiles = listFiles(
    `${PDFJS_PACKAGE_PATH}/standard_fonts`,
    (name) => /^LiberationSans.*\.ttf$/.test(name)
  )
  const cmapFiles = listFiles(`${PDFJS_PACKAGE_PATH}/cmaps`, (name) => name.endsWith('.bcmap'))
  if (foxitFiles.length === 0 || liberationFiles.length === 0 || cmapFiles.length === 0) {
    fail('PDF.js font or CMap assets are missing from node_modules')
  }

  const foxitLicense = readRequiredText(foxitLicensePath)
  const liberationLicense = readRequiredText(liberationLicensePath)
  const cmapLicense = readRequiredText(cmapLicensePath)
  const uiFontLicense = readRequiredText(UI_FONT_LICENSE_PATH)
  const rhwpWasm = readRequiredBuffer(rhwpWasmPath)
  const rhwpReadme = readRequiredText(rhwpReadmePath)
  const silurusWasm = readRequiredBuffer(silurusWasmPath)
  const silurusLicense = `${textBlock(readRequiredText(silurusLicensePath))}\n`
  const silurusNotices = `${textBlock(readRequiredText(silurusNoticesPath))}\n`
  const silurusPresetEvidence = readJson(SILURUS_CRATES_PATH).presetDefinitions
  // 존재 검증만 한다. LICENSES.chromium.html 은 Electron dist 플랫폼 빌드마다
  // 바이트가 달라(Windows/Linux 해시 불일치 확인) 생성 출력에 해시를 박으면
  // 어느 호스트에서 --check 를 돌려도 stale 판정이 난다.
  readRequiredBuffer(chromiumNoticePath)

  return [
    {
      key: 'chromium',
      bomRef: ASSET_REFS.chromium,
      type: 'framework',
      name: 'Chromium runtime embedded in Electron',
      version: `bundled with Electron ${electronVersion}`,
      ownerPath: ELECTRON_PACKAGE_PATH,
      licenseName: 'Multiple licenses; see LICENSES.chromium.html',
      noticePath: chromiumNoticePath,
      scopeNote:
        'Chromium and its internal third-party components are not expanded into npm components; the Electron runtime notice is authoritative.'
    },
    {
      key: 'foxitFonts',
      bomRef: ASSET_REFS.foxitFonts,
      type: 'file',
      name: 'PDF.js Foxit standard fonts',
      version: pdfjsVersion,
      ownerPath: PDFJS_PACKAGE_PATH,
      hash: hashFiles(foxitFiles),
      hashScope: `${foxitFiles.length} Foxit .pfb files`,
      licenseName: 'PDFium Foxit font redistribution terms',
      licensePath: foxitLicensePath,
      licenseSha256: sha256(Buffer.from(foxitLicense, 'utf8')),
      licenseText: foxitLicense
    },
    {
      key: 'liberationFonts',
      bomRef: ASSET_REFS.liberationFonts,
      type: 'file',
      name: 'PDF.js Liberation Sans standard fonts',
      version: '1.07.4',
      copyright: LIBERATION.copyright,
      sourceUrl: LIBERATION.sourceUrl,
      fonts: loadLiberationFonts(liberationFiles),
      ownerPath: PDFJS_PACKAGE_PATH,
      hash: hashFiles(liberationFiles),
      hashScope: `${liberationFiles.length} Liberation Sans .ttf files`,
      licenseName: 'Liberation Fonts license (GPL-2.0 with font exceptions)',
      licensePath: liberationLicensePath,
      licenseSha256: sha256(Buffer.from(liberationLicense, 'utf8')),
      licenseText: liberationLicense
    },
    {
      key: 'cmaps',
      bomRef: ASSET_REFS.cmaps,
      type: 'file',
      name: 'PDF.js Adobe CMaps',
      version: pdfjsVersion,
      ownerPath: PDFJS_PACKAGE_PATH,
      hash: hashFiles(cmapFiles),
      hashScope: `${cmapFiles.length} .bcmap files`,
      licenseName: 'Adobe CMap redistribution terms',
      licensePath: cmapLicensePath,
      licenseSha256: sha256(Buffer.from(cmapLicense, 'utf8')),
      licenseText: cmapLicense
    },
    loadPdfjsDecoder({
      key: 'jbig2Decoder',
      id: 'jbig2',
      name: 'PDF.js JBIG2 and CCITT fax image decoder (PDFium)',
      licenseName: 'PDFium license (BSD-3-Clause and Apache-2.0); PDF.js build under Apache-2.0',
      version: pdfjsVersion
    }),
    loadPdfjsDecoder({
      key: 'openjpegDecoder',
      id: 'openjpeg',
      name: 'PDF.js JPEG 2000 image decoder (OpenJPEG)',
      licenseName: 'BSD-2-Clause (OpenJPEG and PDF.js build)',
      version: pdfjsVersion
    }),
    {
      key: 'uiFont',
      bomRef: ASSET_REFS.uiFont,
      type: 'file',
      name: 'Pretendard Variable (application interface font)',
      version: '1.3.9',
      copyright: 'Copyright (c) 2021, Kil Hyung-jin (https://github.com/orioncactus/pretendard)',
      // npm 패키지가 아니라 저장소에 넣은 파일이다. SBOM 에서는 앱이 직접 물고 있다
      ownerPath: '',
      hash: sha256(readRequiredBuffer(UI_FONT_PATH)),
      hashScope: 'PretendardVariable.woff2',
      licenseName: 'SIL Open Font License 1.1',
      licensePath: UI_FONT_LICENSE_PATH,
      licenseSha256: sha256(Buffer.from(uiFontLicense, 'utf8')),
      licenseText: uiFontLicense
    },
    {
      key: 'rhwpWasm',
      bomRef: ASSET_REFS.rhwpWasm,
      type: 'file',
      name: '@rhwp/core WebAssembly module',
      version: rhwpVersion,
      ownerPath: RHWP_PACKAGE_PATH,
      hash: sha256(rhwpWasm),
      hashScope: 'rhwp_bg.wasm',
      licenseName: 'See @rhwp/core and embedded Rust crate scope limitation',
      sourcePath: rhwpWasmPath,
      readmePath: rhwpReadmePath,
      readmeSha256: sha256(Buffer.from(rhwpReadme, 'utf8')),
      crateTable: extractRhwpCrateTable(rhwpReadme),
      scopeNote:
        'Crates come from the Cargo.lock of the npm release commit. The list is a conservative superset that also contains build-time crates; only crates marked "confirmed in WASM" were observed as path strings inside the binary.'
    },
    {
      key: 'silurusWasm',
      bomRef: ASSET_REFS.silurusWasm,
      type: 'file',
      name: '@silurus/ooxml PPTX WebAssembly parser module',
      version: silurusVersion,
      ownerPath: SILURUS_PACKAGE_PATH,
      hash: sha256(silurusWasm),
      hashScope: 'dist/pptx_parser_bg.wasm',
      licenseName: 'MIT (see @silurus/ooxml and embedded Rust crate disclosure)',
      sourcePath: silurusWasmPath,
      licensePath: silurusLicensePath,
      licenseSha256: sha256(Buffer.from(silurusLicense, 'utf8')),
      noticesPath: silurusNoticesPath,
      noticesSha256: sha256(Buffer.from(silurusNotices, 'utf8')),
      noticesText: silurusNotices,
      scopeNote:
        'Rust crates for pptx-parser come from Cargo.lock at the tagged release commit of @silurus/ooxml. The list is a conservative superset; crates marked "confirmed in WASM" were observed as path strings inside pptx_parser_bg.wasm.'
    },
    {
      key: 'silurusPresets',
      bomRef: ASSET_REFS.silurusPresets,
      type: 'file',
      name: 'DrawingML preset shape definitions (LibreOffice / ECMA-376)',
      version: silurusVersion,
      ownerPath: SILURUS_PACKAGE_PATH,
      sourceUrl: silurusPresetEvidence.sourceUrl,
      licenseName: 'MPL-2.0',
      licensePath: `${SILURUS_CRATES_PATH}#presetDefinitions`,
      licenseSha256: silurusPresetEvidence.licenseSha256,
      licenseText: silurusPresetEvidence.licenseText,
      scopeNote:
        'Compiled into @silurus/ooxml preset geometry data from LibreOffice presetShapeDefinitions.xml (MPL-2.0). Source XML is available unchanged at the referenced LibreOffice repository commit.'
    }
  ]
}

function assertMatchingStringMap(label, manifestValue, lockValue) {
  if (
    !manifestValue ||
    typeof manifestValue !== 'object' ||
    Array.isArray(manifestValue) ||
    !lockValue ||
    typeof lockValue !== 'object' ||
    Array.isArray(lockValue)
  ) {
    fail(`${label} must exist in both package.json and package-lock.json`)
  }

  const names = [...new Set([...Object.keys(manifestValue), ...Object.keys(lockValue)])].sort()
  for (const name of names) {
    if (manifestValue[name] !== lockValue[name]) {
      fail(
        `${label} drift for ${name}: package.json=${JSON.stringify(manifestValue[name])}, package-lock.json=${JSON.stringify(lockValue[name])}`
      )
    }
  }
}

export function loadComplianceInventory() {
  const lockBuffer = readRequiredBuffer(LOCK_PATH)
  let lock
  try {
    lock = JSON.parse(lockBuffer.toString('utf8'))
  } catch (error) {
    fail(`invalid JSON in ${LOCK_PATH}: ${error instanceof Error ? error.message : String(error)}`)
  }

  if (lock.lockfileVersion !== 3 || !lock.packages || typeof lock.packages !== 'object') {
    fail('package-lock.json must be a lockfileVersion 3 file with a packages object')
  }
  const packages = lock.packages
  const rootRecord = packages['']
  if (!rootRecord || typeof rootRecord !== 'object') fail('package-lock root package record is missing')
  if (typeof rootRecord.name !== 'string' || typeof rootRecord.version !== 'string') {
    fail('package-lock root package name/version is missing')
  }

  const packageManifest = readJson('package.json')
  if (packageManifest.name !== rootRecord.name || packageManifest.version !== rootRecord.version) {
    fail(
      `package identity drift: package.json=${String(packageManifest.name)}@${String(packageManifest.version)}, package-lock.json=${rootRecord.name}@${rootRecord.version}`
    )
  }
  assertMatchingStringMap('production dependencies', packageManifest.dependencies, rootRecord.dependencies)

  const manifestElectron = packageManifest.devDependencies?.electron
  const lockElectron = rootRecord.devDependencies?.electron
  if (typeof manifestElectron !== 'string' || manifestElectron !== lockElectron) {
    fail(
      `Electron declaration drift: package.json=${JSON.stringify(manifestElectron)}, package-lock.json=${JSON.stringify(lockElectron)}`
    )
  }

  const production = collectProductionClosure(packages, rootRecord)
  const electronRecord = packages[ELECTRON_PACKAGE_PATH]
  if (!electronRecord || typeof electronRecord !== 'object') {
    fail('Electron must be present in package-lock.json as the shipped runtime')
  }
  if (typeof electronRecord.version !== 'string') fail('Electron lock record has no version')
  if (manifestElectron !== electronRecord.version) {
    fail(
      `Electron must be pinned to the shipped lock version: declared=${manifestElectron}, locked=${electronRecord.version}`
    )
  }

  const electronVersionPath = `${ELECTRON_PACKAGE_PATH}/dist/version`
  const installedElectronVersion = textBlock(readRequiredText(electronVersionPath)).trim()
  if (installedElectronVersion !== electronRecord.version) {
    fail(
      `Electron runtime version mismatch: lock=${electronRecord.version}, dist=${installedElectronVersion}`
    )
  }

  const allPaths = [...production.closure]
  if (!production.closure.has(ELECTRON_PACKAGE_PATH)) allPaths.push(ELECTRON_PACKAGE_PATH)
  allPaths.sort()
  const allPathSet = new Set(allPaths)

  const packageEntries = allPaths.map((packagePath) => {
    const record = packages[packagePath]
    if (!record || typeof record !== 'object' || typeof record.version !== 'string') {
      fail(`invalid package record for ${packagePath}`)
    }
    const manifest = readInstalledManifest(packagePath, record)
    const derivedName = packageNameFromPath(packagePath)
    const name = typeof manifest?.name === 'string' ? manifest.name : derivedName
    const license =
      typeof record.license === 'string'
        ? record.license
        : typeof manifest?.license === 'string'
          ? manifest.license
          : 'NOASSERTION'
    const purl = npmPurl(name, record.version)

    return {
      packagePath,
      name,
      version: record.version,
      purl,
      bomRef: packageBomRef(name, record.version, packagePath),
      license,
      integrity: typeof record.integrity === 'string' ? record.integrity : null,
      integrityHash: parseIntegrity(record.integrity),
      resolved: typeof record.resolved === 'string' ? record.resolved : null,
      optional: record.optional === true,
      platformConstrainedOptional: isPlatformConstrainedOptional(record),
      devFlag: record.dev === true,
      scope: production.closure.has(packagePath) ? 'declared-production-closure' : 'shipped-electron-runtime',
      licenseFiles: packageLicenseFiles(packagePath, record),
      dependencies:
        packagePath === ELECTRON_PACKAGE_PATH
          ? []
          : dependencyDeclarations(record)
              .map((declaration) => ({
                ...declaration,
                packagePath: resolveLockedDependency(packages, packagePath, declaration.name)
              }))
              .filter((dependency) => dependency.packagePath && allPathSet.has(dependency.packagePath))
    }
  })

  const byPath = new Map(packageEntries.map((entry) => [entry.packagePath, entry]))
  for (const entry of packageEntries) {
    entry.dependencies = entry.dependencies
      .map((dependency) => ({
        name: dependency.name,
        kind: dependency.kind,
        packagePath: dependency.packagePath,
        bomRef: byPath.get(dependency.packagePath)?.bomRef
      }))
      .filter((dependency) => typeof dependency.bomRef === 'string')
      .sort((left, right) => compareText(left.bomRef, right.bomRef))
  }

  const pdfjs = byPath.get(PDFJS_PACKAGE_PATH)
  const rhwp = byPath.get(RHWP_PACKAGE_PATH)
  const silurus = byPath.get(SILURUS_PACKAGE_PATH)
  const electron = byPath.get(ELECTRON_PACKAGE_PATH)
  if (!pdfjs || !rhwp || !silurus || !electron) {
    fail('required PDF.js, @rhwp/core, @silurus/ooxml, or Electron component is outside the compliance inventory')
  }
  const assets = loadAssets(pdfjs.version, rhwp.version, silurus.version, electron.version)
  const rhwpCrates = loadRhwpCrates(rhwp.version, assets.find((asset) => asset.key === 'rhwpWasm').hash)
  const silurusWasmAsset = assets.find((asset) => asset.key === 'silurusWasm')
  const silurusCrates = loadSilurusCrates(
    silurus.version,
    silurusWasmAsset.hash,
    silurusWasmAsset.licenseSha256,
    silurusWasmAsset.noticesSha256
  )

  const fingerprint = sha256(
    Buffer.from(
      JSON.stringify({
        lockSha256: sha256(lockBuffer),
        packages: packageEntries.map((entry) => ({
          path: entry.packagePath,
          integrity: entry.integrity,
          license: entry.license,
          licenseFiles: entry.licenseFiles.map((file) => ({ path: file.path, sha256: file.sha256 }))
        })),
        assets: assets.map((asset) => ({
          ref: asset.bomRef,
          hash: asset.hash ?? null,
          noticeSha256: asset.noticeSha256 ?? asset.noticesSha256 ?? null,
          licenseSha256: asset.licenseSha256 ?? null,
          buildLicenseSha256: asset.buildLicense?.sha256 ?? null,
          readmeSha256: asset.readmeSha256 ?? null
        })),
        rhwpCratesSha256: sha256(Buffer.from(readRequiredText(RHWP_CRATES_PATH), 'utf8')),
        silurusCratesSha256: sha256(Buffer.from(readRequiredText(SILURUS_CRATES_PATH), 'utf8')),
        liberationSource: LIBERATION.sourceUrl,
        liberationSourceSha256: LIBERATION.sourceSha256
      }),
      'utf8'
    )
  )

  return {
    lock,
    lockSha256: sha256(lockBuffer),
    root: {
      name: rootRecord.name,
      version: rootRecord.version,
      purl: npmPurl(rootRecord.name, rootRecord.version),
      bomRef: `app:${rootRecord.name}@${rootRecord.version}`
    },
    packages: packageEntries,
    byPath,
    assets,
    rhwpCrates,
    silurusCrates,
    productionDirectPaths: production.directPaths,
    unresolved: production.unresolved,
    fingerprint,
    serialNumber: `urn:uuid:${deterministicUuid(fingerprint)}`
  }
}

function renderAssetLicense(lines, title, asset) {
  lines.push('='.repeat(78))
  lines.push(title)
  lines.push('='.repeat(78))
  lines.push(`Component: ${asset.name} (${asset.version})`)
  lines.push(`Asset digest (SHA-256): ${asset.hash}`)
  lines.push(`Digest scope: ${asset.hashScope}`)
  if (asset.copyright) lines.push(asset.copyright)
  if (asset.sourceUrl) lines.push(`Corresponding source: ${asset.sourceUrl} (details: ${FONT_LICENSE_PATH})`)
  lines.push(`License source: ${asset.licensePath}`)
  lines.push(`License text SHA-256: ${asset.licenseSha256}`)
  lines.push('')
  lines.push(`----- BEGIN ${asset.licensePath} -----`)
  lines.push(textBlock(asset.licenseText))
  lines.push(`----- END ${asset.licensePath} -----`)
  lines.push('')
  if (!asset.buildLicense) return
  lines.push(`Build license source: ${asset.buildLicense.path}`)
  lines.push(`Build license text SHA-256: ${asset.buildLicense.sha256}`)
  lines.push('')
  lines.push(`----- BEGIN ${asset.buildLicense.path} -----`)
  lines.push(textBlock(asset.buildLicense.text))
  lines.push(`----- END ${asset.buildLicense.path} -----`)
  lines.push('')
}

/** 앱과 함께 배포하고 프로그램 정보 창에서 보여 주는 Liberation Sans 전용 고지 */
export function generateFontLicense(inventory = loadComplianceInventory()) {
  const liberation = inventory.assets.find((asset) => asset.key === 'liberationFonts')
  const width = Math.max(...liberation.fonts.map((font) => font.name.length))
  return [
    'LIBERATION SANS 글꼴 라이선스와 소스 안내',
    '',
    '자동으로 만든 파일입니다. 다시 만들기: node scripts/generate-third-party-notices.mjs',
    '',
    '1. 들어 있는 글꼴',
    '',
    '글꼴이 들어 있지 않은 PDF 를 보여 줄 때 쓰는 대체 글꼴입니다. PDF.js 가 배포한 파일을 고치지 않고 넣었습니다.',
    '',
    `글꼴 안에 적힌 버전: ${LIBERATION.version}`,
    `글꼴 안에 적힌 저작권: ${LIBERATION.copyright}`,
    '',
    '파일 (SHA-256):',
    ...liberation.fonts.map((font) => `  ${font.name.padEnd(width)}  ${font.sha256}`),
    '',
    '2. 이용 조건',
    '',
    'GNU General Public License 버전 2 에 두 가지 특별 조항(원문에서는 예외)을 더한 조건입니다. 아래 3항 뒤에 전문이 있습니다.',
    '  (a) 이 글꼴을 문서에 넣었다는 이유만으로 그 문서가 GPL 의 적용을 받지는 않습니다.',
    '  (b) 글꼴을 물리적인 제품에 넣어 배포하면, 받는 사람이 소스를 보고 고쳐 같은 제품에 다시 설치할 수 있어야 합니다.',
    '위 두 줄은 내용을 짧게 옮긴 것이며, 효력은 영어 원문에 있습니다.',
    '이 조건은 글꼴 네 개에만 적용되며 앱의 나머지 부분에는 각자의 조건이 적용됩니다.',
    '',
    '3. 글꼴 소스',
    '',
    '들어 있는 글꼴과 짝이 맞는 소스(FontForge SFD 와 빌드 스크립트):',
    `  ${LIBERATION.sourceUrl}`,
    `  저장소: ${LIBERATION.repositoryUrl}`,
    `  커밋:   ${LIBERATION.commit}`,
    '',
    '같은 소스 묶음을 이 앱의 릴리스 페이지에도 설치 파일과 함께 올립니다(v0.2.2 까지의 릴리스에는 없습니다):',
    `  ${LIBERATION.releasesUrl}`,
    `  파일:    ${LIBERATION.sourceFile}`,
    `  크기:    ${LIBERATION.sourceSize} 바이트`,
    `  SHA-256: ${LIBERATION.sourceSha256}`,
    '',
    '1.07.4 공식 소스 묶음(위 커밋보다 조금 앞선 판):',
    `  ${LIBERATION.officialSourceUrl}`,
    '',
    '첫 번째와 마지막 주소는 글꼴 제작 프로젝트와 Fedora 가 운영하는 곳입니다.',
    '',
    `----- 라이선스 전문 시작 (${liberation.licensePath}) -----`,
    textBlock(liberation.licenseText),
    '----- 라이선스 전문 끝 -----',
    ''
  ].join('\n')
}

export function generateThirdPartyNotices(inventory = loadComplianceInventory()) {
  const lines = [
    'THIRD-PARTY SOFTWARE NOTICES',
    '',
    'GENERATED FILE — DO NOT EDIT BY HAND.',
    'Regenerate with: node scripts/generate-third-party-notices.mjs',
    'Verify with:     node scripts/generate-third-party-notices.mjs --check',
    '',
    `Application: ${inventory.root.name}@${inventory.root.version}`,
    `Lockfile SHA-256: ${inventory.lockSha256}`,
    `Inventory fingerprint: ${inventory.fingerprint}`,
    '',
    'SCOPE AND LIMITATIONS',
    '',
    'This deterministic, offline inventory starts at package-lock.json root production',
    'dependencies and follows required dependencies, optional dependencies, and installed',
    'peer resolutions conservatively across the lockfile. Platform-specific optional lock',
    'entries remain listed even when they are not installed or shipped on a target platform.',
    '',
    'Electron is included explicitly because Electron Builder ships its runtime even though',
    'the npm package is classified as a development dependency. Electron npm install-helper',
    'dependencies are not labeled as shipped runtime content. Chromium internals are not npm',
    'packages and are not expanded here; the Electron LICENSES.chromium.html file referenced',
    'below is the authoritative Chromium third-party notice set.',
    '',
    'The application bundles @rhwp/core/rhwp_bg.wasm and @silurus/ooxml/dist/pptx_parser_bg.wasm.',
    'package-lock.json describes the npm wrappers but cannot enumerate Rust crates compiled into',
    'those binaries, so exact crate versions and license texts were collected from each release',
    `commit (see ${RHWP_CRATES_PATH} and ${SILURUS_CRATES_PATH}) and are reproduced below.`,
    '',
    'Platform-constrained optional package records use lockfile license metadata and integrity',
    'only; their host-dependent extracted license files are intentionally not embedded so',
    '--check is stable across supported build hosts. Platform-neutral optional package license',
    'files are included when available. This inventory is an engineering aid, not legal advice',
    'or evidence that a release has received rights-holder or legal approval.',
    ''
  ]

  const chromium = inventory.assets.find((asset) => asset.key === 'chromium')
  const rhwpWasm = inventory.assets.find((asset) => asset.key === 'rhwpWasm')
  const silurusWasm = inventory.assets.find((asset) => asset.key === 'silurusWasm')
  const silurusPresets = inventory.assets.find((asset) => asset.key === 'silurusPresets')
  const foxit = inventory.assets.find((asset) => asset.key === 'foxitFonts')
  const liberation = inventory.assets.find((asset) => asset.key === 'liberationFonts')
  const cmaps = inventory.assets.find((asset) => asset.key === 'cmaps')
  const jbig2Decoder = inventory.assets.find((asset) => asset.key === 'jbig2Decoder')
  const openjpegDecoder = inventory.assets.find((asset) => asset.key === 'openjpegDecoder')
  const uiFont = inventory.assets.find((asset) => asset.key === 'uiFont')
  if (!chromium || !rhwpWasm || !silurusWasm || !silurusPresets || !foxit || !liberation || !cmaps || !uiFont) {
    fail('special compliance assets are incomplete')
  }
  if (!jbig2Decoder || !openjpegDecoder) fail('PDF.js image decoder assets are incomplete')

  lines.push('='.repeat(78))
  lines.push('ELECTRON / CHROMIUM NOTICE REFERENCE')
  lines.push('='.repeat(78))
  lines.push(`Component: ${chromium.name} (${chromium.version})`)
  lines.push(`Source notice: ${chromium.noticePath}`)
  lines.push('Runtime reference: LICENSES.chromium.html beside the packaged Electron executable.')
  lines.push('The large HTML notice is referenced rather than duplicated in this text file.')
  lines.push(`Scope limitation: ${chromium.scopeNote}`)
  lines.push('')

  lines.push('='.repeat(78))
  lines.push('@RHWP/CORE WEBASSEMBLY SCOPE DISCLOSURE')
  lines.push('='.repeat(78))
  lines.push(`Component: ${rhwpWasm.name} (${rhwpWasm.version})`)
  lines.push(`Source module: ${rhwpWasm.sourcePath}`)
  lines.push(`Module SHA-256: ${rhwpWasm.hash}`)
  lines.push(`README source: ${rhwpWasm.readmePath}`)
  lines.push(`README SHA-256: ${rhwpWasm.readmeSha256}`)
  lines.push(`Scope limitation: ${rhwpWasm.scopeNote}`)
  lines.push('Informative crate-family summary from the installed package README:')
  lines.push('')
  lines.push(rhwpWasm.crateTable)
  lines.push('')

  const { rhwpCrates } = inventory
  const confirmed = rhwpCrates.crates.filter((crate) => crate.foundInWasm).length
  lines.push(`Source commit: ${rhwpCrates.sourceRepository}/tree/${rhwpCrates.sourceCommit}`)
  lines.push(`Cargo.lock SHA-256: ${rhwpCrates.cargoLockSha256}`)
  lines.push(`Crates: ${rhwpCrates.crates.length} (${confirmed} confirmed in WASM)`)
  lines.push('')
  for (const crate of rhwpCrates.crates) {
    lines.push(`${crate.name}@${crate.version} — ${crate.license}${crate.foundInWasm ? ' [confirmed in WASM]' : ''}`)
    for (const file of crate.licenseFiles) lines.push(`    ${file.name}: text ${file.sha256.slice(0, 16)}`)
  }
  lines.push('')
  // 같은 원문을 여러 크레이트가 공유하므로 해시로 묶어 한 번씩만 싣는다.
  for (const [digest, text] of Object.entries(rhwpCrates.licenseTexts)) {
    lines.push(`----- BEGIN crate license text ${digest.slice(0, 16)} -----`)
    lines.push(textBlock(text))
    lines.push(`----- END crate license text ${digest.slice(0, 16)} -----`)
    lines.push('')
  }

  lines.push('='.repeat(78))
  lines.push('@SILURUS/OOXML PPTX WEBASSEMBLY & PRESET GEOMETRY DISCLOSURE')
  lines.push('='.repeat(78))
  lines.push(`Component: ${silurusWasm.name} (${silurusWasm.version})`)
  lines.push(`Source module: ${silurusWasm.sourcePath}`)
  lines.push(`Module SHA-256: ${silurusWasm.hash}`)
  lines.push(`Upstream notices: ${silurusWasm.noticesPath} (SHA-256 ${silurusWasm.noticesSha256})`)
  lines.push(`Scope limitation: ${silurusWasm.scopeNote}`)
  lines.push('')
  lines.push(`Preset shape definitions (MPL-2.0): ${silurusPresets.sourceUrl}`)
  lines.push(`MPL-2.0 text SHA-256: ${silurusPresets.licenseSha256}`)
  lines.push(`Scope note: ${silurusPresets.scopeNote}`)
  lines.push('')
  lines.push(`----- BEGIN ${silurusWasm.noticesPath} -----`)
  lines.push(textBlock(silurusWasm.noticesText))
  lines.push(`----- END ${silurusWasm.noticesPath} -----`)
  lines.push('')
  lines.push('----- BEGIN MPL-2.0 (LibreOffice presetShapeDefinitions.xml) -----')
  lines.push(textBlock(silurusPresets.licenseText))
  lines.push('----- END MPL-2.0 (LibreOffice presetShapeDefinitions.xml) -----')
  lines.push('')

  const { silurusCrates } = inventory
  const silurusConfirmed = silurusCrates.crates.filter((crate) => crate.foundInWasm).length
  lines.push(`Source commit: ${silurusCrates.sourceRepository}/tree/${silurusCrates.sourceCommit}`)
  lines.push(`Cargo.lock SHA-256: ${silurusCrates.cargoLockSha256}`)
  lines.push(`Crates: ${silurusCrates.crates.length} (${silurusConfirmed} confirmed in WASM)`)
  lines.push('')
  for (const crate of silurusCrates.crates) {
    lines.push(
      `${crate.name}@${crate.version} — ${crate.license}${crate.foundInWasm ? ' [confirmed in WASM]' : ''}`
    )
    for (const file of crate.licenseFiles) lines.push(`    ${file.name}: text ${file.sha256.slice(0, 16)}`)
  }
  lines.push('')
  for (const [digest, text] of Object.entries(silurusCrates.licenseTexts)) {
    if (Object.hasOwn(rhwpCrates.licenseTexts, digest)) continue
    lines.push(`----- BEGIN crate license text ${digest.slice(0, 16)} -----`)
    lines.push(textBlock(text))
    lines.push(`----- END crate license text ${digest.slice(0, 16)} -----`)
    lines.push('')
  }

  renderAssetLicense(lines, 'PDF.JS FOXIT STANDARD FONT LICENSE', foxit)
  renderAssetLicense(lines, 'PDF.JS LIBERATION SANS FONT LICENSE', liberation)
  renderAssetLicense(lines, 'PDF.JS ADOBE CMAP LICENSE', cmaps)
  renderAssetLicense(lines, 'PDF.JS JBIG2 / CCITT DECODER LICENSE (PDFIUM)', jbig2Decoder)
  renderAssetLicense(lines, 'PDF.JS JPEG 2000 DECODER LICENSE (OPENJPEG)', openjpegDecoder)
  renderAssetLicense(lines, 'APPLICATION INTERFACE FONT LICENSE (PRETENDARD)', uiFont)

  lines.push('='.repeat(78))
  lines.push(`NPM COMPONENT NOTICES (${inventory.packages.length} conservative components)`)
  lines.push('='.repeat(78))
  lines.push('')

  const sortedPackages = [...inventory.packages].sort((left, right) =>
    compareText(
      `${left.name}\0${left.version}\0${left.packagePath}`,
      `${right.name}\0${right.version}\0${right.packagePath}`
    )
  )

  for (const component of sortedPackages) {
    lines.push('-'.repeat(78))
    lines.push(`${component.name}@${component.version}`)
    lines.push('-'.repeat(78))
    lines.push(`Package path: ${component.packagePath}`)
    lines.push(`Scope: ${component.scope}`)
    lines.push(`PURL: ${component.purl}`)
    lines.push(`License metadata: ${component.license}`)
    lines.push(`Integrity: ${component.integrity ?? 'not recorded'}`)
    lines.push(`Resolved archive: ${component.resolved ?? 'not recorded'}`)
    if (component.platformConstrainedOptional) {
      lines.push('License files: metadata-only platform-constrained optional entry (see scope limitation).')
    } else if (component.licenseFiles.length === 0) {
      lines.push('License files: none found at the installed package root; metadata only.')
    } else {
      lines.push(
        `License files: ${component.licenseFiles.map((file) => `${file.path} (SHA-256 ${file.sha256})`).join(', ')}`
      )
      for (const file of component.licenseFiles) {
        lines.push('')
        lines.push(`----- BEGIN ${file.path} -----`)
        lines.push(textBlock(file.content))
        lines.push(`----- END ${file.path} -----`)
      }
    }
    lines.push('')
  }

  if (inventory.unresolved.length > 0) {
    lines.push('='.repeat(78))
    lines.push('UNRESOLVED OPTIONAL OR PEER EDGES')
    lines.push('='.repeat(78))
    for (const edge of inventory.unresolved) {
      lines.push(`${edge.parentPath} -> ${edge.name} (${edge.kind}; no lockfile resolution)`)
    }
    lines.push('')
  }

  return `${lines.join('\n').replace(/\n+$/g, '')}\n`
}

function packageComponent(entry) {
  const component = {
    type: entry.packagePath === ELECTRON_PACKAGE_PATH ? 'framework' : 'library',
    'bom-ref': entry.bomRef,
    name: entry.name,
    version: entry.version,
    purl: entry.purl,
    licenses: licenseChoice(entry.license),
    properties: [
      { name: 'ssgkimchi:inventory:package-path', value: entry.packagePath },
      { name: 'ssgkimchi:inventory:scope', value: entry.scope },
      { name: 'ssgkimchi:npm:dev-flag', value: String(entry.devFlag) },
      { name: 'ssgkimchi:npm:optional', value: String(entry.optional) },
      {
        name: 'ssgkimchi:npm:platform-constrained-optional',
        value: String(entry.platformConstrainedOptional)
      },
      { name: 'ssgkimchi:npm:integrity', value: entry.integrity ?? 'not-recorded' },
      {
        name: 'ssgkimchi:notices:license-files',
        value:
          entry.licenseFiles.length > 0
            ? entry.licenseFiles.map((file) => file.path).join(',')
            : entry.platformConstrainedOptional
              ? 'metadata-only-platform-constrained-optional-entry'
              : 'none-found-at-package-root'
      }
    ]
  }
  if (entry.integrityHash) component.hashes = [entry.integrityHash]
  if (entry.resolved && /^https:\/\//.test(entry.resolved)) {
    component.externalReferences = [{ type: 'distribution', url: entry.resolved }]
  }
  return component
}

function assetComponent(asset) {
  const component = {
    type: asset.type,
    'bom-ref': asset.bomRef,
    name: asset.name,
    version: asset.version,
    licenses: [{ license: { name: asset.licenseName } }],
    properties: [
      { name: 'ssgkimchi:inventory:owner-package-path', value: asset.ownerPath || 'application' }
    ]
  }
  if (asset.copyright) component.copyright = asset.copyright
  if (asset.sourceUrl) component.externalReferences = [{ type: 'source-distribution', url: asset.sourceUrl }]
  if (asset.hash) {
    component.hashes = [{ alg: 'SHA-256', content: asset.hash.toUpperCase() }]
    component.properties.push({ name: 'ssgkimchi:hash:scope', value: asset.hashScope })
  }
  if (asset.noticePath) {
    // dist 플랫폼 빌드마다 바이트가 달라 해시/크기는 기록하지 않는다 (상세: loadAssets 주석)
    component.properties.push({ name: 'ssgkimchi:notices:path', value: asset.noticePath })
  }
  if (asset.licensePath) {
    component.properties.push(
      { name: 'ssgkimchi:notices:path', value: asset.licensePath },
      { name: 'ssgkimchi:notices:sha256', value: asset.licenseSha256 }
    )
  }
  if (asset.buildLicense) {
    component.properties.push(
      { name: 'ssgkimchi:notices:build-license-path', value: asset.buildLicense.path },
      { name: 'ssgkimchi:notices:build-license-sha256', value: asset.buildLicense.sha256 }
    )
  }
  if (asset.scopeNote) {
    component.properties.push({ name: 'ssgkimchi:inventory:scope-limitation', value: asset.scopeNote })
  }
  component.properties.sort(
    (left, right) => compareText(left.name, right.name) || compareText(left.value, right.value)
  )
  return component
}

function mergedCrateComponents(rhwpCrates, silurusCrates) {
  const byRef = new Map()
  const add = (crate, propName) => {
    const ref = cratePurl(crate)
    const existing = byRef.get(ref)
    if (existing) {
      existing.properties.push({ name: propName, value: String(crate.foundInWasm) })
      return
    }
    byRef.set(ref, {
      type: 'library',
      'bom-ref': ref,
      name: crate.name,
      version: crate.version,
      purl: ref,
      hashes: [{ alg: 'SHA-256', content: crate.crateSha256.toUpperCase() }],
      // crates.io 의 옛 표기 "MIT/Apache-2.0" 은 SPDX 로 OR 를 뜻한다.
      licenses: licenseChoice(crate.license.replace(/\s*\/\s*/g, ' OR ')),
      properties: [{ name: propName, value: String(crate.foundInWasm) }]
    })
  }
  for (const crate of rhwpCrates.crates) add(crate, 'ssgkimchi:rhwp:confirmed-in-wasm')
  for (const crate of silurusCrates.crates) add(crate, 'ssgkimchi:silurus:confirmed-in-wasm')
  return [...byRef.values()]
}

export function generateSbom(inventory = loadComplianceInventory()) {
  const crateComponents = mergedCrateComponents(inventory.rhwpCrates, inventory.silurusCrates)
  const components = [
    ...inventory.packages.map(packageComponent),
    ...inventory.assets.map(assetComponent),
    ...crateComponents
  ].sort((left, right) => compareText(left['bom-ref'], right['bom-ref']))

  const ownerAssets = new Map()
  for (const asset of inventory.assets) {
    const existing = ownerAssets.get(asset.ownerPath) ?? []
    existing.push(asset.bomRef)
    ownerAssets.set(asset.ownerPath, existing)
  }

  const directRefs = inventory.productionDirectPaths
    .map((packagePath) => inventory.byPath.get(packagePath)?.bomRef)
    .filter(Boolean)
  const electronRef = inventory.byPath.get(ELECTRON_PACKAGE_PATH)?.bomRef
  if (!electronRef) fail('Electron SBOM reference is missing')
  directRefs.push(electronRef, ...(ownerAssets.get('') ?? []))

  const dependencies = [
    {
      ref: inventory.root.bomRef,
      dependsOn: [...new Set(directRefs)].sort()
    },
    ...inventory.packages.map((entry) => ({
      ref: entry.bomRef,
      dependsOn: [
        ...entry.dependencies.map((dependency) => dependency.bomRef),
        ...(ownerAssets.get(entry.packagePath) ?? [])
      ].sort()
    })),
    ...inventory.assets.map((asset) => ({
      ref: asset.bomRef,
      dependsOn:
        asset.key === 'rhwpWasm'
          ? inventory.rhwpCrates.crates.map(cratePurl).sort()
          : asset.key === 'silurusWasm'
            ? inventory.silurusCrates.crates.map(cratePurl).sort()
            : []
    })),
    ...crateComponents.map((crate) => ({ ref: crate['bom-ref'], dependsOn: [] }))
  ].sort((left, right) => compareText(left.ref, right.ref))

  const bom = {
    $schema: 'https://cyclonedx.org/schema/bom-1.6.schema.json',
    bomFormat: 'CycloneDX',
    specVersion: '1.6',
    serialNumber: inventory.serialNumber,
    version: 1,
    metadata: {
      tools: {
        components: [
          {
            type: 'application',
            name: 'ssgkimchi offline compliance generator',
            version: '1'
          }
        ]
      },
      component: {
        type: 'application',
        'bom-ref': inventory.root.bomRef,
        name: inventory.root.name,
        version: inventory.root.version,
        purl: inventory.root.purl,
        copyright: 'Copyright (c) 2026 싹싹김치',
        licenses: [{ license: { name: '싹싹김치 프리웨어 라이선스 (see LICENSE)' } }]
      },
      properties: [
        { name: 'ssgkimchi:generator:deterministic', value: 'true' },
        { name: 'ssgkimchi:generator:network-access', value: 'none' },
        { name: 'ssgkimchi:inventory:fingerprint', value: inventory.fingerprint },
        { name: 'ssgkimchi:inventory:lockfile', value: LOCK_PATH },
        { name: 'ssgkimchi:inventory:lockfile-sha256', value: inventory.lockSha256 },
        {
          name: 'ssgkimchi:inventory:scope',
          value:
            'Conservative package-lock production closure (required, optional, installed peers) plus the shipped Electron runtime and selected non-npm runtime assets.'
        },
        {
          name: 'ssgkimchi:inventory:scope-limitation:chromium',
          value:
            'Chromium internal components are not expanded; consult the Electron LICENSES.chromium.html notice.'
        },
        {
          name: 'ssgkimchi:inventory:scope-limitation:rhwp-wasm',
          value:
            'Rust crates are taken from the Cargo.lock of the npm release commit as a conservative superset; ssgkimchi:rhwp:confirmed-in-wasm marks the crates observed inside the binary.'
        },
        {
          name: 'ssgkimchi:inventory:scope-limitation:silurus-wasm',
          value:
            'Rust crates for @silurus/ooxml pptx_parser_bg.wasm are taken from Cargo.lock at the tagged release commit as a conservative superset; ssgkimchi:silurus:confirmed-in-wasm marks the crates observed inside the binary.'
        },
        {
          name: 'ssgkimchi:inventory:scope-limitation:artifact',
          value:
            'Declared optional dependencies may be overincluded and declared production dependencies may be bundled rather than copied as node_modules; this is not a byte-level installer inventory.'
        }
      ]
    },
    components,
    dependencies
  }

  return `${JSON.stringify(bom, null, 2)}\n`
}

export function parseCheckMode(args) {
  if (args.length === 0) return false
  if (args.length === 1 && args[0] === '--check') return true
  fail(`unsupported arguments: ${args.join(' ')} (only --check is accepted)`)
}

export function writeOrCheckGeneratedFile(repositoryPath, content, check) {
  const expected = Buffer.from(content, 'utf8')
  const outputPath = absolutePath(repositoryPath)
  if (check) {
    let actual
    try {
      actual = readFileSync(outputPath)
    } catch (error) {
      fail(`checked-in output is missing: ${repositoryPath} (${error instanceof Error ? error.message : String(error)})`)
    }
    if (!actual.equals(expected)) {
      fail(`${repositoryPath} is stale; regenerate it without --check`)
    }
    return { mode: 'checked', bytes: expected.length, path: repositoryPath }
  }

  writeFileSync(outputPath, expected)
  return { mode: 'generated', bytes: expected.length, path: repositoryPath }
}
