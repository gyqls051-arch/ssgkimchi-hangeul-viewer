import { expect, test, type Page } from '@playwright/test'
import { spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import * as XLSX from 'xlsx'
import {
  closeWindow,
  colorBoxes,
  dragFiles,
  exe,
  glyphText,
  goTo,
  hwpPage,
  inkRatio,
  launch,
  note,
  openWith,
  placeOf,
  pressDialog,
  readLabel,
  runSecondCopy,
  withApp
} from './app'
import {
  bare,
  fixture,
  folder,
  FOOTER,
  HEADER,
  hwpParagraphs,
  hwpxParagraphs,
  makeDocx,
  makeHangul,
  makeLockedHwp,
  makeLockedHwpx,
  makeLockedOffice,
  makeLockedPdf,
  makePdfSources,
  makePptx,
  makeScanPdf,
  makeXlsx,
  PARAGRAPHS,
  PDF_PAGES,
  SECOND_PAGE,
  sheetCell,
  SHEET_ROWS,
  SLIDE_IMAGE,
  SLIDES,
  TABLE
} from './documents'

const work = folder('싹싹 확인 ')
const save = (name: string, data: Buffer): string => {
  const path = join(work, name)
  writeFileSync(path, data)
  return path
}
let scans: Buffer[] = []
const file = { pdf: '', scan: '', docx: '', xlsx: '', pptx: '', hwp: '', hwpx: '' }

test.beforeAll(async () => {
  const made = await makePdfSources()
  scans = made.scans
  file.pdf = save('한글 글자.pdf', made.text)
  file.scan = save('스캔 공문.pdf', makeScanPdf(scans))
  file.docx = save('한글 문서.docx', await makeDocx())
  file.xlsx = save('한글 표.xlsx', await makeXlsx())
  file.pptx = save('발표 자료.pptx', await makePptx())
  file.hwp = save('업무 계획.hwp', await makeHangul('hwp'))
  file.hwpx = save('업무 계획.hwpx', await makeHangul('hwpx'))
})

const total = (win: Page) => win.locator('.docbar__total')
const failureText = (win: Page): Promise<string> => win.locator('.doc-status--error').innerText({ timeout: 45_000 })

for (const format of ['hwp', 'hwpx'] as const) {
  test(`${format.toUpperCase()} — 넣은 글자·표·그림·쪽 수가 그대로 보인다`, async () => {
    await withApp(file[format], async (win) => {
      await expect(total(win)).toHaveText('/ 2 쪽')
      const first = await hwpPage(win, 1)
      const text = glyphText(first.glyphs)
      for (const line of [...PARAGRAPHS, ...TABLE.flat()]) expect.soft(text, line).toContain(bare(line))
      expect.soft(text).not.toContain(bare(SECOND_PAGE))

      const places = TABLE.map((row) => row.map((cell) => placeOf(first.glyphs, cell)))
      note(`${format} 표 칸 자리`, places)
      for (const row of places) {
        expect.soft(Math.abs(row[0]!.y - row[2]!.y)).toBeLessThan(6)
        expect.soft(row[1]!.x - row[0]!.x).toBeGreaterThan(80)
        expect.soft(row[2]!.x - row[1]!.x).toBeGreaterThan(80)
      }
      expect.soft(places[1][0]!.y).toBeGreaterThan(places[0][0]!.y)
      expect.soft(places[2][0]!.y).toBeGreaterThan(places[1][0]!.y)

      expect.soft(first.images).toBe(1)
      await win.locator('.hwp-page[data-page="1"] svg image').scrollIntoViewIfNeeded()
      await win.waitForTimeout(500)
      const { red, blue } = await colorBoxes(win, await win.screenshot())
      note(`${format} 그림 자리`, { red, blue })
      expect.soft((blue.x + blue.w - red.x) / red.h).toBeCloseTo(2, 1)
      expect.soft(Math.abs(red.w - blue.w)).toBeLessThan(4)

      const second = await hwpPage(win, 2)
      expect.soft(glyphText(second.glyphs)).toContain(bare(SECOND_PAGE))
    })
  })
}

for (const name of ['biz_plan.hwp', 'KTX.hwp', 'sample.hwpx']) {
  test(`실제 문서 ${name} — 본문 글자가 화면에 다 있다`, async () => {
    const bytes = readFileSync(fixture(name))
    const paragraphs = name.endsWith('x') ? await hwpxParagraphs(bytes) : hwpParagraphs(bytes)
    await withApp(fixture(name), async (win) => {
      await expect(total(win)).toHaveText(/\/ \d+ 쪽/u)
      const pages = Number((await total(win).innerText()).replace(/\D/gu, ''))
      let shown = ''
      let images = 0
      for (let page = 1; page <= pages; page += 1) {
        const drawn = await hwpPage(win, page)
        shown += glyphText(drawn.glyphs)
        images += drawn.images
      }
      const tags = await win.evaluate(() => {
        const counts: Record<string, number> = {}
        document.querySelectorAll('.hwp-page svg *').forEach((node) => (counts[node.localName] = (counts[node.localName] ?? 0) + 1))
        const sample = [...document.querySelectorAll('.hwp-page svg :not(text):not(g)')].filter((node) => !['rect', 'line'].includes(node.localName))
        return { counts, sample: sample.slice(0, 5).map((node) => node.outerHTML.slice(0, 200)) }
      })
      note(`${name} 그림 요소`, tags)
      const count = (text: string): Map<string, number> => {
        const map = new Map<string, number>()
        for (const letter of text) map.set(letter, (map.get(letter) ?? 0) + 1)
        return map
      }
      const source = paragraphs.join('')
      const have = count(shown)
      const lost: string[] = []
      let missing = 0
      for (const [letter, wanted] of count(source)) {
        const short = wanted - (have.get(letter) ?? 0)
        if (short > 0) {
          missing += short
          lost.push(`${letter}(U+${letter.codePointAt(0)!.toString(16)})×${short}`)
        }
      }
      const whole = paragraphs.filter((paragraph) => shown.includes(paragraph)).length
      note(name, { pages, images, 원문글자: source.length, 보인글자: shown.length, 모자란글자: missing, 문단: `${whole}/${paragraphs.length}`, lost: lost.slice(0, 30) })
      note(`${name} 못 찾은 문단`, paragraphs.filter((paragraph) => !shown.includes(paragraph)).slice(0, 8))
      expect.soft(1 - missing / source.length).toBeGreaterThan(0.99)
    })
  })
}

test('PDF — 쪽마다 넣은 글자가 그대로 있고 그림이 보인다', async () => {
  await withApp(file.pdf, async (win) => {
    await expect(total(win)).toHaveText(`/ ${PDF_PAGES.length} 쪽`)
    for (const [index, lines] of PDF_PAGES.entries()) {
      await goTo(win, 'pdf', index + 1)
      const layer = win.locator(`.pdf-page[data-page="${index + 1}"] .textLayer`)
      await expect.poll(async () => bare((await layer.textContent()) ?? '')).toContain(bare(lines.at(-1)!))
      const text = bare((await layer.textContent()) ?? '')
      for (const line of index === 0 ? [...lines, ...TABLE.flat()] : lines) expect.soft(text, line).toContain(bare(line))
      await expect.poll(() => inkRatio(win, `.pdf-page[data-page="${index + 1}"] canvas`)).toBeGreaterThan(0.0005)
    }
    await goTo(win, 'pdf', 1)
    await win.locator('button[title="너비 맞춤"]').click()
    for (let step = 0; step < 3; step += 1) await win.locator('button[title="축소"]').click()
    await win.waitForTimeout(1_500)
    const { red, blue } = await colorBoxes(win, await win.screenshot())
    note('pdf 그림 자리', { red, blue })
    expect.soft((blue.x + blue.w - red.x) / red.h).toBeCloseTo(2, 1)
  })
})

test('PDF 검색 — 쪽 수를 세고 그 쪽으로 가고 글자를 칠한다', async () => {
  await withApp(file.pdf, async (win) => {
    await win.waitForSelector('.pdf-page__canvas')
    const input = win.locator('.pdf-search__input')
    const status = win.locator('.pdf-search__count')
    const search = async (word: string, result: string, page: number): Promise<void> => {
      await input.fill(word)
      await input.press('Enter')
      await expect.soft(status, word).toHaveText(result, { timeout: 8_000 })
      if (result.includes('/')) await expect.soft(win.locator('.pdf-pageinput'), word).toHaveValue(String(page), { timeout: 8_000 })
      note(`검색 "${word}"`, await status.innerText())
    }
    await search('해바라기', '1/2쪽', 2)
    await win.locator('button[title="다음 결과"]').click()
    await expect.soft(status).toHaveText('2/2쪽')
    await expect.soft(win.locator('.pdf-pageinput')).toHaveValue('3')
    const marks = await win.evaluate(() => {
      const highlights = (CSS as unknown as { highlights?: Map<string, Set<Range>> }).highlights
      return {
        css: highlights ? [...highlights].map(([name, set]) => [name, [...set].map(String)]) : [],
        dom: [...document.querySelectorAll('.textLayer .highlight, .textLayer mark')].map((node) => node.textContent)
      }
    })
    note('검색 표시', marks)
    expect.soft(JSON.stringify(marks)).toContain('해바라기')
    await search('제12조', '1/1쪽', 2)
    await search('2026년 3월', '1/1쪽', 2)
    await search('2026년도', '1/1쪽', 1)
    await search('없는낱말', '검색 결과 없음', 0)
  })
})

test('PDF 썸네일 — 쪽마다 그려지고 누르면 그 쪽으로 간다', async () => {
  await withApp(file.pdf, async (win) => {
    await win.waitForSelector('.pdf-page__canvas')
    await win.locator('button[title="썸네일"]').click()
    const thumbs = win.locator('.pdf-thumb')
    await expect(thumbs).toHaveCount(PDF_PAGES.length)
    const inks: number[] = []
    for (let page = 1; page <= PDF_PAGES.length; page += 1) {
      await thumbs.nth(page - 1).scrollIntoViewIfNeeded()
      const target = `.pdf-thumb:nth-child(${page}) canvas`
      await expect.poll(() => inkRatio(win, target)).toBeGreaterThan(0)
      inks.push(await inkRatio(win, target))
    }
    note('썸네일 잉크', inks)
    await thumbs.nth(2).click()
    await expect(win.locator('.pdf-pageinput')).toHaveValue('3')
    await expect(win.locator('.pdf-thumb--active .pdf-thumb__num')).toHaveText('3')
  })
})

test('스캔 PDF(JPEG) — 화면 점이 원본 그림과 같다', async () => {
  await withApp(file.scan, async (win) => {
    await expect(total(win)).toHaveText('/ 3 쪽')
    for (let page = 1; page <= 3; page += 1) {
      await goTo(win, 'pdf', page)
      const target = `.pdf-page[data-page="${page}"] canvas`
      await expect.poll(() => inkRatio(win, target)).toBeGreaterThan(0.005)
      const difference = await win.evaluate(
        async ({ target, scan }) => {
          const canvas = document.querySelector<HTMLCanvasElement>(target)!
          const image = new Image()
          image.src = `data:image/jpeg;base64,${scan}`
          await image.decode()
          const read = (source: CanvasImageSource): Uint8ClampedArray => {
            const small = document.createElement('canvas')
            small.width = 124
            small.height = 175
            const context = small.getContext('2d')!
            context.imageSmoothingQuality = 'high'
            context.drawImage(source, 0, 0, 124, 175)
            return context.getImageData(0, 0, 124, 175).data
          }
          const [a, b] = [read(canvas), read(image)]
          let sum = 0
          for (let i = 0; i < a.length; i += 1) sum += Math.abs(a[i] - b[i])
          return sum / a.length
        },
        { target, scan: scans[page - 1].toString('base64') }
      )
      note(`스캔 ${page}쪽 평균 차이(0~255)`, difference)
      expect.soft(difference).toBeLessThan(4)
    }
  })
})

test('스캔 PDF(JBIG2·JPEG 2000·팩스) — 그림이 보이고 깨진 그림은 알려 준다', async () => {
  await withApp(fixture('scan.pdf'), async (win) => {
    await expect(total(win)).toHaveText('/ 4 쪽')
    for (const [index, kind] of ['JBIG2', 'JPEG 2000', 'CCITT G4'].entries()) {
      await goTo(win, 'pdf', index + 1)
      await win.waitForTimeout(1_500)
      const ink = await inkRatio(win, `.pdf-page[data-page="${index + 1}"] canvas`)
      note(`${kind} 어두운 점 비율`, ink)
      expect.soft(ink, kind).toBeGreaterThan(0.01)
    }
    await goTo(win, 'pdf', 4)
    await expect.soft(win.locator('.pdf-page[data-page="4"] .pdf-page__error')).toBeVisible({ timeout: 8_000 })
  })
})

test('DOCX — 문단·표·그림·머리글·쪽 나눔', async () => {
  await withApp(file.docx, async (win) => {
    const pages = win.locator('section.docx')
    await expect(pages).toHaveCount(2)
    const first = await pages.nth(0).innerText()
    for (const line of [...PARAGRAPHS, HEADER, FOOTER]) expect.soft(bare(first), line).toContain(bare(line))
    const second = bare(await pages.nth(1).innerText())
    for (const line of [SECOND_PAGE, HEADER, FOOTER]) expect.soft(second, line).toContain(bare(line))
    const cells = await pages.nth(0).locator('table tr').evaluateAll((rows) => rows.map((row) => [...row.querySelectorAll('td')].map((cell) => (cell.textContent ?? '').trim())))
    expect.soft(cells).toEqual(TABLE)
    const picture = pages.nth(0).locator('img')
    await expect(picture).toHaveCount(1)
    const size = await picture.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight, img.offsetWidth, img.offsetHeight])
    note('docx 그림 크기', size)
    expect.soft(size).toEqual([200, 100, 192, 96])
    await picture.scrollIntoViewIfNeeded()
    const { red, blue } = await colorBoxes(win, await win.screenshot())
    expect.soft((blue.x + blue.w - red.x) / red.h).toBeCloseTo(2, 1)
  })
})

