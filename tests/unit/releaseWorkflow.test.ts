import { afterAll, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// release.yml 의 게시 명령을 그대로 꺼내, gh·curl 만 파일로 흉내 낸 bash 에서 실행한다. 네트워크는 쓰지 않는다.
const workflow = readFileSync(join(__dirname, '..', '..', '.github', 'workflows', 'release.yml'), 'utf8')
const job = (name: string): string =>
  workflow.split(new RegExp(`^  ${name}:$`, 'mu'))[1].split(/^ {2}\S/mu)[0]
const steps = (name: string): string[] =>
  job(name)
    .split(/^ {6}- name: /mu)
    .slice(1)
    .map((step) => step.trimEnd())
const scripts = steps('production_release')
  .filter((step) => step.includes('\n        run: |\n'))
  .map((step) => step.split('\n        run: |\n')[1].replace(/^ {10}/gmu, ''))

const SHARED_GATE = 'Verify downloaded assets are the independently verified set'
const INSTALLER = 'app-setup.exe'
const FONT_SOURCE = 'font-source.tar.gz'
const sha256 = (value: string | Buffer): string => createHash('sha256').update(value).digest('hex')

const MOCKS = String.raw`
[ "$OS" = Windows_NT ] && jq() { command jq --binary "$@"; }
sleep() { :; }
curl() {
  local a file url
  for a in "$@"; do case "$a" in @release-assets/*) file="$(printf '%s' "$a" | cut -c2-)";; https://*) url="$a";; esac; done
  cp "$file" "$STATE/assets/$(printf '%s' "$url" | sed 's/.*name=//')"
}
asset_list() {
  local file id=0
  for file in "$STATE"/assets/*; do
    id=$((id + 1))
    jq -n --argjson id "$id" --arg name "$(basename "$file")" --argjson size "$(stat -c %s "$file")" \
      --arg digest "sha256:$(sha256sum "$file" | cut -c1-64)" '{$id, $name, $size, state: "uploaded", $digest}'
  done | jq -s .
}
gh() {
  local args="$*" file
  case "$args" in
    *git/ref/tags/*) echo '{"object":{"type":"commit","sha":"abc"}}';;
    *'/releases?per_page=100 --jq '*) jq -r '.[].tag_name' "$STATE/published.json";;
    *'/releases?per_page=100') cat "$STATE/published.json";;
    *'POST repos/o/r/releases --input -')
      jq '. + {id: 7}' > "$STATE/release.json"; cat "$STATE/release.json"
      # 승인·전송하는 사이 다른 태그의 게시가 먼저 끝난 상황
      if test -f "$STATE/published-later.json"; then cp "$STATE/published-later.json" "$STATE/published.json"; fi;;
    *'PATCH repos/o/r/releases/7 '*)
      echo "$args" > "$STATE/patched"
      jq '.draft = false' "$STATE/release.json" > "$STATE/next.json"; cp "$STATE/next.json" "$STATE/release.json";;
    *releases/7/assets*) asset_list;;
    *releases/assets/*)
      file="$(ls "$STATE"/assets/* | sed -n "$(printf '%s' "$args" | sed -E 's#.*releases/assets/([0-9]+).*#\1#')p")"
      cat "$file";;
    *repos/o/r/releases/7) cat "$STATE/release.json";;
    *) echo "UNEXPECTED gh $args" >&2; return 9;;
  esac
}
`

const base = mkdtempSync(join(tmpdir(), 'ssgkimchi-release-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

interface Release {
  tag_name: string
  draft?: boolean
  prerelease?: boolean
}
interface Case {
  tag?: string
  published?: Release[]
  later?: Release[]
  /** 체크섬 행을 바꾼다 */
  tamper?: (lines: string[]) => string[]
  /** 바뀐 체크섬 파일의 해시를 기준값으로 넘겨, 기준값 대조 다음의 검사만 따로 본다 */
  trustTampered?: boolean
  checksumsSha256?: string
  /** 받은 묶음에서 빠진 파일 */
  missing?: string
}

function publish(options: Case = {}): {
  published: boolean
  status: number | null
  output: string
  uploaded: string[]
} {
  const tag = options.tag ?? 'v0.10.0'
  const cwd = mkdtempSync(join(base, 'run-'))
  const state = join(cwd, 'state')
  mkdirSync(join(state, 'assets'), { recursive: true })
  mkdirSync(join(cwd, 'release-assets'))
  mkdirSync(join(cwd, 'tmp'))

  const files: Record<string, string> = {
    [INSTALLER]: 'installer',
    [`${INSTALLER}.blockmap`]: 'blockmap',
    [FONT_SOURCE]: 'font source',
    'latest.yml': 'latest',
    'release-manifest.json': JSON.stringify({ source: { repository: 'o/r', tag, commit: 'abc' } })
  }
  const lines = Object.entries(files).map(([name, content]) => `${sha256(content)}  ${name}`)
  const verified = `${lines.join('\n')}\n`
  const received = `${(options.tamper?.(lines) ?? lines).join('\n')}\n`
  files['SHA256SUMS'] = received
  if (options.missing) delete files[options.missing]
  for (const [name, content] of Object.entries(files)) writeFileSync(join(cwd, 'release-assets', name), content)

  const list = (releases: Release[]): string =>
    JSON.stringify(releases.map((release) => ({ draft: false, prerelease: false, ...release })))
  writeFileSync(join(state, 'published.json'), list(options.published ?? [{ tag_name: 'v0.9.9' }]))
  if (options.later) writeFileSync(join(state, 'published-later.json'), list(options.later))

  let status: number | null = 0
  let output = ''
  for (const [index, script] of scripts.entries()) {
    const file = join(cwd, `step-${index}.sh`)
    writeFileSync(file, `${MOCKS}\n${script}`)
    const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', `step-${index}.sh`], {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        STATE: state.replace(/\\/gu, '/'),
        RUNNER_TEMP: join(cwd, 'tmp').replace(/\\/gu, '/'),
        GH_TOKEN: 'mock',
        REPOSITORY: 'o/r',
        RELEASE_TAG: tag,
        RELEASE_COMMIT: 'abc',
        INSTALLER_NAME: INSTALLER,
        BLOCKMAP_NAME: `${INSTALLER}.blockmap`,
        FONT_SOURCE_NAME: FONT_SOURCE,
        CHECKSUMS_SHA256: options.checksumsSha256 ?? sha256(options.trustTampered ? received : verified)
      }
    })
    status = result.status
    output += result.stdout + result.stderr
    if (status !== 0) break
  }
  return {
    published: existsSync(join(state, 'patched')),
    status,
    output,
    uploaded: readdirSync(join(state, 'assets'))
  }
}

