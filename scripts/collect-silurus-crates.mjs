#!/usr/bin/env node
/**
 * @silurus/ooxml PPTX WASM(pptx_parser_bg.wasm)에 들어간 Rust 크레이트의 버전·라이선스 증빙을 모은다.
 *
 * 네트워크를 쓰는 컴플라이언스 도구다. @silurus/ooxml 버전을 올릴 때만 사람이 직접 돌리고,
 * 결과 파일(compliance/silurus-ooxml-crates.json)을 커밋한다. 고지·SBOM 생성과 --check 는 그 파일만 읽는다.
 *
 * 근거 순서: 태그(v0.91.2)의 확정 커밋 → Cargo.lock → pptx-parser 의존성 폐쇄 → crates.io 배포본(.crate, 체크섬 대조) → LICENSE 원문.
 * 동시에 npm tarball 안의 LICENSE / THIRD_PARTY_NOTICES.md 가 같은 커밋의 GitHub 원문과 바이트까지 같은지 확인한다.
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

const OUTPUT = 'compliance/silurus-ooxml-crates.json'
const REPO = 'https://github.com/yukiyokotani/office-open-xml-viewer'
const RAW_BASE = 'https://raw.githubusercontent.com/yukiyokotani/office-open-xml-viewer'
// `git ls-remote https://github.com/yukiyokotani/office-open-xml-viewer.git refs/tags/v0.91.2^{}` 로 확인한 커밋
const SOURCE_COMMIT = '9edc5c738df26f100c2fd2679a9de92d4e7d4a78'
const MPL2_URL = 'https://www.mozilla.org/media/MPL/2.0/index.txt'
const LIBREOFFICE_PRESET_URL =
  'https://github.com/LibreOffice/core/blob/500a70ba19d9c1207fd9121531950e55a70fd940/oox/source/drawingml/customshapes/presetShapeDefinitions.xml'
const LICENSE_FILE = /^(?:licen[cs]e|copying|notice|unlicense|copyright)(?:$|[._-])/i

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const normalize = (text) => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n+$/g, '') + '\n'

async function download(url) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30_000) })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return Buffer.from(await response.arrayBuffer())
    } catch (error) {
      if (attempt === 3) throw new Error(`${url}: ${error.message}`)
    }
  }
}

function parseCargoLock(source) {
  return source
    .split('[[package]]')
    .slice(1)
    .map((block) => {
      const field = (name) => new RegExp(`^${name} = "(.*)"$`, 'm').exec(block)?.[1] ?? null
      const list = /^dependencies = \[([\s\S]*?)^\]/m.exec(block)?.[1] ?? ''
      return {
        name: field('name'),
        version: field('version'),
        source: field('source'),
        checksum: field('checksum'),
        dependencies: [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1])
      }
    })
}

function readTar(tar) {
  const files = new Map()
  for (let offset = 0; offset + 512 <= tar.length; ) {
    const header = tar.subarray(offset, offset + 512)
    if (header[0] === 0) break
    const text = (start, length) => header.subarray(start, start + length).toString('utf8').split('\0')[0]
    const prefix = text(345, 155)
    const name = prefix ? `${prefix}/${text(0, 100)}` : text(0, 100)
    const size = Number.parseInt(text(124, 12).trim() || '0', 8)
    files.set(name, tar.subarray(offset + 512, offset + 512 + size))
    offset += 512 + Math.ceil(size / 512) * 512
  }
  return files
}

const manifest = JSON.parse(readFileSync('node_modules/@silurus/ooxml/package.json', 'utf8'))
const wasm = readFileSync('node_modules/@silurus/ooxml/dist/pptx_parser_bg.wasm')
const installedLicense = readFileSync('node_modules/@silurus/ooxml/LICENSE')
const installedNotices = readFileSync('node_modules/@silurus/ooxml/THIRD_PARTY_NOTICES.md')

const upstreamLicense = await download(`${RAW_BASE}/${SOURCE_COMMIT}/LICENSE`)
const upstreamNotices = await download(`${RAW_BASE}/${SOURCE_COMMIT}/THIRD_PARTY_NOTICES.md`)
if (!installedLicense.equals(upstreamLicense)) {
  throw new Error('installed @silurus/ooxml/LICENSE does not match upstream commit LICENSE')
}
if (!installedNotices.equals(upstreamNotices)) {
  throw new Error('installed @silurus/ooxml/THIRD_PARTY_NOTICES.md does not match upstream commit THIRD_PARTY_NOTICES.md')
}

const lockBytes = await download(`${RAW_BASE}/${SOURCE_COMMIT}/Cargo.lock`)
const packages = parseCargoLock(lockBytes.toString('utf8'))

const resolvePackage = (spec) => {
  const [name, version] = spec.split(' ')
  const found = packages.filter((entry) => entry.name === name && (!version || entry.version === version))
  if (found.length !== 1) throw new Error(`Cargo.lock dependency is ambiguous: ${spec}`)
  return found[0]
}

const root = packages.find((entry) => entry.name === 'pptx-parser' && entry.source === null)
if (!root) throw new Error('Cargo.lock has no local pptx-parser package')

const closure = new Set()
const visitedLocal = new Set([root])
const queue = root.dependencies.map(resolvePackage)
while (queue.length > 0) {
  const entry = queue.pop()
  if (entry.source === null) {
    if (visitedLocal.has(entry)) continue
    visitedLocal.add(entry)
    queue.push(...entry.dependencies.map(resolvePackage))
    continue
  }
  if (closure.has(entry)) continue
  closure.add(entry)
  queue.push(...entry.dependencies.map(resolvePackage))
}

const embedded = new Set(
  [...wasm.toString('latin1').matchAll(/registry[/\\]src[/\\][^/\\]+[/\\]([A-Za-z0-9_-]+-\d+\.\d+\.\d+[A-Za-z0-9.+-]*)[/\\]/g)].map(
    (match) => match[1]
  )
)

const licenseTexts = {}
const crates = []
for (const entry of [...closure].sort((a, b) => (`${a.name}@${a.version}` < `${b.name}@${b.version}` ? -1 : 1))) {
  const id = `${entry.name}-${entry.version}`
  const archive = await download(`https://static.crates.io/crates/${entry.name}/${id}.crate`)
  if (sha256(archive) !== entry.checksum) throw new Error(`checksum mismatch: ${id}`)
  const files = readTar(gunzipSync(archive))
  const cargoToml = files.get(`${id}/Cargo.toml`)?.toString('utf8') ?? ''
  const license = /^license = "(.*)"$/m.exec(cargoToml)?.[1] ?? null
  const licenseFiles = []
  for (const [path, bytes] of files) {
    const name = path.slice(id.length + 1)
    if (name.includes('/') || !LICENSE_FILE.test(name) || bytes.length === 0) continue
    const text = normalize(bytes.toString('utf8'))
    const digest = sha256(Buffer.from(text, 'utf8'))
    licenseTexts[digest] = text
    licenseFiles.push({ name, sha256: digest })
  }
  licenseFiles.sort((a, b) => (a.name < b.name ? -1 : 1))
  crates.push({
    name: entry.name,
    version: entry.version,
    license,
    repository: /^repository = "(.*)"$/m.exec(cargoToml)?.[1] ?? null,
    crateSha256: entry.checksum,
    foundInWasm: embedded.delete(id),
    licenseFiles
  })
}
if (embedded.size > 0) throw new Error(`WASM contains crates missing from Cargo.lock: ${[...embedded].join(', ')}`)

const mpl2Text = normalize((await download(MPL2_URL)).toString('utf8'))
const mpl2Sha256 = sha256(Buffer.from(mpl2Text, 'utf8'))

const output = {
  package: `@silurus/ooxml@${manifest.version}`,
  wasmSha256: sha256(wasm),
  licenseSha256: sha256(Buffer.from(normalize(installedLicense.toString('utf8')), 'utf8')),
  noticesSha256: sha256(Buffer.from(normalize(installedNotices.toString('utf8')), 'utf8')),
  sourceRepository: REPO,
  sourceCommit: SOURCE_COMMIT,
  cargoLockSha256: sha256(lockBytes),
  presetDefinitions: {
    license: 'MPL-2.0',
    sourceUrl: LIBREOFFICE_PRESET_URL,
    licenseUrl: 'https://www.mozilla.org/en-US/MPL/2.0/',
    licenseSha256: mpl2Sha256,
    licenseText: mpl2Text
  },
  crates,
  licenseTexts: Object.fromEntries(Object.entries(licenseTexts).sort(([a], [b]) => (a < b ? -1 : 1)))
}
writeFileSync(OUTPUT, `${JSON.stringify(output, null, 2)}\n`)
console.log(
  `[silurus] ${crates.length} crates, ${crates.filter((c) => c.foundInWasm).length} confirmed in WASM, ` +
    `${crates.filter((c) => c.licenseFiles.length === 0).length} without license file → ${OUTPUT}`
)
