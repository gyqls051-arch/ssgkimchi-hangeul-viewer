import { expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..', '..')
// 이 시험이 실패하는 상태에서도 실제로 올라가지 않게 토큰을 모두 뺀다.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !/TOKEN|^(?:CI|GITHUB_.*)$/u.test(name))
)
const node = (...args: string[]): { status: number | null; output: string } => {
  const result = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', env })
  return { status: result.status, output: result.stdout + result.stderr }
}

it.each([
  ['--win'],
  ['--win', '--publish', 'always'],
  ['--win', '--publish=onTag'],
  ['--win', '-p', 'onTagOrDraft'],
  ['--win', '-palways', '--publish', 'never'],
  ['--win', '--publish', 'never', '--publish', 'always'],
  ['--win', '--publish'],
  ['publish', '-f', 'a.exe', '--publish', 'never'],
  []
])('직접 게시할 수 있는 실행 %j 는 막는다', (...args) => {
  const result = node('scripts/block-direct-publish.cjs', ...args)
  expect(result.status).not.toBe(0)
  expect(result.output).toContain('직접 게시할 수 없습니다')
})

it('게시하지 않는 포장은 통과한다', () => {
  const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>
  }
  const args = scripts['package:win'].split('electron-builder ')[1].split(' ')
  for (const allowed of [args, ['--win', '--publish=never'], ['--win', '-p', 'never']]) {
    expect(node('scripts/block-direct-publish.cjs', ...allowed).status).toBe(0)
  }
})

it('실제 electron-builder 의 publish 명령이 업로드 준비 전에 멈춘다', () => {
  const result = node('node_modules/electron-builder/cli.js', 'publish', '-f', 'package.json', '-v', '0.0.0')
  expect(result.status).not.toBe(0)
  expect(result.output).toContain('직접 게시할 수 없습니다')
  expect(result.output).not.toContain('Personal Access Token')
}, 60_000)
