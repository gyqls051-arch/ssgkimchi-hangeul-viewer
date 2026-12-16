import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { fixture, launchBlank, launchWith, recordExternal } from './helpers'

const resize = (app: ElectronApplication, width: number, height: number): Promise<void> =>
  app.evaluate(({ BrowserWindow }, size) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.unmaximize()
    win.setSize(size.width, size.height)
  }, { width, height })

/**
 * 크기를 바꾼 뒤 화면이 그 폭으로 다시 그려질 때까지 기다린다.
 * 제목줄을 직접 그리는 창은 모니터 밖에 있으면 Windows 가 테두리(16px)까지 안쪽으로 준다.
 */
const resized = (win: Page, width: number): Promise<void> =>
  expect.poll(() => win.evaluate((size) => [size, size + 16].includes(innerWidth), width)).toBe(true)

/** 배너가 다른 단추·문서 영역과 겹치지 않고, 창 안에 원본 비율로 다 보이는지 */
async function expectClear(win: Page): Promise<void> {
  const result = await win.evaluate(() => {
    const promo = document.querySelector('.promo')!
    const box = promo.getBoundingClientRect()
    const image = document.querySelector<HTMLImageElement>('.promo__image')!
    const shown = image.getBoundingClientRect()
    const tag = document.querySelector('.promo__tag')!.getBoundingClientRect()
    const overlaps = [...document.querySelectorAll('.app button, .app input, .stage, .toolbar')]
      .filter((element) => !promo.contains(element))
      .filter((element) => {
        // 스크롤 영역 안의 단추는 화면에 보이는 부분(.stage)으로 잘린다
        const rect = element.getBoundingClientRect()
        const stage = document.querySelector('.stage')!.getBoundingClientRect()
        const bottom = element.closest('.stage') ? Math.min(rect.bottom, stage.bottom) : rect.bottom
        return rect.width > 0 && rect.top < bottom && bottom > box.top + 0.5 && rect.top < box.bottom
      })
      .map((element) => element.className)
    return {
      overlaps,
      loaded: image.complete && image.naturalWidth,
      ratio: shown.width / shown.height,
      inside: box.bottom <= innerHeight + 0.5 && shown.right <= innerWidth && tag.left >= 0 && tag.width > 0,
      tagOverImage: tag.right > shown.left,
      wide: document.documentElement.scrollWidth > innerWidth
    }
  })
  expect(result).toMatchObject({ overlaps: [], loaded: 1680, inside: true, tagOverImage: false, wide: false })
  expect(result.ratio).toBeCloseTo(8.4, 1)
}

test('배너는 인터넷 없이도, 작은 창과 큰 창에서도 다 보이고 아무것도 가리지 않는다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    // 앱 안의 파일(app://)이 아닌 모든 요청을 끊고, 시도했는지도 적는다.
    await app.evaluate(({ session }) => {
      const tried: string[] = []
      ;(globalThis as unknown as { tried: string[] }).tried = tried
      session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
        const outside = !/^(?:app|blob|data|devtools):/u.test(details.url)
        if (outside) tried.push(details.url)
        callback({ cancel: outside })
      })
    })
    await win.reload()
    await win.waitForSelector('.empty')
    const promo = win.getByRole('complementary', { name: '광고' })
    await expect(promo.locator('.promo__tag')).toHaveText('AD')
    await expect(promo.getByRole('button', { name: /OFFCUT 광고.*offcut\.dev/u })).toBeVisible()
    for (const [width, height] of [[1200, 820], [760, 480], [1920, 1080]]) {
      await resize(app, width, height)
      await resized(win, width)
      await expectClear(win)
    }
    expect(await app.evaluate(() => (globalThis as unknown as { tried: string[] }).tried)).toEqual([])
  } finally {
    await app.close()
  }
})

for (const [name, selector] of [
  ['sample.pdf', '.pdf-page__canvas'],
  ['biz_plan.hwp', '.hwp-page svg'],
  ['sample.docx', '.docx-host .docx-wrapper > *'],
  ['sample.xlsx', '.xlsx-host table'],
  ['sample.pptx', '.pptx-slide__canvas']
]) {
  test(`배너는 가장 작은 창에서 ${name} 의 도구와 본문을 가리지 않는다`, async () => {
    const app = await launchWith(fixture(name))
    try {
      const win = await app.firstWindow()
      await win.waitForSelector(selector)
      await resize(app, 760, 480)
      await resized(win, 760)
      await expectClear(win)
    } finally {
      await app.close()
    }
  })
}

test('배너를 누르면 정해진 주소만 연다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    const opened = await recordExternal(app)
    await win.locator('.promo__link').click()
    await expect.poll(opened).toEqual(['https://www.offcut.dev/'])
  } finally {
    await app.close()
  }
})
