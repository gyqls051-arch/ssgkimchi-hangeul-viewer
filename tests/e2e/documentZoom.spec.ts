import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { dropRealPath, fixture, launchBlank } from './helpers'

const percent = async (win: Page): Promise<number> =>
  Number((await win.locator('.docbar__zoom').textContent())?.replace(/[^0-9]/gu, ''))

const chromiumZoomFactor = async (app: ElectronApplication): Promise<number> =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getZoomFactor())

const pageWidth = async (win: Page, selector: string): Promise<number> =>
  (await win.locator(selector).first().boundingBox())!.width

async function pickMenu(win: Page, name: string): Promise<void> {
  await win.getByRole('button', { name: '메뉴', exact: true }).click()
  await win.getByRole('menuitem').filter({ has: win.getByText(name, { exact: true }) }).click()
}

test('메뉴와 Ctrl 키는 문서 배율만 바꾸고 Chromium 창 배율은 1로 둔다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    await dropRealPath(app, fixture('sample.pdf'))
    await win.locator('.pdf-page__canvas').first().waitFor()
    await expect(win.locator('.docbar__zoom')).toBeVisible()
    // 모든 쪽 크기를 읽기 전에는 첫 쪽이 캔버스 크기로만 잡혀 배율 비율이 흔들린다.
    await expect
      .poll(() => win.locator('.pdf-page').first().evaluate((element) => (element as HTMLElement).style.width))
      .not.toBe('')

    const width = (): Promise<number> => pageWidth(win, '.pdf-page')
    const toolbarBefore = await width()
    await win.getByRole('button', { name: '확대', exact: true }).click()
    const toolbarAfter = await width()
    expect(toolbarAfter / toolbarBefore).toBeCloseTo(1.2, 1)

    // 첫 화면의 너비 맞춤 배율이 높은 작은 시험 PDF에서는 두 번 연속 확대가 상한에 닿는다.
    // 상한 검사가 아니라 메뉴 동작 비율을 보는 시험이므로 도구 단추로 충분히 낮춰 둔다.
    await win.getByRole('button', { name: '축소', exact: true }).click()
    await win.getByRole('button', { name: '축소', exact: true }).click()
    const menuBefore = await width()
    await pickMenu(win, '확대')
    await expect.poll(async () => (await width()) / menuBefore).toBeCloseTo(1.2, 1)
    expect(await chromiumZoomFactor(app)).toBe(1)

    const minusBefore = await width()
    await win.keyboard.press('Control+Minus')
    await expect.poll(width).toBeLessThan(minusBefore)
    expect(await chromiumZoomFactor(app)).toBe(1)

    const equalBefore = await width()
    await win.keyboard.press('Control+Equal')
    await expect.poll(width).toBeGreaterThan(equalBefore)
    const plusBefore = await width()
    await win.keyboard.press('Control++')
    await expect.poll(width).toBeGreaterThan(plusBefore)

    await win.keyboard.press('Control+Digit0')
    await expect.poll(() => percent(win)).toBe(100)
    expect(await chromiumZoomFactor(app)).toBe(1)

    await win.keyboard.press('Control+NumpadAdd')
    await expect.poll(() => percent(win)).toBeGreaterThan(100)
    await win.keyboard.press('Control+NumpadSubtract')
    await expect.poll(() => percent(win)).toBeLessThan(120)
    await win.keyboard.press('Control+Numpad0')
    await expect.poll(() => percent(win)).toBe(100)
  } finally {
    await app.close()
  }
})

for (const [name, pageSelector] of [
  ['biz_plan.hwp', '.hwp-page'],
  ['sample.docx', '.docx-host section.docx']
] as const) {
test(`${name} 문서에서도 메뉴 확대는 문서 배율을 키운다`, async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    await dropRealPath(app, fixture(name))
    await win.locator(pageSelector).first().waitFor()
    // 문서 DOM 이 보인 직후 React 의 배율 명령 listener 가 붙기 전일 수 있으므로 한 번 그릴 시간을 준다.
    await win.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    )
    const before = await pageWidth(win, pageSelector)
    await pickMenu(win, '확대')
    await expect.poll(() => pageWidth(win, pageSelector)).toBeGreaterThan(before)
    expect(await chromiumZoomFactor(app)).toBe(1)
  } finally {
    await app.close()
  }
})
}

test('홈과 배율이 없는 Excel 문서에서는 메뉴 확대가 흐려 있고 아무것도 바꾸지 않는다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    await win.getByRole('button', { name: '메뉴', exact: true }).click()
    const zoomIn = win.getByRole('menuitem').filter({ has: win.getByText('확대', { exact: true }) })
    await expect(zoomIn).toHaveAttribute('aria-disabled', 'true')
    await zoomIn.click({ force: true })
    await expect(win.locator('.empty')).toBeVisible()
    await win.keyboard.press('Escape')

    await dropRealPath(app, fixture('sample.xlsx'))
    await win.locator('.xlsx-grid td').first().waitFor()
    await expect(win.locator('.docbar__zoom')).toHaveCount(0)
    const grid = await win.locator('.xlsx-grid').first().boundingBox()
    await app.evaluate(({ BrowserWindow, Menu }) => {
      const contents = BrowserWindow.getAllWindows()[0].webContents
      Menu.getApplicationMenu()!.getMenuItemById('zoomIn')!.click(undefined, BrowserWindow.getAllWindows()[0], contents)
    })
    await expect(win.locator('.docbar__zoom')).toHaveCount(0)
    expect(await chromiumZoomFactor(app)).toBe(1)
    expect(await win.locator('.xlsx-grid').first().boundingBox()).toMatchObject({
      width: grid!.width,
      height: grid!.height
    })
  } finally {
    await app.close()
  }
})