const readGrid = (win: Page): Promise<Record<string, string>> =>
  win.locator('.xlsx-grid').evaluate((table) => {
    const heads = [...table.querySelectorAll('.xlsx-colhead')].map((node) => node.textContent)
    const cells: Record<string, string> = {}
    table.querySelectorAll('tbody tr').forEach((row) => {
      const number = row.querySelector('.xlsx-rowhead')!.textContent
      row.querySelectorAll('td').forEach((cell, index) => (cells[`${heads[index]}${number}`] = cell.textContent ?? ''))
    })
    return cells
  })

test('XLSX — 6,000칸 값, 시트 탭, 숫자·날짜 서식, 숨긴 시트', async () => {
  await withApp(file.xlsx, async (win) => {
    await win.waitForSelector('.xlsx-grid')
    const seen: Record<string, string> = {}
    const collect = async (): Promise<void> => void Object.assign(seen, await readGrid(win))
    const press = async (name: string): Promise<void> => {
      await win.getByRole('button', { name, exact: true }).click()
      await win.waitForTimeout(400)
      await expect(win.locator('.xlsx-host')).toHaveAttribute('aria-busy', 'false')
      await collect()
    }
    await collect()
    await press('다음 행')
    await press('다음 열')
    await press('이전 행')
    let wrong = 0
    for (let row = 0; row < SHEET_ROWS; row += 1)
      for (let column = 0; column < 40; column += 1)
        if (seen[XLSX.utils.encode_cell({ r: row, c: column })] !== sheetCell(row, column)) wrong += 1
    note('xlsx 칸', { 본칸: Object.keys(seen).length, 다른칸: wrong })
    expect.soft(Object.keys(seen)).toHaveLength(SHEET_ROWS * 40)
    expect.soft(wrong).toBe(0)

    const tabs = await win.locator('.xlsx-tab').allInnerTexts()
    note('시트 탭', tabs)
    expect.soft(tabs).toEqual(['매출 현황', '서식'])
    await win.locator('.xlsx-tab', { hasText: '서식' }).click()
    await expect.poll(async () => (await readGrid(win)).A1).toBe('서식 확인')
    const grid = await readGrid(win)
    note('서식 시트', grid)
    expect.soft(grid).toEqual({
      A1: '서식 확인', B1: '1,234,567', C1: '25.60%', D1: '2026-01-01',
      A2: '2469134', B2: 'TRUE', C2: '#DIV/0!', D2: '합계'
    })
  })
})

