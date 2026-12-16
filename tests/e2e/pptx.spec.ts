import { test, expect, type Page } from '@playwright/test'
import JSZip from 'jszip'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  dropRealPath,
  fixture,
  launchBlank,
  launchWith,
  newUserData,
  recordExternal
} from './helpers'

const LEGACY_PPT_TITLE = '구형 PowerPoint(PPT) 미리보기는 지원하지 않습니다'

/** 슬라이드 캔버스에 흰 배경 외 실제 콘텐츠 픽셀이 그려졌는지 검사한다. */
async function expectSlideRendered(win: Page, slideNumber: number): Promise<void> {
  const slide = win.locator(`.pptx-slide[data-slide="${slideNumber}"]`)
  await slide.scrollIntoViewIfNeeded()
  await win.waitForFunction(
    (num) => {
      const canvas = document.querySelector<HTMLCanvasElement>(
        `.pptx-slide[data-slide="${num}"] .pptx-slide__canvas`
      )
      if (!canvas || canvas.width === 0 || canvas.height === 0) return false
      const ctx = canvas.getContext('2d')
      if (!ctx) return false
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
      let colored = 0
      for (let i = 0; i < data.length; i += 64) {
        if (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245) colored += 1
        if (colored > 15) return true
      }
      return false
    },
    slideNumber,
    { timeout: 30_000 }
  )
}

test('PPTX — 한글·표·그림·도형·차트·세로쓰기 5개 슬라이드를 외부 요청 0건으로 렌더한다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    const consoleErrors: string[] = []
    win.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text())
    })

    // 외부 요청을 모두 차단하고 시도 여부를 기록한다.
    await app.evaluate(({ session }) => {
      const tried: string[] = []
      ;(globalThis as unknown as { tried: string[] }).tried = tried
      session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
        const outside = !/^(?:app|blob|data|devtools):/u.test(details.url)
        if (outside) tried.push(details.url)
        callback({ cancel: outside })
      })
    })

    await win.waitForSelector('.empty')
    expect(await win.title()).toBe('싹싹뷰어')
    await expect(win.locator('.toolbar__title')).toHaveText('싹싹뷰어')
    await expect(win.locator('.empty__formats')).toContainText('PPTX')

    await dropRealPath(app, fixture('korean-full.pptx'))
    await win.waitForSelector('.pptx-slide__canvas')
    await expect(win.locator('.pptx-toolbar__total')).toHaveText('/ 5 쪽')

    for (let slide = 1; slide <= 5; slide += 1) {
      await expectSlideRendered(win, slide)
    }

    expect(consoleErrors).toEqual([])
    expect(await app.evaluate(() => (globalThis as unknown as { tried: string[] }).tried)).toEqual([])
  } finally {
    await app.close()
  }
})

test('PPTX — 쪽 이동, Esc 취소, 확대/축소, 너비 맞춤, 보던 쪽 기억, 최근 파일이 동작한다', async () => {
  const userData = newUserData()
  const path = fixture('korean-full.pptx')
  const app1 = await launchWith(path, {}, userData)
  try {
    const win = await app1.firstWindow()
    await expectSlideRendered(win, 1)

    // 쪽 번호 입력 후 Esc → 이동 취소
    const input = win.locator('.pptx-pageinput')
    await input.click()
    await input.fill('5')
    await input.press('Escape')
    await expect(input).toHaveValue('1')

    // 4쪽(세로쓰기 슬라이드)으로 이동
    await input.click()
    await input.fill('4')
    await input.press('Enter')
    await expect(input).toHaveValue('4')
    await expectSlideRendered(win, 4)

    // 확대 버튼 클릭 → 너비 맞춤 해제 및 배율 상승
    const zoomEl = win.locator('.pptx-zoom')
    const fitBtn = win.getByRole('button', { name: '너비 맞춤' })
    await expect(fitBtn).toHaveAttribute('aria-pressed', 'true')
    const initialZoom = parseInt((await zoomEl.innerText()).replace('%', ''), 10)
    await win.getByRole('button', { name: '확대', exact: true }).click()
    await expect(fitBtn).toHaveAttribute('aria-pressed', 'false')
    const zoomedIn = parseInt((await zoomEl.innerText()).replace('%', ''), 10)
    expect(zoomedIn).toBeGreaterThan(initialZoom)

    // 닫고 최근 파일 목록 확인 후 다시 열기 → 4쪽과 배율 기억 확인
    await win.click('button[title="문서 닫기"]')
    await win.waitForSelector('.empty')
    await expect(win.locator('.recent__item').first()).toContainText('korean-full.pptx')
    await win.locator('.recent__item').first().click()
    await expectSlideRendered(win, 4)
    await expect(win.locator('.pptx-pageinput')).toHaveValue('4')
    await expect(win.locator('.pptx-zoom')).toHaveText(`${zoomedIn}%`)
  } finally {
    await app1.close()
    rmSync(userData, { recursive: true, force: true })
  }
})

