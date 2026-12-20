import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import UpdateNotice from '../../src/renderer/src/shell/UpdateNotice'
import type { UpdateSnapshot } from '../../src/preload/api'

const base: UpdateSnapshot = {
  revision: 1,
  phase: 'error',
  delivery: 'auto',
  currentVersion: '0.2.5',
  errorCode: 'install',
  canReinstall: true,
  prefs: { autoCheck: true, snoozeUntil: null, skippedVersion: null }
}
const render = (snapshot: UpdateSnapshot): string =>
  renderToStaticMarkup(
    createElement(UpdateNotice, { snapshot, hidden: false, onDetails: () => undefined, onSnooze: () => undefined, onSkip: () => undefined, onDismiss: () => undefined })
  )

describe('설치를 마치지 못했을 때의 알림 띠', () => {
  it('업데이트 창을 열지 않아도 "다시 설치하기"가 보인다', () => {
    const html = render(base)
    expect(html).toContain('지난 업데이트 설치를 마치지 못했어요.')
    expect(html).toContain('다시 설치하기')
    expect(html).not.toContain('7일 동안 안 보기')
  })

  it('받아 둔 설치 파일이 없으면 "자세히 보기"로 안내한다', () => {
    const html = render({ ...base, canReinstall: false })
    expect(html).toContain('자세히 보기')
    expect(html).not.toContain('다시 설치하기')
  })

  it('새 버전 알림은 지금처럼 나온다', () => {
    const html = render({ ...base, phase: 'available', errorCode: undefined, availableVersion: '0.3.0' })
    expect(html).toContain('0.3.0')
    expect(html).toContain('변경 내용 보기')
  })
})