test('PPTX — 글자·그림·표가 슬라이드에 그려진다', async () => {
  await withApp(file.pptx, async (win) => {
    await expect(total(win)).toHaveText('/ 3 쪽')
    const candidates = [...SLIDES.flat().map(({ text }) => text), '분기 실적 발표 지료', '둘째 장 해바리기', '마자막 장 감사합니다']
    for (const [index, [label]] of SLIDES.entries()) {
      await goTo(win, 'pptx', index + 1)
      const target = `.pptx-slide[data-slide="${index + 1}"] canvas`
      await expect.poll(() => inkRatio(win, target)).toBeGreaterThan(0.001)
      const read = await readLabel(win, target, label, 960, candidates)
      note(`pptx ${index + 1}장 글자`, read)
      expect.soft(read.best).toBe(label.text)
      expect.soft(read.score).toBeGreaterThan(0.7)
    }
    await goTo(win, 'pptx', 1)
    const pixel = (x: number, y: number, slide: number): Promise<number[]> =>
      win.evaluate(
        ({ x, y, slide }) => {
          const canvas = document.querySelector<HTMLCanvasElement>(`.pptx-slide[data-slide="${slide}"] canvas`)!
          const k = canvas.width / 960
          return [...canvas.getContext('2d')!.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data].slice(0, 3)
        },
        { x, y, slide }
      )
    await expect.poll(() => inkRatio(win, '.pptx-slide[data-slide="1"] canvas')).toBeGreaterThan(0.001)
    const { x, y, w, h } = SLIDE_IMAGE
    const spots = [await pixel(x + 8, y + 8, 1), await pixel(x + w - 8, y + h - 8, 1), await pixel(x - 8, y + 8, 1), await pixel(x + w + 8, y + 8, 1)]
    note('pptx 그림 점(왼쪽 위, 오른쪽 아래, 바깥 둘)', spots)
    expect.soft(spots).toEqual([[220, 30, 30], [20, 60, 210], [255, 255, 255], [255, 255, 255]])
    await goTo(win, 'pptx', 2)
    await expect.poll(() => inkRatio(win, '.pptx-slide[data-slide="2"] canvas')).toBeGreaterThan(0.001)
    expect.soft(await pixel(330, 206, 2)).toEqual([220, 30, 30])
    const words = TABLE.flat()
    for (const row of [1, 2])
      for (const column of [0, 1, 2]) {
        const read = await readLabel(win, '.pptx-slide[data-slide="2"] canvas', { x: 60 + column * 280 + 4, y: 200 + row * 60 + 4, w: 272, h: 52 }, 960, words)
        note(`pptx 표 ${row + 1}행 ${column + 1}열`, read)
        expect.soft(read.best).toBe(TABLE[row][column])
      }
  })
})

