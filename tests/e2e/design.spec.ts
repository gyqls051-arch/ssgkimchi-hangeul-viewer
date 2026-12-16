import { test, expect, type Page } from '@playwright/test'
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import JSZip from 'jszip'
import { APP_MENU } from '../../src/shared/appMenu'
import { dropRealPath, fixture, launchBlank, makePdf } from './helpers'

interface DomNode {
  nodeId: number
  nodeName: string
  nodeValue: string
  children?: DomNode[]
  shadowRoots?: DomNode[]
}

/** 글자가 있는 노드마다 실제로 그려진 글꼴을 읽는다. Shadow DOM 안까지 본다. */
async function paintedFonts(win: Page, selector: string): Promise<{ name: string; custom: boolean }[]> {
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('DOM.enable')
  await cdp.send('CSS.enable')
  const { root } = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })) as { root: DomNode }
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector })
  const inside = (node: DomNode): DomNode[] => [...(node.children ?? []), ...(node.shadowRoots ?? [])]
  const find = (node: DomNode): DomNode | undefined =>
    node.nodeId === nodeId ? node : inside(node).reduce<DomNode | undefined>((hit, next) => hit ?? find(next), undefined)
  const parents: number[] = []
  const walk = (node: DomNode): void => {
    if (inside(node).some((child) => child.nodeName === '#text' && child.nodeValue.trim())) parents.push(node.nodeId)
    if (node.nodeName !== 'STYLE') inside(node).forEach(walk)
  }
  walk(find(root)!)
  const fonts = new Map<string, boolean>()
  for (const id of parents) {
    const used = await cdp.send('CSS.getPlatformFontsForNode', { nodeId: id })
    for (const font of used.fonts) fonts.set(font.familyName, font.isCustomFont)
  }
  await cdp.detach()
  return [...fonts].map(([name, custom]) => ({ name, custom }))
}

/** 문서가 앱 글꼴을 끌어다 쓰려고 적을 만한 이름 */
const UI_FONT_NAMES = ['Pretendard', 'Pretendard Variable', 'Ssakkimchi UI', 'var(--font)']

/** 예제 문서 안의 파일 하나를 바꿔 임시 문서를 만든다 */
async function withFonts(name: string, part: string, edit: (xml: string) => string): Promise<string> {
  const zip = await JSZip.loadAsync(readFileSync(fixture(name)))
  const before = await zip.file(part)!.async('string')
  const after = edit(before)
  expect(after).not.toBe(before)
  zip.file(part, after)
  const path = join(mkdtempSync(join(tmpdir(), 'ssgkimchi-design-')), name)
  writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer' }))
  return path
}

/** 들어 있지 않은 글꼴 이름을 적은 PDF. 이름 길이가 달라도 나머지는 같다. */
function pdfWithFont(name: string): string {
  const path = join(mkdtempSync(join(tmpdir(), 'ssgkimchi-design-')), 'font.pdf')
  const escaped = name.replace(/[ ()]/gu, (character) => `#${character.charCodeAt(0).toString(16)}`)
  writeFileSync(path, makePdf(1).toString('latin1').replace('/Type1 /BaseFont /Helvetica', `/TrueType /BaseFont /${escaped}`), 'latin1')
  return path
}