const tools = spawnSync('bash', ['-c', 'jq --version && sha256sum --version'], { encoding: 'utf8' })

it('증명과 게시는 같은 검사를 먼저 거치고, 게시만 저장소 공통으로 한 번에 하나씩 한다', () => {
  const gate = (name: string): string | undefined => steps(name).find((step) => step.startsWith(SHARED_GATE))
  expect(gate('attest')).toContain('sha256sum --check --strict SHA256SUMS')
  expect(gate('attest')).toBe(gate('production_release'))
  for (const name of ['attest', 'production_release']) {
    expect(steps(name).findIndex((step) => step.startsWith(SHARED_GATE))).toBe(1) // 내려받은 바로 다음
  }
  expect(job('verify')).toContain('checksums_sha256: ${{ steps.assets.outputs.checksums_sha256 }}')
  expect(job('production_release')).toMatch(
    /^ {4}concurrency:\n {6}group: release-publish\n {6}cancel-in-progress: false$/mu
  )
  expect(workflow.match(/group: release-publish/gu)).toHaveLength(1)
  expect(scripts).toHaveLength(3)
})

// CI(ubuntu)에는 jq 가 항상 있다. 개발 PC 에 없으면 건너뛰지만 CI 에서는 건너뛰지 않는다.
describe.skipIf(tools.status !== 0 && !process.env['CI'])('모의 게시', { timeout: 120_000 }, () => {
  it('정상 자산은 latest 로 게시한다(숫자로 비교해 0.10.0 은 0.9.9 보다 높다)', () => {
    const result = publish({
      published: [
        { tag_name: 'v0.9.9' },
        { tag_name: 'v1.0.0', draft: true },
        { tag_name: 'v2.0.0', prerelease: true }
      ]
    })
    expect(result.output).not.toContain('UNEXPECTED')
    expect(result).toMatchObject({ status: 0, published: true })
  })

  it('첫 릴리스도 게시한다', () => {
    expect(publish({ published: [] })).toMatchObject({ status: 0, published: true })
  })

  const flip = (digit: string): string => (digit === '0' ? '1' : '0')
  const tampering: Array<[string, (lines: string[]) => string[]]> = [
    ['16진수 한 자리 오류', ([first, ...rest]) => [flip(first[0]) + first.slice(1), ...rest]],
    ['잘못된 형식의 행', ([first, ...rest]) => [`z${first.slice(1)}`, ...rest]],
    ['빠진 행', ([, ...rest]) => rest],
    ['중복 행', (lines) => [...lines, lines[0]]],
    ['모르는 파일 행', (lines) => [...lines, `${sha256('x')}  other.exe`]],
    ['한 행이 다른 파일로 바뀜', ([, second, ...rest]) => [second, second, ...rest]]
  ]
  it.each(tampering)('체크섬 %s 이면 중단한다', (_name, tamper) => {
    for (const trustTampered of [false, true]) {
      const result = publish({ tamper, trustTampered })
      expect(result.status).not.toBe(0)
      expect(result.published).toBe(false)
    }
  })

  it('글꼴 소스 묶음이 없으면 게시하지 않고, 있으면 함께 올린다', () => {
    const missing = publish({ missing: FONT_SOURCE })
    expect(missing.status).not.toBe(0)
    expect(missing.published).toBe(false)
    expect(publish().uploaded).toContain(FONT_SOURCE)
  })

  it('verify 작업의 기준값이 비어 있으면 중단한다', () => {
    const result = publish({ checksumsSha256: '' })
    expect(result.output).toContain('did not provide the SHA-256')
    expect(result.published).toBe(false)
  })

  it.each(['v0.10.0', 'v0.11.0', 'v1.0.0'])(
    '승인을 기다리는 사이 %s 이 먼저 공개됐으면 v0.10.0 을 게시하지 않는다',
    (tag_name) => {
      const newer = [{ tag_name: 'v0.9.9' }, { tag_name }]
      for (const result of [publish({ published: newer }), publish({ later: newer })]) {
        expect(result.output).toContain(`${tag_name} is already published`)
        expect(result.status).not.toBe(0)
        expect(result.published).toBe(false)
      }
    }
  )
})