test('PPTX — 긴 문서를 빠르게 넘겨도 닫히지 않는다', async () => {
  const path = save('긴 발표.pptx', await makePptx(57))
  await withApp(path, async (win) => {
    await expect(total(win)).toHaveText('/ 60 쪽')
    const scroller = win.locator('.pptx-scroll')
    for (let step = 0; step <= 60; step += 1) {
      await scroller.evaluate((element, part) => element.scrollTo(0, element.scrollHeight * part), step / 60)
      await win.waitForTimeout(30)
    }
    await expect.poll(() => inkRatio(win, '.pptx-slide[data-slide="60"] canvas')).toBeGreaterThan(0.0005)
    expect(await win.locator('.doc-status--error').count()).toBe(0)
  })
})

test('실제 PPTX(korean-full) — 모든 장이 그려진다', async () => {
  await withApp(fixture('korean-full.pptx'), async (win) => {
    await expect(total(win)).toHaveText(/\/ \d+ 쪽/u)
    const slides = Number((await total(win).innerText()).replace(/\D/gu, ''))
    const inks: number[] = []
    for (let slide = 1; slide <= slides; slide += 1) {
      await goTo(win, 'pptx', slide)
      const target = `.pptx-slide[data-slide="${slide}"] canvas`
      await expect.poll(() => inkRatio(win, target)).toBeGreaterThan(0)
      inks.push(Number((await inkRatio(win, target)).toFixed(4)))
    }
    note('korean-full 잉크', inks)
    expect(await win.locator('.pptx-slide__error').count()).toBe(0)
  })
})