test('앱 화면 글꼴은 문서 본문에 쓰이지 않는다. 문서가 같은 이름을 찾아도 같다', async () => {
  const word = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
  const run = (font: string): string =>
    `<w:p ${word}><w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:eastAsia="${font}"/></w:rPr><w:t>글꼴 시험 ${font}</w:t></w:r></w:p>`
  const docx = await withFonts('sample.docx', 'word/document.xml', (xml) =>
    xml.replace('<w:sectPr>', `${UI_FONT_NAMES.map(run).join('')}<w:sectPr>`)
  )
  let turn = 0
  const hwpx = await withFonts('sample.hwpx', 'Contents/header.xml', (xml) =>
    xml.replace(/(<hh:font [^>]*face=")[^"]*/gu, (_match, head: string) => head + UI_FONT_NAMES[turn++ % UI_FONT_NAMES.length])
  )
  const xlsx = await withFonts('sample.xlsx', 'xl/styles.xml', (xml) =>
    xml.replace('<name val="Calibri"/>', '<name val="Ssakkimchi UI"/>')
  )

  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    // 검사 방법이 앱 글꼴을 실제로 알아보는지 먼저 확인한다
    expect(await paintedFonts(win, '.empty__intro')).toEqual([{ name: expect.stringMatching(/Pretendard/u), custom: true }])

    for (const [path, host, ready] of [
      [docx, '.docx-host', '.docx-host .docx-wrapper > *'],
      [xlsx, '.xlsx-grid', '.xlsx-grid td'],
      [hwpx, '.hwp-page', '.hwp-page text'],
      [fixture('biz_plan.hwp'), '.hwp-page', '.hwp-page text']
    ]) {
      await dropRealPath(app, path)
      await expect(win.locator('.docbar .filename')).toHaveText(basename(path))
      await win.locator(ready).first().waitFor({ state: 'attached' })
      await expect.poll(async () => (await paintedFonts(win, host)).length).toBeGreaterThan(0)
      expect.soft((await paintedFonts(win, host)).filter((font) => font.custom), path).toEqual([])
    }

    // PDF 는 그림으로 그려지므로, 세상에 없는 글꼴 이름을 적은 문서와 똑같이 보이는지로 안다.
    // Pretendard 는 PC 에 설치돼 있으면 그 글꼴로 그리는 것이 맞으므로 여기서는 뺀다
    const drawn: string[] = []
    for (const name of ['No Such Font', 'Ssakkimchi UI', 'var(--font)']) {
      await win.click('button[title="문서 닫기"]')
      await dropRealPath(app, pdfWithFont(name))
      const canvas = win.locator('.pdf-page__canvas').first()
      await canvas.waitFor()
      await expect(win.locator('.textLayer').first()).toContainText('Page 1')
      const ink = (): Promise<number> =>
        canvas.evaluate((element: HTMLCanvasElement) => {
          const { data } = element.getContext('2d')!.getImageData(0, 0, element.width, element.height)
          let dark = 0
          for (let index = 0; index < data.length; index += 4) if (data[index + 3] > 0 && data[index] < 128) dark += 1
          return dark
        })
      await expect.poll(ink).toBeGreaterThan(50)
      drawn.push(await canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL()))
    }
    expect(drawn.map((image) => image === drawn[0])).toEqual(drawn.map(() => true))
  } finally {
    await app.close()
  }
})

test('메뉴 단추에 메뉴 막대의 모든 항목이 있고 키보드로 고르면 실행된다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    await win.keyboard.press('F10')
    const items = win.getByRole('menuitem')
    const labels = await items.locator('span').allTextContents()
    const native = await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()!
        .items.filter(({ label }) => label !== '개발')
        .flatMap(({ submenu }) => submenu!.items)
        .filter(({ type }) => type !== 'separator')
        .map(({ label }) => label)
    )
    expect([...labels].sort()).toEqual([...native].sort())
    expect(labels).toHaveLength(APP_MENU.flatMap(({ sections }) => sections.flat()).length)

    await expect(items.first()).toBeFocused()
    await win.keyboard.press('End')
    await expect(items.last()).toBeFocused()
    await win.keyboard.press('ArrowDown')
    await expect(items.first()).toBeFocused()
    await win.keyboard.press('Escape')
    await expect(items).toHaveCount(0)
    await expect(win.getByRole('button', { name: '메뉴', exact: true })).toBeFocused()

    // F10 을 다시 누르거나 Esc 로 닫으면 열기 전에 있던 단추로 돌아간다
    const before = win.locator('#open-document-button')
    for (const key of ['F10', 'Escape']) {
      await before.focus()
      await win.keyboard.press('F10')
      await expect(items.first()).toBeFocused()
      await win.keyboard.press(key)
      await expect(items).toHaveCount(0)
      await expect(before).toBeFocused()
    }

    const pick = async (name: string): Promise<void> => {
      await win.getByRole('button', { name: '메뉴', exact: true }).click()
      await win.getByRole('menuitem').filter({ has: win.getByText(name, { exact: true }) }).click()
    }
    await pick('프로그램 정보 · 라이선스…')
    await win.getByRole('dialog').getByRole('heading', { name: '프로그램 정보 · 라이선스' }).waitFor()
    await win.keyboard.press('Escape')
    await pick('새 버전 알림 설정…')
    await win.getByRole('switch', { name: '시작할 때 새 버전 확인' }).waitFor()
    await win.keyboard.press('Escape')

    // 홈에서는 문서 배율 항목이 흐리다. 네이티브 메뉴도 Chromium zoom role 을 쓰지 않는다.
    await win.getByRole('button', { name: '메뉴', exact: true }).click()
    for (const name of ['실제 크기', '확대', '축소']) {
      await expect(
        win.getByRole('menuitem').filter({ has: win.getByText(name, { exact: true }) })
      ).toHaveAttribute('aria-disabled', 'true')
    }
    await win.keyboard.press('Escape')
    expect(
      await app.evaluate(({ Menu }) =>
        ['resetZoom', 'zoomIn', 'zoomOut'].map(
          (id) => Menu.getApplicationMenu()!.getMenuItemById(id)!.role ?? undefined
        )
      )
    ).toEqual([undefined, undefined, undefined])

    await app.evaluate(({ dialog }) => {
      const calls: string[] = []
      ;(globalThis as unknown as { calls: string[] }).calls = calls
      dialog.showOpenDialog = (async () => {
        calls.push('open')
        return { canceled: true, filePaths: [] }
      }) as never
    })
    await pick('열기…')
    await expect
      .poll(() => app.evaluate(() => (globalThis as unknown as { calls: string[] }).calls))
      .toEqual(['open'])
    // 전체 화면은 누르면 쓰던 PC 의 화면을 덮으므로 연결만 본다
    expect(
      await app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.getMenuItemById('fullscreen')!.role)
    ).toBe('togglefullscreen')
  } finally {
    await app.close()
  }
})

