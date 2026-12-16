import { test, expect, type ElectronApplication } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchWith, newUserData } from './helpers'

// 앱 버전보다 늘 큰 번호를 쓴다.
const release = (version: string): Record<string, string> => ({
  SSGKIMCHI_RELEASE_JSON: JSON.stringify({
    draft: false,
    prerelease: false,
    tag_name: `v${version}`,
    body: '## 바뀐 점\n- <img src=x onerror=alert(1)>여는 속도 개선\n- **긴 이름** 수정, [자세히](https://example.com/a)'
  })
})
const appVersion = (JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')) as { version: string }).version
const settings = (userData: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(userData, 'settings.json'), 'utf8')) as Record<string, unknown>

/** 앱을 켜서 시험하고 완전히 끈다 */
async function run(
  userData: string,
  env: Record<string, string>,
  body: (app: ElectronApplication) => Promise<void>
): Promise<void> {
  const app = await launchWith(undefined, env, userData)
  try {
    await body(app)
  } finally {
    await app.close()
  }
}

test('새 버전을 알리고 변경 내용을 보여 준다. 건너뛰면 다시 켜도 조용하고 다음 버전은 다시 알린다', async () => {
  const userData = newUserData()
  await run(userData, release('99.0.0'), async (app) => {
    const win = await app.firstWindow()
    const notice = win.getByRole('region', { name: '새 버전 알림' })
    await expect(notice).toContainText('99.0.0')
    await notice.getByRole('button', { name: '변경 내용 보기' }).click()
    const notes = win.getByRole('region', { name: '99.0.0 변경 내용' })
    await expect(notes).toContainText('여는 속도 개선')
    // 기호 대신 제목·목록·굵은 글씨로 보이고, 링크는 이름만 남는다
    await expect(notes.getByRole('heading', { name: '바뀐 점', exact: true })).toBeVisible()
    await expect(notes.getByRole('listitem')).toHaveText(['•여는 속도 개선', '•긴 이름 수정, 자세히'])
    await expect(notes.locator('strong')).toHaveText('긴 이름')
    expect(await notes.locator('img, a').count()).toBe(0)
    // 창이 떠 있는 동안 같은 내용의 줄은 숨고, 닫으면 누른 단추로 돌아온다
    await expect(win.locator('.update-notice')).toBeHidden()
    await expect(win.getByRole('dialog')).toContainText(`설치된 버전 ${appVersion}`)
    await win.keyboard.press('Escape')
    await expect(notice).toBeVisible()
    await expect(notice.getByRole('button', { name: '변경 내용 보기' })).toBeFocused()
    await notice.getByRole('button', { name: '이 버전 건너뛰기' }).click()
    await expect(notice).toHaveCount(0)
  })
  expect(settings(userData)).toEqual({ autoCheck: true, snoozeUntil: null, skippedVersion: '99.0.0' })

  await run(userData, release('99.0.0'), async (app) => {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    // 확인이 끝났는데도 알림이 없어야 한다
    await expect.poll(() => win.evaluate(async () => (await window.api.getUpdateState())?.suppressed)).toBe('skipped')
    await expect(win.locator('.update-notice')).toHaveCount(0)
    await win.getByRole('button', { name: '업데이트', exact: true }).click()
    await expect(win.getByRole('dialog')).toContainText('새 버전 99.0.0')
    await expect(win.getByRole('dialog')).toContainText('99.0.0 버전은 건너뜁니다')
  })

  await run(userData, release('99.0.1'), async (app) => {
    const win = await app.firstWindow()
    await expect(win.locator('.update-notice')).toContainText('99.0.1')
  })
})