test('확대·축소 — 단추, Ctrl+휠, Ctrl+0, 너비 맞춤이 실제 폭을 바꾼다', async () => {
  const targets = [
    { path: file.pdf, kind: 'pdf', page: '.pdf-page' },
    { path: file.hwp, kind: 'hwp', page: '.hwp-page' },
    { path: file.pptx, kind: 'pptx', page: '.pptx-slide' },
    { path: file.docx, kind: 'docx', page: 'section.docx' }
  ]
  for (const { path, kind, page } of targets) {
    await withApp(path, async (win) => {
      const box = win.locator(page).first()
      await box.waitFor()
      await win.waitForTimeout(1_000)
      const width = async (): Promise<number> => (await box.boundingBox())!.width
      await win.keyboard.press('Control+0')
      await expect(win.locator(`.${kind}-zoom`)).toHaveText('100%')
      await win.waitForTimeout(300)
      const start = await width()
      await win.locator('button[title="확대"]').click()
      await expect(win.locator(`.${kind}-zoom`)).toHaveText('120%')
      await win.waitForTimeout(300)
      const bigger = await width()
      await win.locator(`.${kind}-scroll`).hover()
      await win.keyboard.down('Control')
      await win.mouse.wheel(0, 100)
      await win.keyboard.up('Control')
      await win.waitForTimeout(500)
      const smaller = await width()
      await win.locator('button[title="너비 맞춤"]').click()
      await win.waitForTimeout(500)
      const fit = await width()
      const room = await win.locator(`.${kind}-scroll`).evaluate((element) => element.clientWidth)
      note(`${kind} 폭(100%, 120%, 휠 한 칸 뒤, 맞춤, 창)`, [start, bigger, smaller, fit, room].map(Math.round))
      expect.soft(bigger / start, kind).toBeCloseTo(1.2, 1)
      expect.soft(smaller, kind).toBeLessThan(bigger)
      expect.soft(fit / room, kind).toBeGreaterThan(0.85)
      expect.soft(fit, kind).toBeLessThanOrEqual(room)
    })
  }
})

