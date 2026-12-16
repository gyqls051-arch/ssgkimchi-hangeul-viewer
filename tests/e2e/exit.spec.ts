import { test, expect, type ElectronApplication } from '@playwright/test'
import { fixture, launchWith } from './helpers'

const clickQuit = (app: ElectronApplication): Promise<void> =>
  app.evaluate(({ Menu }) => {
    const file = Menu.getApplicationMenu()!.items.find((item) => item.label === '파일')!
    file.submenu!.items.find((item) => item.label === '종료')!.click()
  })

test('파일 메뉴의 종료도 창 X 와 같은 확인을 거치고, 계속 보기·Esc 뒤에 다시 물을 수 있다', async () => {
  const app = await launchWith(fixture('sample.pdf'), { SSGKIMCHI_EXIT_CONFIRM: '1' })
  const win = await app.firstWindow()
  await win.waitForSelector('.pdf-page__canvas')
  const dialog = win.getByRole('dialog', { name: '싹싹김치 한글뷰어를 종료할까요?' })

  await clickQuit(app)
  await dialog.getByRole('button', { name: '계속 보기' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(win.locator('.pdf-page__canvas').first()).toBeVisible()

  // 메뉴를 거치지 않은 app.quit() 도 같은 확인으로 간다
  await app.evaluate(({ app: main }) => main.quit())
  await dialog.waitFor()
  await win.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await dialog.waitFor()
  const closed = app.waitForEvent('close')
  await dialog.getByRole('button', { name: '종료하기' }).click()
  await closed
})
