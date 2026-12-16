import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { copyFileSync, mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dropRealPath, fixture, launchWith, makePdf, newUserData } from './helpers'

const work = (): string => mkdtempSync(join(tmpdir(), 'ssgkimchi-state-'))

interface Viewer {
  kind: 'pdf' | 'hwp'
  ready: string
}
const PDF: Viewer = { kind: 'pdf', ready: '.pdf-page__canvas' }
const HWP: Viewer = { kind: 'hwp', ready: '.hwp-page svg' }

/** 화면 위 가장자리에 걸린 쪽과 그 쪽에서 지나간 비율, 배율 */
const position = (win: Page, { kind }: Viewer): Promise<{ at: number; zoom: string }> =>
  win.evaluate((name) => {
    const scroller = document.querySelector(`.${name}-scroll`)
    if (!scroller) return { at: -1, zoom: '' }
    const top = scroller.getBoundingClientRect().top
    const page = [...document.querySelectorAll<HTMLElement>(`.${name}-page`)].find(
      (element) => element.getBoundingClientRect().bottom > top + 1
    )!
    const rect = page.getBoundingClientRect()
    return {
      at: Number(page.dataset.page) + (top - rect.top) / rect.height,
      zoom: document.querySelector(`.${name}-zoom`)!.textContent!
    }
  }, kind)

async function goTo(win: Page, viewer: Viewer, page: number): Promise<void> {
  const input = win.locator(`.${viewer.kind}-pageinput`)
  // 지나가는 쪽이 그려지며 크기가 바뀌면 부드러운 이동이 어긋날 수 있어, 멈춘 뒤 다시 맞춘다.
  await expect(async () => {
    await input.fill(String(page))
    await input.press('Enter')
    let last = -1
    await expect
      .poll(async () => {
        const { at } = await position(win, viewer)
        const still = Math.abs(at - last) < 0.001
        last = at
        return still
      }, { intervals: [200] })
      .toBe(true)
    expect(last).toBeCloseTo(page, 1)
  }).toPass()
}

async function settled(win: Page, viewer: Viewer, at: number): Promise<{ at: number; zoom: string }> {
  await win.waitForSelector(viewer.ready)
  await expect.poll(async () => (await position(win, viewer)).at).toBeCloseTo(at, 1)
  // 쪽이 그려지며 크기가 바뀐 뒤에도 제자리여야 한다
  await win.waitForTimeout(1_500)
  return position(win, viewer)
}

for (const viewer of [PDF, HWP]) {
  test(`${viewer.kind} — 문서 열기 → 쪽·배율 변경 → 완전 종료 → 재실행 → 같은 자리`, async () => {
    const userData = newUserData()
    const path = join(work(), `문서.${viewer.kind}`)
    if (viewer.kind === 'pdf') writeFileSync(path, makePdf(30))
    else copyFileSync(fixture('biz_plan.hwp'), path)
    const target = viewer.kind === 'pdf' ? 17 : 3

    let app: ElectronApplication = await launchWith(path, {}, userData)
    let before: { at: number; zoom: string }
    try {
      const win = await app.firstWindow()
      await win.waitForSelector(viewer.ready)
      await win.getByRole('button', { name: '확대' }).click()
      await goTo(win, viewer, target)
      await win.locator(`.${viewer.kind}-scroll`).evaluate((element) => element.scrollBy(0, 200))
      before = await position(win, viewer)
      expect(Math.floor(before.at + 0.01)).toBe(target)
    } finally {
      await app.close()
    }

    app = await launchWith(undefined, {}, userData)
    try {
      const win = await app.firstWindow()
      await win.locator('.recent__item').click()
      const after = await settled(win, viewer, before.at)
      expect(after.zoom).toBe(before.zoom)
      expect(after.at).toBeCloseTo(before.at, 2)
      // 맨 앞으로 돌아간 것도 기억한다
      await goTo(win, viewer, 1)
      await win.click('button[title="문서 닫기"]')
      await win.locator('.recent__item').click()
      await win.waitForSelector(viewer.ready)
      await win.waitForTimeout(1_500)
      expect((await position(win, viewer)).at).toBeLessThan(1.1)
    } finally {
      await app.close()
    }
  })
}