test('최근 파일 — 순서, 다시 열기, 보던 쪽', async () => {
  const profile = folder()
  const { app, win } = await launch(file.pdf, { profile })
  try {
    await win.waitForSelector('.pdf-page__canvas')
    await win.waitForTimeout(1_500)
    await goTo(win, 'pdf', 3)
    await win.waitForTimeout(1_500)
    for (const [path, ready] of [[file.hwp, '.hwp-page svg'], [file.xlsx, '.xlsx-grid']] as const) {
      runSecondCopy([`--user-data-dir=${profile}`, path])
      await win.waitForSelector(ready)
    }
  } finally {
    await app.close()
  }
  await withApp(undefined, async (home) => {
    await home.waitForSelector('.recent__item')
    const names = await home.locator('.recent__name').allInnerTexts()
    note('최근 목록', names)
    expect.soft(names.map(bare)).toEqual(['한글 표.xlsx', '업무 계획.hwp', '한글 글자.pdf'].map(bare))
    await home.locator('.recent__item').nth(2).click()
    await home.waitForSelector('.pdf-page__canvas')
    await expect(home.locator('.pdf-pageinput')).toHaveValue('3')
  }, { profile })
})

test('드래그 앤 드롭 — 다른 창에서 진짜 파일을 끌어다 놓는다', async () => {
  await withApp(undefined, async (win, app) => {
    await win.waitForSelector('.empty')
    note('끌어다 놓기 결과', await dragFiles(app, [file.hwp]))
    await win.waitForSelector('.hwp-page svg', { timeout: 15_000 })
    await expect(win.locator('.toolbar__filename')).toHaveText('업무 계획.hwp')
    await win.click('button[title="문서 닫기"]')
    await expect(win.locator('.recent__item')).toHaveCount(1)

    await win.evaluate(() => {
      const seen: string[] = []
      ;(window as unknown as { seen: string[] }).seen = seen
      new MutationObserver(() => {
        const text = document.querySelector('.dropzone__diag, .dropzone__diag--info')?.textContent
        if (text && seen.at(-1) !== text) seen.push(text)
      }).observe(document.body, { subtree: true, childList: true, characterData: true })
    })
    note('두 파일 끌어다 놓기', await dragFiles(app, [file.pdf, file.docx]))
    await win.waitForSelector('.pdf-page__canvas', { timeout: 15_000 })
    const shown = await win.locator('.dropzone__diag').allInnerTexts()
    note('여러 파일 안내', { shown, seen: await win.evaluate(() => (window as unknown as { seen: string[] }).seen) })
    expect.soft(shown.join(' ')).toContain('첫 번째')
  })
})

test('연결 프로그램으로 두 번째 파일을 열면 켜 둔 창에 열린다', async () => {
  // 연결된 명령은 기본 프로필로 켜지므로 첫 번째도 기본 프로필로 켠다.
  await withApp(file.pdf, async (win, app) => {
    await win.waitForSelector('.pdf-page__canvas')
    const steps = [
      [file.hwp, 'hwp', '.hwp-page svg'],
      [file.hwpx, 'hwpx', '.hwp-page svg'],
      [file.docx, 'docx', 'section.docx'],
      [file.xlsx, 'xlsx', '.xlsx-grid'],
      [file.pptx, 'pptx', '.pptx-slide__canvas'],
      [file.scan, 'pdf', '.pdf-page__canvas']
    ] as const
    for (const [path, ext, ready] of steps) {
      const answer = openWith(path, `Ssgkimchi.HangeulViewer.${ext}`)
      expect.soft(answer).toBe('opened')
      await expect(win.locator('.toolbar__filename')).toHaveText(path.split('\\').at(-1)!)
      await win.waitForSelector(ready)
    }
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  }, { profile: null })
})

test('앱이 꺼져 있을 때 연결 프로그램으로 열면 새로 켜져 그 파일을 연다', async () => {
  expect(openWith(file.hwpx, 'Ssgkimchi.HangeulViewer.hwpx')).toBe('opened')
  const { execFileSync } = await import('node:child_process')
  const list = (): string[] =>
    execFileSync('pwsh.exe', ['-NoProfile', '-Command', "Get-Process | Where-Object { $_.Path -eq $env:CHECK_EXE -and $_.MainWindowHandle -ne 0 } | ForEach-Object { \"$($_.Id)|$($_.MainWindowTitle)\" }"], { encoding: 'utf8' }).trim().split(/\r?\n/u).filter(Boolean)
  await expect.poll(() => list().length, { intervals: [1_000] }).toBe(1)
  const pid = Number(list()[0].split('|')[0])
  await new Promise((resolve) => setTimeout(resolve, 5_000))
  note('창 제목', list())
  expect(closeWindow(pid)).toBe('True')
  note('종료 확인', pressDialog(pid, '싹싹뷰어', '종료하기'))
  await expect.poll(() => list().length, { intervals: [500] }).toBe(0)
  await withApp(undefined, async (win) => {
    await win.waitForSelector('.recent__item')
    await expect(win.locator('.recent__name').first()).toHaveText('업무 계획.hwpx')
  }, { profile: null })
})

