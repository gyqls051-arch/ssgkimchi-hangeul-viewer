import { test, expect } from '@playwright/test'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fixture, launchWith, newUserData } from './helpers'

// 세션을 만들기만 해도 Chromium 이 맞춤법 사전을 받으러 나갔다. 앱 코드가 아니라 네트워크 기록으로 확인한다.
test('새 프로필에서 자동 확인을 끄면 어떤 세션에서도 인터넷 요청이 나가지 않는다', async () => {
  const userData = newUserData()
  const log = join(userData, 'net-log.json')
  // 예전 버전이 사전 언어를 저장해 둔 프로필도 같아야 한다
  writeFileSync(join(userData, 'Preferences'), JSON.stringify({ spellcheck: { dictionaries: ['ko', 'en-US'] } }))
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ autoCheck: false }))
  const app = await launchWith(fixture('sample.pdf'), {}, userData, [`--log-net-log=${log}`, '--lang=ko'])
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.pdf-page__canvas')
    // electron-updater 가 쓰는 세션과, 저장되는 별도 세션
    const languages = await app.evaluate(({ session }) =>
      [session.defaultSession, session.fromPartition('electron-updater'), session.fromPartition('persist:other')].map(
        (one) => [one.isSpellCheckerEnabled(), one.getSpellCheckerLanguages()]
      )
    )
    expect(languages).toEqual(Array(3).fill([false, []]))
    await win.locator('.pdf-search__input').fill('mispeled wrod')
    await win.waitForTimeout(6_000)
  } finally {
    await app.close()
  }
  try {
    const text = readFileSync(log, 'utf8')
    expect(text).toContain('constants') // 기록이 실제로 남았는지
    expect([...new Set(text.match(/(?:https?|wss?):\/\/[^"\\\s]+/gu) ?? [])]).toEqual([])
    expect(existsSync(join(userData, 'Dictionaries', 'ko-3-0.bdic'))).toBe(false)
  } finally {
    rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
})
