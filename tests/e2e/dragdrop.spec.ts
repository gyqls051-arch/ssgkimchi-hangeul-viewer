import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { dropRealPath, fixture, launchBlank } from './helpers'

/** 렌더러 컨텍스트에서 합성 DragEvent 를 디스패치하는 스크립트 인자 */
interface DragArgs {
  type: 'dragover' | 'drop'
  names: string[]
  b64: string
}

/** window 에 합성 drag 이벤트 디스패치 (합성 File 은 OS 경로가 없어 폴백 경로를 탄다) */
const dispatchDrag = ({ type, names, b64 }: DragArgs): void => {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  const dt = new DataTransfer()
  for (const n of names) dt.items.add(new File([bytes], n, { type: 'application/pdf' }))
  window.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }))
}

const samplePdfB64 = (): string => readFileSync(fixture('sample.pdf')).toString('base64')

test('드래그&드롭으로 파일을 열 수 있다 (렌더러 폴백 경로)', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')

    await win.evaluate(dispatchDrag, { type: 'drop', names: ['dropped.pdf'], b64: samplePdfB64() })

    await win.waitForSelector('.pdf-page__canvas')
    expect(await win.locator('.pdf-page__canvas').count()).toBeGreaterThan(0)
  } finally {
    await app.close()
  }
})

test('실경로 드롭(drop:open 채널) — 파일이 열리고 최근 목록에 남는다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')

    // 합성 File 은 OS 경로가 없어 진짜 드래그를 자동화할 수 없다.
    await dropRealPath(app, fixture('sample.pdf'))

    await win.waitForSelector('.pdf-page__canvas')

    // 문서 닫기 → EmptyState 최근 목록에 등재됐는지 (드롭도 최근목록에 남는 게 이 경로의 핵심)
    await win.click('button[title="문서 닫기"]')
    await win.waitForSelector('.recent__item')
    expect(await win.locator('.recent__name').first().textContent()).toContain('sample.pdf')
  } finally {
    await app.close()
  }
})

test('오버레이 — dragover 로 표시, 멀티파일 힌트, drop 시 즉시 숨김 + 안내 토스트', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    const b64 = samplePdfB64()

    await win.evaluate(dispatchDrag, { type: 'dragover', names: ['a.pdf', 'b.pdf'], b64 })
    await win.waitForSelector('.dropzone__card')
    await win.waitForSelector('.dropzone__sub') // "파일 2개 중 첫 번째만" 힌트

    await win.evaluate(dispatchDrag, { type: 'drop', names: ['a.pdf', 'b.pdf'], b64 })
    await win.waitForSelector('.dropzone__card', { state: 'detached' })
    await win.waitForSelector('.pdf-page__canvas')
    await expect(win.locator('.dropzone__diag--info')).toContainText('파일 2개 중 첫 번째(a.pdf)만') // 문서가 뜬 뒤에도 남는다

    // 다음 문서에는 앞의 안내가 남지 않는다
    await dropRealPath(app, fixture('sample.pdf'))
    await expect(win.locator('.toolbar__filename')).toHaveText('sample.pdf')
    await expect(win.locator('.dropzone__diag')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('오버레이 — dragover 침묵 시 안전 타이머로 자동 숨김 (눌어붙음 방지)', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')

    await win.evaluate(dispatchDrag, { type: 'dragover', names: ['x.pdf'], b64: samplePdfB64() })
    await win.waitForSelector('.dropzone__card')
    // dragover 재발화가 끊기면(창 밖 이탈·ESC 취소 등) 900ms 후 자동 숨김
    await win.waitForSelector('.dropzone__card', { state: 'detached', timeout: 3000 })
  } finally {
    await app.close()
  }
})

/** 경로 없는 파일 하나를 실제 바이트로 떨어뜨린다(메일 첨부·압축 파일에서 끌어온 경우). */
const dropPathless = (win: Page, name: string, bytes: Buffer): Promise<void> =>
  win.evaluate(dispatchDrag, { type: 'drop' as const, names: [name], b64: bytes.toString('base64') })

