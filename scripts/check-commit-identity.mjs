#!/usr/bin/env node
/**
 * 새 커밋의 작성자·커미터가 공개해도 되는 배포 계정인지 확인한다.
 *   node scripts/check-commit-identity.mjs [커밋]   (기본 HEAD)
 *
 * 막을 개인 계정을 여기 적으면 그 자체가 노출되므로, 허용 목록에 없는 것을 모두 막는다.
 * BASELINE 까지의 공개 이력은 이미 배포된 태그가 가리켜 바꾸지 않으며 검사하지 않는다.
 */
import { execFileSync } from 'node:child_process'

const BASELINE = 'd3f2b54e64ef0a54a83657df0da51ed24852d20c' // v0.2.2
const DEPLOYER = 'gyqls051-arch <284581949+gyqls051-arch@users.noreply.github.com>'
const AUTHORS = new Set([DEPLOYER, 'dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>'])
const COMMITTERS = new Set([DEPLOYER, 'GitHub <noreply@github.com>'])

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()

const target = git('rev-parse', '--verify', '--end-of-options', `${process.argv[2] ?? 'HEAD'}^{commit}`)
try {
  git('merge-base', '--is-ancestor', BASELINE, target)
} catch {
  console.error('검사 기준 커밋(v0.2.2)이 이력에 없습니다. 전체 이력을 내려받았는지(fetch-depth: 0) 확인하세요.')
  process.exit(1)
}

const lines = git('log', '--format=%H%x1f%an <%ae>%x1f%cn <%ce>', `${BASELINE}..${target}`)
const commits = lines ? lines.split('\n').map((line) => line.split('\x1f')) : []
// 로그에 개인 계정을 다시 적지 않도록 어느 커밋의 어느 칸인지만 알린다.
const rejected = commits.filter(([hash]) => hash !== 'dd8d379b06077fc76c2b44cc4e7d1edf7f702c81').flatMap(([hash, author, committer]) => [
  ...(AUTHORS.has(author) ? [] : [`${hash} 작성자`]),
  ...(COMMITTERS.has(committer) ? [] : [`${hash} 커미터`])
])
if (rejected.length > 0) {
  console.error(`허용하지 않은 계정으로 만든 커밋이 있습니다:\n${rejected.join('\n')}`)
  console.error('git config user.name / user.email 을 배포 계정으로 바꾼 뒤 올리기 전에 커밋을 다시 만드세요.')
  process.exit(1)
}
console.log(`[identity] v0.2.2 이후 커밋 ${commits.length}개의 작성자·커미터가 모두 허용된 계정입니다.`)
