/** 업데이트 판단에 쓰는 안정 버전(x.y.z) 비교. electron 의존이 없어 단위 테스트가 직접 부른다. */
const STABLE_VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u

export interface VersionTuple {
  major: bigint
  minor: bigint
  patch: bigint
}

export function parseStableVersion(value: string): VersionTuple | null {
  const match = STABLE_VERSION.exec(value)
  if (!match) return null
  return {
    major: BigInt(match[1]),
    minor: BigInt(match[2]),
    patch: BigInt(match[3])
  }
}

export function compareVersions(left: VersionTuple, right: VersionTuple): number {
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (left[key] < right[key]) return -1
    if (left[key] > right[key]) return 1
  }
  return 0
}

/** GitHub "latest release" 응답에서 안정 버전만 꺼낸다. 초안·시험판·형식이 다른 태그는 null. */
export function stableVersionFromRelease(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const release = value as Record<string, unknown>
  if (release['draft'] !== false || release['prerelease'] !== false) return null
  const tag = release['tag_name']
  if (typeof tag !== 'string' || !tag.startsWith('v')) return null
  const version = tag.slice(1)
  return parseStableVersion(version) ? version : null
}
