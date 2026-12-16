import { describe, expect, it } from 'vitest'
import {
  DEFAULT_UPDATE_PREFS,
  normalizeUpdatePrefs,
  plainReleaseNotes,
  SNOOZE_MS,
  suppression
} from '../../src/shared/updatePrefs'

const NOW = Date.UTC(2026, 11, 16)
const DAY = 24 * 60 * 60 * 1000

describe('새 버전 알림 설정 읽기', () => {
  it('기본은 켜짐이고 미루거나 건너뛴 것이 없다', () => {
    expect(normalizeUpdatePrefs({}, NOW)).toEqual(DEFAULT_UPDATE_PREFS)
    expect(DEFAULT_UPDATE_PREFS.autoCheck).toBe(true)
  })

  it.each([undefined, null, [], 'x', 1])('통째로 알아볼 수 없는 %j 는 꺼짐', (value) => {
    expect(normalizeUpdatePrefs(value, NOW).autoCheck).toBe(false)
  })

  it.each(['false', 'true', '', 0, 1, null, {}, []])('참·거짓이 아닌 자동 확인 %j 는 꺼짐', (value) => {
    expect(normalizeUpdatePrefs({ autoCheck: value }, NOW).autoCheck).toBe(false)
  })

  it.each([-1, 0, Number.NaN, Infinity, '1', NOW + 32 * DAY])('이상한 미루기 시각 %j 는 버린다', (value) => {
    expect(normalizeUpdatePrefs({ snoozeUntil: value }, NOW).snoozeUntil).toBeNull()
  })

  it.each(['', 'v0.3.0', '0.3', 3])('버전이 아닌 건너뛰기 %j 는 버린다', (value) => {
    expect(normalizeUpdatePrefs({ skippedVersion: value }, NOW).skippedVersion).toBeNull()
  })
})

describe('알림을 보이지 않는 조건', () => {
  it('7일이 지나면 다시 알린다', () => {
    expect(SNOOZE_MS).toBe(7 * DAY)
    const prefs = { ...DEFAULT_UPDATE_PREFS, snoozeUntil: NOW + SNOOZE_MS }
    expect(suppression(prefs, '0.3.0', NOW + 7 * DAY - 1)).toBe('snoozed')
    expect(suppression(prefs, '0.3.0', NOW + 7 * DAY)).toBeNull()
  })

  it('건너뛴 버전만 막고 다음 버전은 알린다', () => {
    const prefs = { ...DEFAULT_UPDATE_PREFS, skippedVersion: '0.3.0' }
    expect(suppression(prefs, '0.3.0', NOW)).toBe('skipped')
    expect(suppression(prefs, '0.3.1', NOW)).toBeNull()
  })
})

describe('변경 내용', () => {
  it('태그·제어문자를 지우고 줄바꿈은 남긴다', () => {
    expect(plainReleaseNotes('<p>하나</p>\r\n둘\u0000\u202e셋')).toBe('하나\n둘  셋')
    expect(plainReleaseNotes(null)).toBe('')
  })

  it('1,000자에서 자르고 그림 문자를 반으로 가르지 않는다', () => {
    const notes = plainReleaseNotes('😀'.repeat(1_500))
    expect([...notes]).toHaveLength(1_001)
    expect(notes.endsWith('😀…')).toBe(true)
  })
})