test('PPTX — 손상된 ZIP 및 내부 XML 손상 파일에서 멈추지 않고 안내하며 다음 문서를 정상 표시한다', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ssgkimchi-pptx-bad-'))
  const brokenXmlPath = join(dir, 'broken-xml.pptx')
  const zip = new JSZip()
  zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>')
  zip.file('ppt/presentation.xml', '<broken-xml')
  writeFileSync(brokenXmlPath, await zip.generateAsync({ type: 'nodebuffer' }))

  const app = await launchWith(fixture('corrupt/corrupt.pptx'))
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.doc-status--error')
    await expect(win.getByRole('heading', { name: '파일을 열지 못했습니다' })).toBeVisible()

    // 유효한 ZIP 이지만 내부 XML 이 깨진 PPTX 도 파서 오류로 안전하게 처리한다.
    await dropRealPath(app, brokenXmlPath)
    await win.waitForSelector('.pptx-status--error')
    await expect(win.getByRole('heading', { name: /PowerPoint 문서를 열지 못했습니다/u })).toBeVisible()

    // 오류 뒤에도 앱이 멈추지 않고 정상 PPTX 를 바로 열 수 있다.
    await dropRealPath(app, fixture('sample.pptx'))
    await expectSlideRendered(win, 1)
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('구형 PPT — 빈 화면 대신 안내하고 기본 프로그램으로 넘긴다', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ssgkimchi-ppt-'))
  const path = join(dir, '구형발표.ppt')
  writeFileSync(path, 'legacy-ppt-placeholder')
  const app = await launchWith(path)
  try {
    const win = await app.firstWindow()
    await win.getByRole('heading', { name: LEGACY_PPT_TITLE }).waitFor()
    await expect(win.getByRole('button', { name: '다시 시도' })).toHaveCount(0)
    const opened = await recordExternal(app)
    await win.getByRole('button', { name: '기본 프로그램으로 열기' }).click()
    await expect.poll(opened).toEqual([path])

    await app.evaluate(({ app: electronApp }, file) => {
      electronApp.emit('second-instance', {}, ['app.exe', file])
    }, path)
    await win.getByText('기본 프로그램이 싹싹뷰어로 되어 있어').waitFor()
    await expect(win.getByRole('button', { name: '기본 프로그램으로 열기' })).toHaveCount(0)

    // 경로 없는 .ppt 드롭은 저장 안내만 보여 준다.
    await win.click('button[title="문서 닫기"]')
    await win.waitForSelector('.empty')
    await win.evaluate(() => {
      const data = new DataTransfer()
      data.items.add(new File(['x'], '첨부.ppt'))
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }))
    })
    await win.getByRole('heading', { name: LEGACY_PPT_TITLE }).waitFor()
    await win.getByText('먼저 폴더에 저장').waitFor()
    await expect(win.getByRole('button', { name: '기본 프로그램으로 열기' })).toHaveCount(0)
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('열기 창의 확장자 목록에 PPTX 가 포함되고 구형 PPT 는 제외된다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    await app.evaluate(({ dialog }) => {
      dialog.showOpenDialog = (async (_win: unknown, options: Electron.OpenDialogOptions) => {
        ;(globalThis as unknown as { filters: unknown }).filters = options.filters
        return { canceled: true, filePaths: [] }
      }) as never
    })
    await win.click('#open-document-button')
    const filters = await app.evaluate(
      () => (globalThis as unknown as { filters: Array<{ extensions: string[] }> }).filters
    )
    const allExts = filters.flatMap((f) => f.extensions)
    expect(allExts).toContain('hwpx')
    expect(allExts).toContain('pptx')
    expect(allExts).not.toContain('ppt')
  } finally {
    await app.close()
  }
})

