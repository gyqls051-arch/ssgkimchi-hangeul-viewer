import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchWith, makeHwp, makePdf, newUserData } from './helpers'

// 세 형식 모두 매 세 번째 쪽이 낮은 60쪽 문서다.
const FORMATS = ['pdf', 'hwp', 'hwpx'] as const
type Format = (typeof FORMATS)[number]
let dir: string
test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ssgkimchi-mixed-'))
  writeFileSync(join(dir, '섞인쪽.pdf'), makePdf(60))
  for (const format of ['hwp', 'hwpx'] as const) {
    writeFileSync(join(dir, `섞인쪽.${format}`), await makeHwp(60, format))
  }
})
test.afterAll(() => rmSync(dir, { recursive: true, force: true }))

const READY = '.pdf-page__canvas, .hwp-page svg'

/** 화면 위 가장자리에 걸린 쪽 + 그 쪽에서 지나간 비율 */
const at = (win: Page): Promise<number> =>
  win.evaluate(() => {
    const top = document.querySelector('.pdf-scroll, .hwp-scroll')!.getBoundingClientRect().top
    const page = [...document.querySelectorAll<HTMLElement>('.pdf-page, .hwp-page')].find(
      (element) => element.getBoundingClientRect().bottom > top + 1
    )!
    const rect = page.getBoundingClientRect()
    return Number(page.dataset.page) + (top - rect.top) / rect.height
  })
const zoom = async (win: Page): Promise<number> =>
  parseInt((await win.locator('.pdf-zoom, .hwp-zoom').textContent())!, 10)

/** 움직임과 쪽 그리기가 모두 끝난 뒤의 자리 */
async function settled(win: Page): Promise<number> {
  await win.waitForTimeout(2_500)
  return at(win)
}

async function open(
  format: Format,
  userData = newUserData()
): Promise<{ app: ElectronApplication; win: Page }> {
  const app = await launchWith(join(dir, `섞인쪽.${format}`), {}, userData)
  const win = await app.firstWindow()
  await win.waitForSelector(READY)
  // 너비맞춤 배율이 정해질 때까지
  await expect.poll(() => zoom(win)).toBeGreaterThan(110)
  return { app, win }
}

/** 화면 크기에 기대지 않고 원하는 배율 근처로 맞춘다 */
async function setZoom(win: Page, target: number): Promise<void> {
  for (let step = 0; step < 12 && (await zoom(win)) < target / 1.1; step += 1) {
    await win.getByRole('button', { name: '확대' }).click()
  }
  for (let step = 0; step < 12 && (await zoom(win)) > target * 1.1; step += 1) {
    await win.getByRole('button', { name: '축소' }).click()
  }
}

async function type(win: Page, page: number): Promise<void> {
  const input = win.locator('.pdf-pageinput, .hwp-pageinput')
  await input.fill(String(page))
  await input.press('Enter')
}

async function ctrlWheel(win: Page, deltaY: number): Promise<void> {
  await win.locator('.pdf-scroll, .hwp-scroll').hover()
  await win.keyboard.down('Control')
  await win.mouse.wheel(0, deltaY)
  await win.keyboard.up('Control')
}

for (const format of FORMATS) {
  test(`${format} — 크기가 섞인 긴 문서에서 쪽 번호를 한 번만 입력해도 그 쪽에 멈춘다`, async () => {
    const { app, win } = await open(format)
    try {
      for (const target of [189, 142, 100, 300]) {
        await setZoom(win, target)
        for (const page of [40, 7, 46, 1]) {
          await type(win, page)
          expect(await settled(win), `${await zoom(win)}% 에서 ${page}쪽`).toBeCloseTo(page, 1)
          await expect(win.locator('.pdf-pageinput, .hwp-pageinput')).toHaveValue(String(page))
        }
      }
    } finally {
      await app.close()
    }
  })

  test(`${format} — 문서가 뜨자마자 이동해도 그 쪽에 멈춘다`, async () => {
    const { app, win } = await open(format)
    try {
      await type(win, 40)
      expect(await settled(win)).toBeCloseTo(40, 1)
    } finally {
      await app.close()
    }
  })

  for (const wait of [0, 150, 2_500]) {
    test(`${format} — 이동하고 ${wait}ms 뒤에 Ctrl+휠을 굴려도 이동하려던 쪽을 지킨다`, async () => {
      const { app, win } = await open(format)
      try {
        await setZoom(win, 189)
        await type(win, 45)
        await win.waitForTimeout(wait)
        const before = await zoom(win)
        for (const delta of [-100, 100, 100]) await ctrlWheel(win, delta)
        expect(await settled(win)).toBeCloseTo(45, 1)
        expect(Math.abs((await zoom(win)) - before / 1.1)).toBeLessThanOrEqual(1.5)
      } finally {
        await app.close()
      }
    })
  }

  test(`${format} — 이동한 뒤 직접 움직였으면 확대해도 움직인 자리를 지킨다`, async () => {
    const { app, win } = await open(format)
    try {
      await setZoom(win, 189)
      await type(win, 30)
      await settled(win)
      await win.locator('.pdf-scroll, .hwp-scroll').hover()
      for (let turn = 0; turn < 12; turn += 1) await win.mouse.wheel(0, 400)
      const moved = await settled(win)
      expect(moved).toBeGreaterThan(31)
      await ctrlWheel(win, 100)
      expect(await settled(win)).toBeCloseTo(moved, 1)
      await win.getByRole('button', { name: '너비 맞춤' }).click()
      expect(Math.floor((await settled(win)) + 0.01)).toBe(Math.floor(moved + 0.01))
    } finally {
      await app.close()
    }
  })

  test(`${format} — 크기가 섞인 긴 문서도 다시 켜면 보던 자리로 돌아온다`, async () => {
    const userData = newUserData()
    const first = await open(format, userData)
    try {
      await setZoom(first.win, 189)
      await type(first.win, 52)
      expect(await settled(first.win)).toBeCloseTo(52, 1)
    } finally {
      await first.app.close()
    }
    const app = await launchWith(undefined, {}, userData)
    try {
      const win = await app.firstWindow()
      await win.locator('.recent__item').click()
      await win.waitForSelector(READY)
      expect(await settled(win)).toBeCloseTo(52, 1)
    } finally {
      await app.close()
    }
  })
}