test('다른 폴더에서 상대 경로로 다시 실행해도 그 폴더의 파일을 연다', async () => {
  const profile = folder()
  const other = join(work, '다른 폴더')
  mkdirSync(other)
  copyFileSync(file.docx, join(other, '상대 경로.docx'))
  await withApp(file.pdf, async (win) => {
    await win.waitForSelector('.pdf-page__canvas')
    runSecondCopy([`--user-data-dir=${profile}`, '상대 경로.docx'], other)
    await expect(win.locator('.toolbar__filename')).toHaveText('상대 경로.docx', { timeout: 10_000 })
  }, { profile, cwd: work })
})

test('한글·기호·아주 긴 경로', async () => {
  const names = ['[공문] 2026년 #1 100% & 확인(최종)_진짜최종 😀.hwp', "작은'따옴표, 쉼표; 그리고 ^캐럿.pdf"]
  const deep = join(work, ...Array.from({ length: 12 }, (_, index) => `아주 긴 폴더 이름 스물다섯 글자쯤 되게 ${index}`), '깊은 곳의 문서.docx')
  mkdirSync(dirname(deep), { recursive: true })
  copyFileSync(file.docx, deep)
  note('긴 경로 글자 수', deep.length)
  expect(deep.length).toBeGreaterThan(300)
  copyFileSync(file.hwp, join(work, names[0]))
  copyFileSync(file.pdf, join(work, names[1]))
  const profile = folder()
  await withApp(join(work, names[0]), async (win) => {
    await win.waitForSelector('.hwp-page svg')
    await expect.soft(win.locator('.toolbar__filename')).toHaveText(names[0])
    runSecondCopy([`--user-data-dir=${profile}`, join(work, names[1])])
    await win.waitForSelector('.pdf-page__canvas')
    await expect.soft(win.locator('.toolbar__filename')).toHaveText(names[1])
    runSecondCopy([`--user-data-dir=${profile}`, deep])
    await win.waitForSelector('section.docx')
    await expect.soft(win.locator('.toolbar__filename')).toHaveText('깊은 곳의 문서.docx')
    await win.click('button[title="문서 닫기"]')
    await win.locator('.recent__item').first().click()
    await win.waitForSelector('section.docx')
  }, { profile })
})

test('암호·손상·빈 파일·다른 형식 — 까닭을 말하고 앱은 멀쩡하다', async () => {
  const office = makeLockedOffice()
  const cases: Array<[string, Buffer, RegExp]> = [
    ['암호.pdf', makeLockedPdf(), /암호가 걸린 PDF/u],
    ['암호.docx', office, /암호가 걸/u],
    ['암호.xlsx', office, /암호가 걸/u],
    ['암호.pptx', office, /암호가 걸/u],
    ['암호.hwp', makeLockedHwp(), /암호가 걸/u],
    ['암호.hwpx', await makeLockedHwpx(), /암호가 걸/u],
    ['빈 파일.hwp', Buffer.alloc(0), /0바이트/u],
    ['잘린 문서.pdf', readFileSync(file.pdf).subarray(0, 3_000), /손상/u],
    ['잘린 문서.hwp', readFileSync(file.hwp).subarray(0, 3_000), /손상/u],
    ['잘린 문서.hwpx', readFileSync(file.hwpx).subarray(0, 3_000), /손상/u],
    ['잘린 문서.docx', readFileSync(file.docx).subarray(0, 1_500), /손상/u],
    ['글자 파일.xlsx', Buffer.from('그냥 글자입니다'), /손상/u],
    ['옛 발표.ppt', Buffer.from('d0cf11e0a1b11ae1', 'hex'), /구형 PowerPoint/u]
  ]
  const profile = folder()
  await withApp(file.pdf, async (win) => {
    await win.waitForSelector('.pdf-page__canvas')
    for (const [name, data, expected] of cases) {
      runSecondCopy([`--user-data-dir=${profile}`, save(name, data)])
      const text = await failureText(win).catch(async () => `(실패 화면이 안 나옴) ${(await win.locator('.app').innerText()).slice(0, 300)}`)
      note(name, text.replace(/\s+/gu, ' ').slice(0, 170))
      expect.soft(text, name).toMatch(expected)
      runSecondCopy([`--user-data-dir=${profile}`, file.hwp])
      await win.waitForSelector('.hwp-page svg')
    }
  }, { profile })
})

