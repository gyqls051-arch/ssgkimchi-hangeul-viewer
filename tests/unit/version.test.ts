import { describe, expect, it } from 'vitest'
import { compareVersions, parseStableVersion, stableVersionFromRelease } from '../../src/main/version'

const compare = (left: string, right: string): number =>
  compareVersions(parseStableVersion(left)!, parseStableVersion(right)!)

describe('버전 비교', () => {
  it('자릿수를 글자가 아니라 숫자로 비교한다', () => {
    expect(compare('0.10.0', '0.9.9')).toBe(1)
    expect(compare('0.2.2', '0.2.10')).toBe(-1)
    expect(compare('1.0.0', '1.0.0')).toBe(0)
  })

  it.each(['1.2', 'v1.2.3', '1.2.3-beta', '01.2.3', ''])('안정 버전이 아닌 %s 는 거부', (value) => {
    expect(parseStableVersion(value)).toBeNull()
  })
})

describe('GitHub 최신 릴리스 응답', () => {
  const release = { draft: false, prerelease: false, tag_name: 'v0.3.0' }

  it('정식 릴리스의 버전을 돌려준다', () => {
    expect(stableVersionFromRelease(release)).toBe('0.3.0')
  })

  it.each([
    { ...release, draft: true },
    { ...release, prerelease: true },
    { ...release, tag_name: '0.3.0' },
    { ...release, tag_name: 'v0.3.0-rc.1' },
    { message: 'API rate limit exceeded' },
    null,
    []
  ])('초안·시험판·알 수 없는 응답은 버전으로 쓰지 않는다 (%#)', (value) => {
    expect(stableVersionFromRelease(value)).toBeNull()
  })
})