test('다른 문서로 바꿔도 이전 문서의 위치가 남고, 서로 섞이지 않는다', async () => {
  const dir = work()
  const [first, second] = ['가.pdf', '나.pdf'].map((name) => join(dir, name))
  writeFileSync(first, makePdf(20))
  writeFileSync(second, makePdf(20))
  const app = await launchWith(first)
  try {
    const win = await app.firstWindow()
    await win.waitForSelector(PDF.ready)
    await goTo(win, PDF, 11)
    await dropRealPath(app, second)
    await expect(win.locator('.toolbar__filename')).toHaveText('나.pdf')
    await win.waitForSelector(PDF.ready)
    await win.waitForTimeout(1_200)
    expect((await position(win, PDF)).at).toBeLessThan(1.1)
    await dropRealPath(app, first)
    await expect(win.locator('.toolbar__filename')).toHaveText('가.pdf')
    await settled(win, PDF, 11)

    // 문서가 짧아졌으면 남아 있는 마지막 쪽으로 간다
    writeFileSync(first, makePdf(4))
    await dropRealPath(app, first)
    await expect(win.locator('.docbar__total')).toHaveText('/ 4 쪽')
    await win.waitForSelector(PDF.ready)
    await win.waitForTimeout(1_200)
    expect((await position(win, PDF)).at).toBeGreaterThan(2)
  } finally {
    await app.close()
  }
})

test('되돌아가는 중에 사용자가 움직이면 그 자리를 지킨다', async () => {
  const path = join(work(), '문서.pdf')
  writeFileSync(path, makePdf(30))
  const app = await launchWith(path)
  try {
    const win = await app.firstWindow()
    await win.waitForSelector(PDF.ready)
    await goTo(win, PDF, 20)
    await win.click('button[title="문서 닫기"]')
    await win.locator('.recent__item').click()
    await expect.poll(async () => Math.floor((await position(win, PDF)).at + 0.01)).toBe(20)
    await goTo(win, PDF, 5)
    await win.waitForTimeout(1_500)
    expect(Math.floor((await position(win, PDF)).at + 0.01)).toBe(5)
  } finally {
    await app.close()
  }
})

test('폴더가 잠깐 사라져도 최근 목록에 남고, 돌아오면 다시 열린다', async () => {
  const userData = newUserData()
  const base = work()
  const folder = join(base, '외장')
  mkdirSync(folder)
  const path = join(folder, '문서.pdf')
  copyFileSync(fixture('sample.pdf'), path)

  let app = await launchWith(path, {}, userData)
  try {
    const win = await app.firstWindow()
    await win.waitForSelector(PDF.ready)
    await win.click('button[title="문서 닫기"]')
    renameSync(folder, join(base, '빠짐'))
    await win.locator('.recent__item').click()
    await win.getByText('파일이 옮겨졌거나').waitFor()
    await win.click('button[title="문서 닫기"]')
    await expect(win.locator('.recent__item')).toHaveCount(1)
  } finally {
    await app.close()
  }

  app = await launchWith(undefined, {}, userData)
  try {
    const win = await app.firstWindow()
    await expect(win.locator('.recent__item')).toHaveCount(1)
    renameSync(join(base, '빠짐'), folder)
    await win.locator('.recent__item').click()
    await win.waitForSelector(PDF.ready)
    await win.click('button[title="문서 닫기"]')
    // 지우는 것은 사용자가 한다
    await win.getByRole('button', { name: '문서.pdf 목록에서 지우기' }).click()
    await expect(win.locator('.recent__item')).toHaveCount(0)
  } finally {
    await app.close()
  }
})