test('PPTX — 너비 맞춤 뒤 크게 확대해도 왼쪽이 잘리지 않고 좌우 끝까지 스크롤되며 비트맵 폭이 3840px 이하로 제한된다', async () => {
  const app = await launchWith(fixture('korean-full.pptx'))
  try {
    const win = await app.firstWindow()
    await expectSlideRendered(win, 1)

    // 최대 배율(400%)까지 확대
    const zoomIn = win.getByRole('button', { name: '확대', exact: true })
    while (await zoomIn.isEnabled()) {
      await zoomIn.click()
    }

    await expectSlideRendered(win, 1)

    const metrics = await win.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('.pptx-scroll')!
      const slide = document.querySelector<HTMLElement>('.pptx-slide[data-slide="1"]')!
      const canvas = slide.querySelector<HTMLCanvasElement>('.pptx-slide__canvas')!

      scroller.scrollLeft = 0
      const scrollerRect = scroller.getBoundingClientRect()
      const leftRect = slide.getBoundingClientRect()

      scroller.scrollLeft = scroller.scrollWidth
      const rightRect = slide.getBoundingClientRect()

      return {
        scrollWidth: scroller.scrollWidth,
        clientWidth: scroller.clientWidth,
        leftGap: leftRect.left - scrollerRect.left,
        rightOverflow: rightRect.right - scrollerRect.right,
        canvasWidth: canvas.width
      }
    })

    expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth + 200)
    // 왼쪽 가장자리가 스크롤 영역 안쪽(>= 0)에 보여야 한다(잘림 없음).
    expect(metrics.leftGap).toBeGreaterThanOrEqual(0)
    // 오른쪽 끝까지 스크롤했을 때 슬라이드 오른쪽 끝이 화면 안에 들어온다.
    expect(metrics.rightOverflow).toBeLessThanOrEqual(1)
    expect(metrics.canvasWidth).toBeGreaterThan(0)
    expect(metrics.canvasWidth).toBeLessThanOrEqual(3840)
  } finally {
    await app.close()
  }
})

