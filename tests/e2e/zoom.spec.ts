import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { copyFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dropRealPath, fixture, launchWith, makePdf, newUserData } from './helpers'

type Kind = 'pdf' | 'hwp'
const READY = { pdf: '.pdf-page__canvas', hwp: '.hwp-page svg' }

const dir = mkdtempSync(join(tmpdir(), 'ssgkimchi-zoom-'))
const makeFile = (kind: Kind, name: string): string => {
  const path = join(dir, `${name}.${kind}`)
  if (kind === 'pdf') writeFileSync(path, makePdf(12))
  else copyFileSync(fixture('biz_plan.hwp'), path)
  return path
}

const percent = async (win: Page, kind: Kind): Promise<number> =>
  parseInt((await win.locator(`.${kind}-zoom`).textContent())!, 10)

const currentPage = (win: Page, kind: Kind): Promise<number> =>
  win.evaluate((name) => {
    const top = document.querySelector(`.${name}-scroll`)!.getBoundingClientRect().top
    const page = [...document.querySelectorAll<HTMLElement>(`.${name}-page`)].find(
      (element) => element.getBoundingClientRect().bottom > top + 1
    )!
    return Number(page.dataset.page)
  }, kind)

/** 문서 위에서 실제 휠 입력을 한 칸 보낸다 */
async function wheel(win: Page, kind: Kind, deltaY: number, ctrl = true): Promise<void> {
  await win.locator(`.${kind}-scroll`).hover()
  if (ctrl) await win.keyboard.down('Control')
  await win.mouse.wheel(0, deltaY)
  if (ctrl) await win.keyboard.up('Control')
}

/** 한 칸에 정확히 한 단계(1.1배)만 바뀌는지 본다. 처리가 겹쳐 걸렸으면 1.21배가 된다. */
async function expectOneStep(win: Page, kind: Kind, deltaY: number): Promise<void> {
  const before = await percent(win, kind)
  await wheel(win, kind, deltaY)
  const expected = before * (deltaY < 0 ? 1.1 : 1 / 1.1)
  await expect.poll(async () => Math.abs((await percent(win, kind)) - expected)).toBeLessThanOrEqual(1.1)
  await win.waitForTimeout(200)
  expect(Math.abs((await percent(win, kind)) - expected)).toBeLessThanOrEqual(1.1)
}

async function show(app: ElectronApplication, win: Page, kind: Kind, path: string): Promise<void> {
  await dropRealPath(app, path)
  await expect(win.locator('.toolbar__filename')).toHaveText(path.split(/[\\/]/).pop()!)
  await win.waitForSelector(READY[kind])
  await win.waitForTimeout(300)
}

test('Ctrl+휠 — PDF 와 한글을 여러 번 바꿔 열어도 한 칸에 한 단계만 바뀐다', async () => {
  const files: Array<[Kind, string]> = [
    ['pdf', makeFile('pdf', '가')],
    ['pdf', makeFile('pdf', '나')],
    ['hwp', makeFile('hwp', '다')],
    ['hwp', makeFile('hwp', '라')],
    ['pdf', join(dir, '가.pdf')],
    ['hwp', join(dir, '다.hwp')]
  ]
  const app = await launchWith()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    for (const [kind, path] of files) {
      await show(app, win, kind, path)
      await expectOneStep(win, kind, 100)
      await expectOneStep(win, kind, 100)
      await expectOneStep(win, kind, -100)
      await expect(win.getByRole('button', { name: '너비 맞춤' })).toHaveAttribute('aria-pressed', 'false')
    }
    // Ctrl 없이 굴리면 배율은 그대로이고 문서만 움직인다
    const before = await percent(win, 'hwp')
    const top = (): Promise<number> => win.locator('.hwp-scroll').evaluate((element) => element.scrollTop)
    const start = await top()
    await wheel(win, 'hwp', 300, false)
    await expect.poll(top).toBeGreaterThan(start)
    expect(await percent(win, 'hwp')).toBe(before)
    // 앱 화면 전체가 확대되지는 않는다
    expect(
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getZoomFactor())
    ).toBe(1)
  } finally {
    await app.close()
  }
})

