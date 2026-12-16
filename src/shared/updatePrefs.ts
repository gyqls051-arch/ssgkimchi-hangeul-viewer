import type { UpdatePrefs } from '../preload/api'

/** "7일 동안 안 보기" 의 길이 */
export const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000
/** 시계를 앞으로 돌려놓고 저장했던 값이 몇 년씩 알림을 막지 않게 하는 상한 */
const MAX_SNOOZE_AHEAD_MS = 31 * 24 * 60 * 60 * 1000
const STABLE_VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u

export const DEFAULT_UPDATE_PREFS: Readonly<UpdatePrefs> = {
  autoCheck: true,
  snoozeUntil: null,
  skippedVersion: null
}

/**
 * settings.json 에서 읽은 값을 쓸 수 있는 설정으로 바꾼다. 항목 하나가 이상하면 그 항목만 버리며,
 * 자동 확인은 꺼짐이 된다.
 * 파일 전체를 알아볼 수 없으면 사용자가 꺼 두었을 수 있으므로 자동 확인을 끈다.
 */
export function normalizeUpdatePrefs(value: unknown, now: number): UpdatePrefs {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ...DEFAULT_UPDATE_PREFS, autoCheck: false }
  }
  const { autoCheck, snoozeUntil, skippedVersion } = value as Record<string, unknown>
  return {
    // 예전 파일처럼 항목이 없으면 기본값. 있는데 참·거짓이 아니면 끄려던 값일 수 있어 요청하지 않는다.
    autoCheck: autoCheck === undefined ? DEFAULT_UPDATE_PREFS.autoCheck : autoCheck === true,
    snoozeUntil:
      typeof snoozeUntil === 'number' &&
      Number.isFinite(snoozeUntil) &&
      snoozeUntil > 0 &&
      snoozeUntil <= now + MAX_SNOOZE_AHEAD_MS
        ? snoozeUntil
        : null,
    skippedVersion:
      typeof skippedVersion === 'string' && STABLE_VERSION.test(skippedVersion)
        ? skippedVersion
        : null
  }
}

/** 새 버전을 먼저 알리지 않는 까닭. 알려도 되면 null. 직접 확인한 결과에는 적용하지 않는다. */
export function suppression(
  prefs: UpdatePrefs,
  version: string,
  now: number
): 'skipped' | 'snoozed' | null {
  if (prefs.skippedVersion === version) return 'skipped'
  return prefs.snoozeUntil !== null && now < prefs.snoozeUntil ? 'snoozed' : null
}

const MAX_NOTES_CHARS = 1_000

/** 배포 글을 화면에 보일 짧은 글로 바꾼다. 태그와 제어문자를 지우고 길면 자른다. */
export function plainReleaseNotes(value: unknown): string {
  if (typeof value !== 'string') return ''
  const text = value
    .replace(/\r\n?/gu, '\n')
    .replace(/<[^>\n]*>/gu, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, ' ')
    .replace(/\n{3,}/gu, '\n\n')
    .trim()
  const characters = [...text]
  return characters.length > MAX_NOTES_CHARS
    ? `${characters.slice(0, MAX_NOTES_CHARS).join('').trimEnd()}…`
    : text
}