test('문서를 여는 동안 앱이 인터넷에 연결하지 않는다(시작 확인을 끈 상태)', async () => {
  const profile = folder()
  writeFileSync(join(profile, 'settings.json'), JSON.stringify({ autoCheck: false }))
  const log = join(profile, 'net-log.json')
  await withApp(file.pdf, async (win) => {
    await win.waitForSelector('.pdf-page__canvas')
    for (const [path, ready] of [[file.hwpx, '.hwp-page svg'], [file.docx, 'section.docx'], [file.xlsx, '.xlsx-grid'], [file.pptx, '.pptx-slide__canvas']] as const) {
      runSecondCopy([`--user-data-dir=${profile}`, path])
      await win.waitForSelector(ready)
    }
    await win.waitForTimeout(3_000)
  }, { profile, args: [`--log-net-log=${log}`] })
  const text = readFileSync(log, 'utf8')
  expect(text).toContain('constants')
  const hosts = [...new Set(text.match(/(?:https?|wss?):\/\/[^"\\\s]+/gu) ?? [])]
  note('나간 주소', hosts)
  expect(hosts).toEqual([])
})

test('화면이 멈췄을 때 — 다시 로드와 닫기가 된다', async () => {
  test.setTimeout(240_000)
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const port = 9333
  const child = spawn(exe, [`--inspect=${port}`, `--user-data-dir=${folder()}`, file.pdf], { env, stdio: 'ignore' })
  const exited = new Promise<number>((resolve) => child.once('exit', () => resolve(Date.now())))
  try {
    let address = ''
    await expect.poll(async () => {
      address = await fetch(`http://127.0.0.1:${port}/json`).then(async (answer) => ((await answer.json()) as Array<{ webSocketDebuggerUrl: string }>)[0].webSocketDebuggerUrl, () => '')
      return address
    }).not.toBe('')
    // 화면 쪽에 디버거가 붙으면 응답 없음 감지가 꺼지므로 메인 프로세스에만 붙는다.
    const socket = new WebSocket(address)
    await new Promise((resolve) => socket.addEventListener('open', resolve))
    let id = 0
    const run = (expression: string): Promise<unknown> =>
      new Promise((resolve, reject) => {
        const mine = ++id
        const listen = (event: MessageEvent): void => {
          const answer = JSON.parse(String(event.data)) as { id: number; result: { result: { value: unknown }; exceptionDetails?: unknown } }
          if (answer.id !== mine) return
          socket.removeEventListener('message', listen)
          if (answer.result.exceptionDetails) reject(new Error(JSON.stringify(answer.result.exceptionDetails)))
          else resolve(answer.result.result.value)
        }
        socket.addEventListener('message', listen)
        socket.send(JSON.stringify({ id: mine, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }))
      })
    await run("globalThis.E = process.getBuiltinModule('module').createRequire(process.resourcesPath + '/app.asar/package.json')('electron'); 0")
    await expect.poll(() => run('E.BrowserWindow.getAllWindows().length').catch(() => 0)).toBe(1)
    await run('globalThis.W = E.BrowserWindow.getAllWindows()[0]; globalThis.C = W.webContents; 0')
    const page = (code: string): Promise<unknown> => run(`Promise.race([C.executeJavaScript(${JSON.stringify(code)}), new Promise((r) => setTimeout(() => r('no answer'), 4000))])`)
    await expect.poll(() => page("document.querySelectorAll('.pdf-page__canvas').length > 0")).toBe(true)
    const freeze = async (): Promise<void> => {
      await run("C.executeJavaScript('setTimeout(() => { for (;;); }, 100); 0'); 0")
      await new Promise((resolve) => setTimeout(resolve, 600))
      await run("for (let i = 0; i < 3; i += 1) { C.sendInputEvent({ type: 'mouseDown', x: 200, y: 300, button: 'left', clickCount: 1 }); C.sendInputEvent({ type: 'mouseUp', x: 200, y: 300, button: 'left', clickCount: 1 }) } 0")
    }
    await freeze()
    note('첫 번째 멈춤', pressDialog(child.pid!, '응답 없음', '화면 다시 로드'))
    await expect.soft.poll(() => page('document.querySelectorAll(".empty").length'), { timeout: 30_000 }).toBe(1)
    note('다시 로드 뒤 화면', await page('document.body.innerText.slice(0, 60)'))

    if ((await page('1')) === 1) {
      await freeze()
      note('두 번째 멈춤', pressDialog(child.pid!, '응답 없음', '계속 기다리기'))
    }
    const pressed = Date.now()
    note('닫기 단추', closeWindow(child.pid!))
    const took = await Promise.race([exited.then((at) => at - pressed), new Promise<number>((resolve) => setTimeout(() => resolve(-1), 20_000))])
    note('닫기까지 걸린 시간(ms, -1 은 20초 안에 안 닫힘)', took)
    expect(took).toBeGreaterThan(-1)
  } finally {
    child.kill()
  }
})
