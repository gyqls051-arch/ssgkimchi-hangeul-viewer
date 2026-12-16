#!/usr/bin/env node
/**
 * @rhwp/core WASM 에 들어간 Rust 크레이트의 버전·라이선스 증빙을 모은다.
 *
 * 네트워크를 쓰는 유일한 컴플라이언스 도구다. @rhwp/core 버전을 올릴 때만 사람이 직접 돌리고,
 * 결과 파일(compliance/rhwp-core-crates.json)을 커밋한다. 고지·SBOM 생성과 --check 는 그 파일만 읽는다.
 *
 * 근거 순서: npm gitHead → 그 커밋의 Cargo.lock → crates.io 배포본(.crate, 체크섬 대조) → LICENSE 원문.
 * 목록은 wasm32 빌드에 쓰일 수 있는 의존성을 넉넉히 잡은 상위집합이고, WASM 바이너리 안의
 * 크레이트 경로 문자열로 확인된 것은 foundInWasm=true 로 따로 표시한다.
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

const OUTPUT = 'compliance/rhwp-core-crates.json'
// Cargo.toml 에서 cfg(not(wasm32)) 또는 dev-dependencies 로만 선언된 루트 의존성
const NATIVE_ONLY_ROOTS = new Set([
  'svg2pdf',
  'usvg',
  'resvg',
  'pdf-writer',
  'subsetter',
  'skia-safe',
  'wasm-bindgen-test'
])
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

const manifest = JSON.parse(readFileSync('node_modules/@rhwp/core/package.json', 'utf8'))
const wasm = readFileSync('node_modules/@rhwp/core/rhwp_bg.wasm')
const registry = JSON.parse(
  (await download(`https://registry.npmjs.org/@rhwp%2fcore/${manifest.version}`)).toString('utf8')
)
const commit = registry.gitHead
if (!/^[0-9a-f]{40}$/.test(commit ?? '')) throw new Error('npm metadata has no gitHead commit')
const lockUrl = `https://raw.githubusercontent.com/edwardkim/rhwp/${commit}/Cargo.lock`
const lockBytes = await download(lockUrl)
const packages = parseCargoLock(lockBytes.toString('utf8'))

const resolvePackage = (spec) => {
  const [name, version] = spec.split(' ')
  const found = packages.filter((entry) => entry.name === name && (!version || entry.version === version))
  if (found.length !== 1) throw new Error(`Cargo.lock dependency is ambiguous: ${spec}`)
  return found[0]
}

const root = packages.find((entry) => entry.name === 'rhwp' && entry.source === null)
if (root?.version !== manifest.version) {
  throw new Error(`Cargo.lock root ${root?.version} does not match @rhwp/core ${manifest.version}`)
}
const closure = new Set()
const queue = root.dependencies.filter((spec) => !NATIVE_ONLY_ROOTS.has(spec.split(' ')[0])).map(resolvePackage)
while (queue.length > 0) {
  const entry = queue.pop()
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

const output = {
  package: `@rhwp/core@${manifest.version}`,
  wasmSha256: sha256(wasm),
  sourceRepository: 'https://github.com/edwardkim/rhwp',
  sourceCommit: commit,
  cargoLockSha256: sha256(lockBytes),
  crates,
  licenseTexts: Object.fromEntries(Object.entries(licenseTexts).sort(([a], [b]) => (a < b ? -1 : 1)))
}
writeFileSync(OUTPUT, `${JSON.stringify(output, null, 2)}\n`)
console.log(
  `[rhwp] ${crates.length} crates, ${crates.filter((c) => c.foundInWasm).length} confirmed in WASM, ` +
    `${crates.filter((c) => c.licenseFiles.length === 0).length} without license file → ${OUTPUT}`
)