test('경로 없는 압축 문서도 메인과 같은 ZIP 검사를 거친다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    const normal = readFileSync(fixture('sample.docx'))
    await dropPathless(win, '첨부.docx', normal)
    await win.waitForSelector('.docx-host .docx-wrapper > *')

    // 모든 항목에 암호화 표시를 켠 사본
    const encrypted = Buffer.from(normal)
    for (let index = 0; index + 4 <= encrypted.length; index += 1) {
      const signature = encrypted.readUInt32LE(index)
      if (signature === 0x04034b50) encrypted[index + 6] |= 1
      if (signature === 0x02014b50) encrypted[index + 8] |= 1
    }
    await dropPathless(win, '암호.docx', encrypted)
    await win.getByText('암호가 걸린 문서입니다').waitFor()
    await expect(win.locator('.docx-host')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('읽는 중에는 이전 화면 위에 열기 취소가 보이고, 취소·닫기 뒤 늦게 온 결과는 버린다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    await dropRealPath(app, fixture('sample.pdf'))
    await win.waitForSelector('.pdf-page__canvas')

    // 경로 없는 파일 읽기를 손으로 끝낼 수 있게 붙잡는다
    await win.evaluate(() => {
      const read = File.prototype.arrayBuffer
      const held: Array<() => void> = []
      ;(window as unknown as { held: Array<() => void> }).held = held
      File.prototype.arrayBuffer = function () {
        return new Promise((resolve) => held.push(() => resolve(read.call(this))))
      }
    })
    const finishRead = (): Promise<void> =>
      win.evaluate(async () => {
        ;(window as unknown as { held: Array<() => void> }).held.shift()!()
        await new Promise((resolve) => setTimeout(resolve, 300))
      })
    const docx = readFileSync(fixture('sample.docx'))

    await dropPathless(win, '느린.docx', docx)
    await win.getByRole('button', { name: '열기 취소' }).click()
    await finishRead()
    await expect(win.locator('.pdf-page__canvas').first()).toBeVisible() // 보던 문서로 돌아온다
    await expect(win.locator('.docx-host')).toHaveCount(0)

    await dropPathless(win, '느린.docx', docx)
    await win.locator('.stage__opening').waitFor()
    await win.click('button[title="문서 닫기"]')
    await finishRead()
    await expect(win.locator('.empty')).toBeVisible()
    await expect(win.locator('.docx-host')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('여러 파일을 놓고 뜨기 전에 다른 문서를 열면 그 문서에는 안내가 보이지 않는다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    // 놓은 파일의 읽기를 끝내지 않아 다른 문서가 먼저 뜨게 한다
    await win.evaluate(() => {
      File.prototype.arrayBuffer = () => new Promise(() => undefined)
    })
    await win.evaluate(dispatchDrag, { type: 'drop' as const, names: ['a.pdf', 'b.pdf'], b64: samplePdfB64() })
    await win.locator('.stage__opening').waitFor()

    await dropRealPath(app, fixture('sample.docx'))
    await expect(win.locator('.toolbar__filename')).toHaveText('sample.docx')
    await expect(win.locator('.dropzone__diag')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('main 열기를 시작하자마자 취소해도 읽는 중 화면에 멈추지 않는다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    await app.evaluate(({ ipcMain, BrowserWindow }, path) => {
      const contents = BrowserWindow.getAllWindows()[0].webContents
      const event = { sender: contents, senderFrame: contents.mainFrame }
      ipcMain.emit('drop:open', event, path)
      ipcMain.emit('open:cancel', event)
    }, fixture('sample.pdf'))
    await win.waitForTimeout(500)
    await expect(win.locator('.empty')).toBeVisible()
    await expect(win.locator('.stage__opening')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('senderFrame 이 없는 IPC 는 거부한다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    await app.evaluate(({ ipcMain, BrowserWindow }, path) => {
      const sender = BrowserWindow.getAllWindows()[0].webContents
      ipcMain.emit('drop:open', { sender, senderFrame: null }, path)
    }, fixture('sample.pdf'))
    await win.waitForTimeout(500)
    await expect(win.locator('.empty')).toBeVisible()
  } finally {
    await app.close()
  }
})

test('최근 PDF 를 누른 직후 경로 없는 DOCX 를 놓으면 나중에 고른 DOCX 가 남는다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    const b64 = readFileSync(fixture('sample.docx')).toString('base64')
    for (let round = 0; round < 3; round += 1) {
      await dropRealPath(app, fixture('sample.pdf'))
      await win.waitForSelector('.pdf-page__canvas')
      await win.click('button[title="문서 닫기"]')
      await win.waitForSelector('.recent__item')
      // 같은 렌더러 작업 안에서 클릭 → 드롭
      await win.evaluate((data) => {
        document.querySelector<HTMLButtonElement>('.recent__item')!.click()
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
        const dt = new DataTransfer()
        dt.items.add(new File([bytes], '나중.docx'))
        window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
      }, b64)
      await win.waitForSelector('.docx-host .docx-wrapper > *')
      await win.waitForTimeout(500)
      await expect(win.locator('.docx-host')).toHaveCount(1)
      await expect(win.locator('.pdf-page__canvas')).toHaveCount(0)
      await expect(win.locator('.stage__opening')).toHaveCount(0)
    }
  } finally {
    await app.close()
  }
})

test('최근 PDF 위치 조회가 늦는 동안 DOCX 를 열고 닫으면 PDF 가 되살아나지 않는다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    await dropRealPath(app, fixture('sample.pdf'))
    await win.waitForSelector('.pdf-page__canvas')
    await win.click('button[title="문서 닫기"]')
    await win.waitForSelector('.recent__item')

    // 다음 최근 목록 읽기 한 번만 2.5초 늦춘다
    await app.evaluate(() => {
      const fs = process.getBuiltinModule('node:fs/promises') as unknown as {
        readFile: (...args: unknown[]) => Promise<unknown>
      }
      const read = fs.readFile
      const delayed = globalThis as unknown as { recentReadDone?: boolean }
      fs.readFile = async (...args) => {
        if (!String(args[0]).endsWith('recent-files.json')) return read(...args)
        fs.readFile = read
        await new Promise((resolve) => setTimeout(resolve, 2_500))
        delayed.recentReadDone = true
        return read(...args)
      }
    })
    await win.click('.recent__item')
    await win.locator('.stage__opening').waitFor() // 조회하는 동안에도 읽는 중과 취소가 보인다
    await dropRealPath(app, fixture('sample.docx'))
    await win.waitForSelector('.docx-host .docx-wrapper > *')
    await win.click('button[title="문서 닫기"]')
    await expect(win.locator('.empty')).toBeVisible()
    expect(await app.evaluate(() => (globalThis as { recentReadDone?: boolean }).recentReadDone)).toBeUndefined()

    await win.waitForTimeout(3_500)
    expect(await app.evaluate(() => (globalThis as { recentReadDone?: boolean }).recentReadDone)).toBe(true)
    await expect(win.locator('.empty')).toBeVisible()
    await expect(win.locator('.pdf-page__canvas')).toHaveCount(0)
    await expect(win.locator('.stage__opening')).toHaveCount(0)
  } finally {
    await app.close()
  }
})