for (const kind of ['pdf', 'hwp'] as const) {
  test(`${kind} — Ctrl+휠로 바꾼 배율이 다시 켜도 돌아오고, 되돌아가는 중에 굴려도 그 배율에서 한 단계 바뀐다`, async () => {
    const userData = newUserData()
    const path = makeFile(kind, '복원')
    const target = kind === 'pdf' ? 7 : 3

    let saved = 0
    let app = await launchWith(path, {}, userData)
    try {
      const win = await app.firstWindow()
      await win.waitForSelector(READY[kind])
      for (let step = 0; step < 3; step += 1) await expectOneStep(win, kind, 100)
      const input = win.locator(`.${kind}-pageinput`)
      await expect(async () => {
        await input.fill(String(target))
        await input.press('Enter')
        await win.waitForTimeout(700)
        expect(await currentPage(win, kind)).toBe(target)
      }).toPass()
      saved = await percent(win, kind)
    } finally {
      await app.close()
    }

    app = await launchWith(undefined, {}, userData)
    try {
      const win = await app.firstWindow()
      await win.locator('.recent__item').click()
      await win.waitForSelector(READY[kind])
      await expect.poll(() => currentPage(win, kind)).toBe(target)
      expect(await percent(win, kind)).toBe(saved)
      // 크기가 안정되기를 기다리는 1초 안에 굴린다
      await expectOneStep(win, kind, -100)
      saved = await percent(win, kind)
      await win.waitForTimeout(1_500)
      expect(await percent(win, kind)).toBe(saved)
      expect(await currentPage(win, kind)).toBe(target)
    } finally {
      await app.close()
    }

    app = await launchWith(undefined, {}, userData)
    try {
      const win = await app.firstWindow()
      await win.locator('.recent__item').click()
      await win.waitForSelector(READY[kind])
      await win.waitForTimeout(1_500)
      expect(await percent(win, kind)).toBe(saved)
      expect(await currentPage(win, kind)).toBe(target)
    } finally {
      await app.close()
    }
  })

  test(`${kind} — 쪽 번호를 바꾸다 Esc 를 누르면 이동하지 않고, Enter 는 이동한다`, async () => {
    const app = await launchWith(makeFile(kind, '쪽번호'))
    try {
      const win = await app.firstWindow()
      await win.waitForSelector(READY[kind])
      const input = win.locator(`.${kind}-pageinput`)
      const top = (): Promise<number> =>
        win.locator(`.${kind}-scroll`).evaluate((element) => element.scrollTop)
      await win.locator(`.${kind}-scroll`).evaluate((element) => element.scrollTo(0, 60))
      await input.fill('3')
      await input.press('Escape')
      await expect(input).toHaveValue('1')
      await expect(input).not.toBeFocused()
      await win.waitForTimeout(800)
      expect(await top()).toBe(60)

      // 메뉴를 여는 F10 은 확정이 아니므로, 입력 중이던 번호로 이동하면 안 된다.
      await input.fill('3')
      await input.press('F10')
      await expect(win.getByRole('menuitem').first()).toBeFocused()
      await win.waitForTimeout(800)
      expect(await top()).toBe(60)
      await win.keyboard.press('Escape')
      await expect(input).toBeFocused()
      await expect(input).toHaveValue('1')
      expect(await top()).toBe(60)

      await input.fill('3')
      await input.press('Enter')
      await expect.poll(() => currentPage(win, kind)).toBe(3)
    } finally {
      await app.close()
    }
  })
}

test('PDF 에서 Ctrl+F 는 문서 검색 칸으로 초점을 옮긴다', async () => {
  const app = await launchWith(makeFile('pdf', '검색'))
  try {
    const win = await app.firstWindow()
    await win.waitForSelector(READY.pdf)
    await win.locator('.pdf-scroll').click()
    await win.keyboard.press('Control+F')
    const search = win.locator('.pdf-search__input')
    await expect(search).toBeFocused()
    await win.keyboard.type('Page 3')
    await expect(search).toHaveValue('Page 3')
  } finally {
    await app.close()
  }
})