test('7일 동안 안 보기는 다시 켜도 유지되고, 기간이 지나면 다시 알린다', async () => {
  const userData = newUserData()
  await run(userData, release('99.0.0'), async (app) => {
    const win = await app.firstWindow()
    await win.getByRole('button', { name: '7일 동안 안 보기' }).click()
    await expect(win.locator('.update-notice')).toHaveCount(0)
  })
  const until = settings(userData).snoozeUntil as number
  expect(Math.abs(until - Date.now() - 7 * 86_400_000)).toBeLessThan(60_000)

  await run(userData, release('99.0.0'), async (app) => {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    await expect.poll(() => win.evaluate(async () => (await window.api.getUpdateState())?.suppressed)).toBe('snoozed')
    await expect(win.locator('.update-notice')).toHaveCount(0)
  })

  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ autoCheck: true, snoozeUntil: Date.now() - 1 }))
  await run(userData, release('99.0.0'), async (app) => {
    await (await app.firstWindow()).locator('.update-notice').waitFor()
  })
})

test('시작할 때 확인을 끄면 다시 켜도 꺼져 있고 확인하지 않는다. 직접 확인은 된다', async () => {
  const userData = newUserData()
  await run(userData, {}, async (app) => {
    const win = await app.firstWindow()
    await win.getByRole('button', { name: '업데이트', exact: true }).click()
    const toggle = win.getByRole('switch', { name: '시작할 때 새 버전 확인' })
    await expect(toggle).toBeChecked()
    await toggle.click()
    await expect(toggle).not.toBeChecked()
  })
  expect(settings(userData).autoCheck).toBe(false)

  await run(userData, release('99.0.0'), async (app) => {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    await win.waitForTimeout(1_000)
    expect((await win.evaluate(() => window.api.getUpdateState()))?.phase).toBe('idle')
    await win.getByRole('button', { name: '업데이트', exact: true }).click()
    await expect(win.getByRole('switch', { name: '시작할 때 새 버전 확인' })).not.toBeChecked()
    await win.getByRole('button', { name: '지금 확인' }).click()
    await expect(win.getByRole('dialog')).toContainText('새 버전 99.0.0')
  })
})

for (const [name, breakFile] of [
  ['깨졌으면', (path: string) => writeFileSync(path, '{"autoCheck": tr')],
  ['읽을 수 없으면', (path: string) => mkdirSync(path)]
] as const) {
  test(`설정 파일이 ${name} 자동 확인을 하지 않고, 설정 화면에도 꺼진 것으로 보인다`, async () => {
    const userData = newUserData()
    breakFile(join(userData, 'settings.json'))
    await run(userData, release('99.0.0'), async (app) => {
      const win = await app.firstWindow()
      await win.waitForSelector('.empty')
      await win.waitForTimeout(1_000)
      expect((await win.evaluate(() => window.api.getUpdateState()))?.phase).toBe('idle')
      await win.getByRole('button', { name: '업데이트', exact: true }).click()
      const toggle = win.getByRole('switch', { name: '시작할 때 새 버전 확인' })
      await expect(toggle).toBeVisible()
      await expect(toggle).not.toBeChecked()
      if (name !== '깨졌으면') return
      await toggle.click()
      await expect(toggle).toBeChecked()
    })
    if (name === '깨졌으면') expect(settings(userData).autoCheck).toBe(true)
  })
}

test('가장 작은 창에서도 업데이트 창의 단추에 닿을 수 있다', async () => {
  await run(newUserData(), release('99.0.0'), async (app) => {
    const win = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(760, 480))
    await win.getByRole('button', { name: '변경 내용 보기' }).click()
    // 창이 작다고 상자가 눌려 글자가 밖으로 넘치거나 변경 내용이 안 보이면 안 된다(넘치는 만큼은 창 안에서 스크롤).
    const status = win.locator('.update-dialog__status')
    expect(await status.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
    const notes = win.locator('.update-dialog__notes')
    expect(await notes.evaluate((el) => el.clientHeight)).toBeGreaterThanOrEqual(80)
    if (process.env['SSGKIMCHI_SHOT']) await win.screenshot({ path: process.env['SSGKIMCHI_SHOT'] })
    const close = win.getByRole('dialog').getByRole('button', { name: '닫기' })
    await close.click()
    await expect(win.getByRole('dialog')).toHaveCount(0)
  })
})