test('PPTX — 파싱 워커가 멈춘 상태에서 닫거나 다른 문서로 전환하면 완료를 기다리지 않고 워커를 즉시 강제 종료한다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')

    // PPTX 모듈 워커를 가로채 메시지를 삼켜 무한 대기 상태를 만들고 terminate 호출을 센다.
    await win.evaluate(() => {
      const NativeWorker = window.Worker
      const stats = { created: 0, terminated: 0, hangEnabled: true }
      ;(window as unknown as { __pptxWorkerStats: typeof stats }).__pptxWorkerStats = stats

      window.Worker = new Proxy(NativeWorker, {
        construct(target, args: [string | URL, WorkerOptions?], newTarget) {
          const worker = Reflect.construct(target, args, newTarget) as Worker
          if (args[1]?.type === 'module') {
            stats.created += 1
            const origPost = worker.postMessage.bind(worker)
            const origTerminate = worker.terminate.bind(worker)
            worker.postMessage = ((msg: unknown, transfer?: Transferable[]) => {
              if (stats.hangEnabled && msg && typeof msg === 'object' && (msg as { kind?: string }).kind === 'parse') {
                // 파싱 요청을 삼켜 워커가 영구적으로 응답하지 않는 상황을 재현한다.
                return
              }
              return origPost(msg, transfer as never)
            }) as Worker['postMessage']
            worker.terminate = () => {
              stats.terminated += 1
              origTerminate()
            }
          }
          return worker
        }
      })
    })

    // 1) 멈춘 PPTX 열기 → 로딩 화면에서 워커 생성 확인 → 닫기 누르면 즉시 강제 종료
    await dropRealPath(app, fixture('korean-full.pptx'))
    await win.waitForSelector('.doc-status--loading')
    await expect
      .poll(() =>
        win.evaluate(
          () => (window as unknown as { __pptxWorkerStats: { created: number } }).__pptxWorkerStats.created
        )
      )
      .toBeGreaterThanOrEqual(1)

    await win.click('button[title="문서 닫기"]')
    await win.waitForSelector('.empty')
    await expect
      .poll(() =>
        win.evaluate(() => {
          const s = (
            window as unknown as { __pptxWorkerStats: { created: number; terminated: number } }
          ).__pptxWorkerStats
          return s.terminated >= s.created && s.terminated >= 1
        })
      )
      .toBe(true)

    // 2) 다시 멈춘 PPTX 열기 → 완료 전 다른 문서(DOCX)로 전환해도 즉시 강제 종료되고 새 문서가 열린다.
    const beforeSecond = await win.evaluate(
      () => (window as unknown as { __pptxWorkerStats: { created: number } }).__pptxWorkerStats.created
    )
    await dropRealPath(app, fixture('korean-full.pptx'))
    await win.waitForSelector('.doc-status--loading')
    await expect
      .poll(() =>
        win.evaluate(
          () => (window as unknown as { __pptxWorkerStats: { created: number } }).__pptxWorkerStats.created
        )
      )
      .toBeGreaterThan(beforeSecond)

    await dropRealPath(app, fixture('sample.docx'))
    await win.waitForSelector('.docx-host .docx-wrapper > *')
    await expect
      .poll(() =>
        win.evaluate(() => {
          const s = (
            window as unknown as { __pptxWorkerStats: { created: number; terminated: number } }
          ).__pptxWorkerStats
          return s.terminated >= s.created
        })
      )
      .toBe(true)
  } finally {
    await app.close()
  }
})

test('PPTX — 파싱·슬라이드 렌더 시간 초과 시 멈춘 워커를 강제 종료하고 오류를 안내한다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')

    // 1) 파싱 시간 초과(30초) → 워커 강제 종료 + 시간 초과 안내
    await win.evaluate(() => {
      const NativeWorker = window.Worker
      const stats = { created: 0, terminated: 0, blockKind: 'parse' as 'parse' | 'renderSlide' | 'none' }
      ;(window as unknown as { __pptxTimeoutStats: typeof stats }).__pptxTimeoutStats = stats

      window.Worker = new Proxy(NativeWorker, {
        construct(target, args: [string | URL, WorkerOptions?], newTarget) {
          const worker = Reflect.construct(target, args, newTarget) as Worker
          if (args[1]?.type === 'module') {
            stats.created += 1
            const origPost = worker.postMessage.bind(worker)
            const origTerminate = worker.terminate.bind(worker)
            worker.postMessage = ((msg: unknown, transfer?: Transferable[]) => {
              const kind = msg && typeof msg === 'object' ? (msg as { kind?: string }).kind : undefined
              if (stats.blockKind !== 'none' && kind === stats.blockKind) return
              return origPost(msg, transfer as never)
            }) as Worker['postMessage']
            worker.terminate = () => {
              stats.terminated += 1
              origTerminate()
            }
          }
          return worker
        }
      })
    })

    await dropRealPath(app, fixture('sample.pptx'))
    await win.waitForSelector('.pptx-status--error', { timeout: 45_000 })
    await expect(win.getByRole('heading', { name: /여는 시간이 너무 오래/u })).toBeVisible()
    await expect
      .poll(() =>
        win.evaluate(() => {
          const s = (
            window as unknown as { __pptxTimeoutStats: { created: number; terminated: number } }
          ).__pptxTimeoutStats
          return s.terminated >= s.created && s.terminated >= 1
        })
      )
      .toBe(true)

    // 2) 슬라이드 렌더 시간 초과(20초) → 워커 강제 종료 + 렌더 중단 안내
    await win.evaluate(() => {
      const s = (window as unknown as { __pptxTimeoutStats: { blockKind: string } }).__pptxTimeoutStats
      s.blockKind = 'renderSlide'
    })
    await dropRealPath(app, fixture('sample.pptx'))
    await win.waitForSelector('.pptx-status--error', { timeout: 35_000 })
    await expect(win.getByRole('heading', { name: /그리는 시간이 너무 오래/u })).toBeVisible()
    await expect
      .poll(() =>
        win.evaluate(() => {
          const s = (
            window as unknown as { __pptxTimeoutStats: { created: number; terminated: number } }
          ).__pptxTimeoutStats
          return s.terminated >= s.created && s.terminated >= 2
        })
      )
      .toBe(true)
  } finally {
    await app.close()
  }
})