test('처음 여는 문서는 창 너비에 맞춰 넓게 보이고, 사용자가 바꾼 배율은 창 크기가 바뀌어도 지킨다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    const cdp = await win.context().newCDPSession(win)
    const width = (value: number): Promise<unknown> =>
      cdp.send('Emulation.setDeviceMetricsOverride', { width: value, height: 800, deviceScaleFactor: 1, mobile: false })
    for (const [name, scroller, page] of [
      ['biz_plan.hwp', '.hwp-scroll', '.hwp-page'],
      ['sample.pdf', '.pdf-scroll', '.pdf-page'],
      ['sample.docx', '.docx-scroll', '.docx-host section.docx']
    ]) {
      await width(1000)
      await dropRealPath(app, fixture(name))
      const first = win.locator(page).first()
      await first.waitFor()
      const sides = async (): Promise<number> => {
        const view = await win.locator(scroller).evaluate((element) => element.clientWidth)
        return Math.round(view - (await first.boundingBox())!.width)
      }
      await expect.poll(sides, name).toBe(48)
      await width(860)
      await expect.poll(sides, name).toBe(48)
      await width(1900)
      await expect.poll(async () => Math.round((await first.boundingBox())!.width), name).toBe(1200)

      await win.getByRole('button', { name: '축소', exact: true }).click()
      const chosen = await win.locator('.docbar__zoom').textContent()
      await width(1000)
      await win.waitForTimeout(300)
      await expect(win.locator('.docbar__zoom')).toHaveText(chosen!)
      await win.getByRole('button', { name: '너비 맞춤' }).click()
      await expect.poll(sides, name).toBe(48)
    }
  } finally {
    await app.close()
  }
})

/** 가로로 넘치거나 창 밖으로 나간 단추·입력칸 */
const clipped = (win: Page): Promise<string[]> =>
  win.evaluate(() => {
    const wide = document.documentElement.scrollWidth > innerWidth ? ['page'] : []
    const outside = [...document.querySelectorAll('button, input')]
      .filter((element) => !element.closest('.recent__list, .modal__body, .pdf-thumbs, .sr-only'))
      .filter((element) => {
        const box = element.getBoundingClientRect()
        return box.width > 0 && (box.left < 0 || box.right > innerWidth + 1 || box.top < 0 || box.bottom > innerHeight + 1)
      })
      .map((element) => element.textContent || element.getAttribute('aria-label') || element.className)
    return [...wide, ...outside]
  })

test('작은 창과 확대 배율에서 단추가 잘리지 않고, 긴 파일 이름은 확장자를 남긴다', async () => {
  const name = `${'아주 긴 보고서 이름 '.repeat(9)}최종본.pdf`
  const path = join(mkdtempSync(join(tmpdir(), 'ssgkimchi-design-')), name)
  copyFileSync(fixture('sample.pdf'), path)
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    const cdp = await win.context().newCDPSession(win)
    const size = (width: number, height: number, deviceScaleFactor: number): Promise<unknown> =>
      cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false })
    const sizes = [
      [760, 480, 1],
      [1000, 718, 1.25],
      [853, 560, 1.5],
      [1920, 1000, 1]
    ]
    await dropRealPath(app, path)
    await win.waitForSelector('.pdf-page__canvas')
    for (const [width, height, scale] of sizes) {
      await size(width, height, scale)
      await win.waitForTimeout(300)
      expect(await clipped(win), `문서 ${width}x${height}`).toEqual([])
      const tail = win.locator('.docbar .filename__tail')
      await expect(tail).toContainText('.pdf')
      const overlap = await win.evaluate(() => {
        const file = document.querySelector('.docbar__file')!.getBoundingClientRect()
        return [...document.querySelectorAll('.docbar__group')].some((group) => {
          const box = group.getBoundingClientRect()
          return box.left < file.right - 1 && box.right > file.left && box.top < file.bottom && box.bottom > file.top
        })
      })
      expect(overlap).toBe(false)
    }
    await win.click('button[title="문서 닫기"]')
    await win.waitForSelector('.recent__item')
    for (const [width, height, scale] of sizes) {
      await size(width, height, scale)
      await win.waitForTimeout(100)
      expect(await clipped(win), `첫 화면 ${width}x${height}`).toEqual([])
      await expect(win.locator('.recent__item .filename__tail')).toContainText('.pdf')
      await expect(win.locator('.promo__tag')).toBeInViewport({ ratio: 1 })
    }
  } finally {
    await app.close()
  }
})