test('PPTX — 렌더가 멈춘 쪽에서 바로 이미 그린 쪽으로 돌아가도 시간 제한이 유지돼 워커를 종료한다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')

    await win.evaluate(() => {
      const NativeWorker = window.Worker
      const stats = { created: 0, terminated: 0, blockedSlide5: 0 }
      ;(window as unknown as { __pptxOffscreenStats: typeof stats }).__pptxOffscreenStats = stats

      window.Worker = new Proxy(NativeWorker, {
        construct(target, args: [string | URL, WorkerOptions?], newTarget) {
          const worker = Reflect.construct(target, args, newTarget) as Worker
          if (args[1]?.type === 'module') {
            stats.created += 1
            const origPost = worker.postMessage.bind(worker)
            const origTerminate = worker.terminate.bind(worker)
            worker.postMessage = ((msg: unknown, transfer?: Transferable[]) => {
              if (
                msg &&
                typeof msg === 'object' &&
                (msg as { kind?: string; slideIndex?: number }).kind === 'renderSlide' &&
                (msg as { slideIndex?: number }).slideIndex === 4
              ) {
                stats.blockedSlide5 += 1
                return
              }
              return origPost(msg, transfer as never)
            }) as Worker['postMessage']
            worker.terminate = () => {
              stats.terminated += 1
              origTerminate()
            }
          }
          return worker
        }
      })
    })

    await dropRealPath(app, fixture('korean-full.pptx'))
    await expectSlideRendered(win, 1)

    // 5쪽(렌더 멈춤 대상)으로 이동해 워커에 렌더 작업이 들어간 직후, 900ms 안에 이미 그린 1쪽으로 복귀한다.
    const input = win.locator('.pptx-pageinput')
    await input.click()
    await input.fill('5')
    await input.press('Enter')

    await expect
      .poll(() =>
        win.evaluate(
          () =>
            (window as unknown as { __pptxOffscreenStats: { blockedSlide5: number } })
              .__pptxOffscreenStats.blockedSlide5
        )
      )
      .toBeGreaterThanOrEqual(1)

    // 즉시 1쪽으로 돌아가 5쪽을 화면 밖으로 내보낸다(useInView false 전환).
    await win.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('.pptx-scroll')!
      scroller.scrollTop = 0
    })

    // 5쪽이 화면 밖으로 벗어난 뒤에도 20초 타이머가 유지돼 멈춘 워커를 반드시 종료한다.
    await win.waitForSelector('.pptx-status--error', { timeout: 35_000 })
    await expect(win.getByRole('heading', { name: /그리는 시간이 너무 오래/u })).toBeVisible()
    await expect
      .poll(() =>
        win.evaluate(() => {
          const s = (
            window as unknown as { __pptxOffscreenStats: { created: number; terminated: number } }
          ).__pptxOffscreenStats
          return s.terminated >= s.created && s.terminated >= 1
        })
      )
      .toBe(true)
  } finally {
    await app.close()
  }
})

