import { test, expect } from '@playwright/test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dropRealPath, fixture, launchBlank, launchWith, recordExternal } from './helpers'

const TITLE = 'PPTX 미리보기는 지금 지원하지 않습니다'

test('PPTX — 빈 화면 대신 안내하고 기본 프로그램으로 넘긴다', async () => {
  const path = fixture('sample.pptx')
  const app = await launchWith(path)
  try {
    const win = await app.firstWindow()
    await win.getByRole('heading', { name: TITLE }).waitFor()
    await expect(win.getByRole('button', { name: '다시 시도' })).toHaveCount(0)
    const opened = await recordExternal(app)
    await win.getByRole('button', { name: '기본 프로그램으로 열기' }).click()
    await expect.poll(opened).toEqual([path])

    // 기본 프로그램이 이 앱이면 같은 파일이 곧바로 되돌아온다. 같은 단추를 끝없이 누르게 하지 않는다.
    await app.evaluate(({ app: electronApp }, file) => {
      electronApp.emit('second-instance', {}, ['app.exe', file])
    }, path)
    await win.getByText('기본 프로그램이 싹싹김치 한글뷰어로 되어 있어').waitFor()
    await expect(win.getByRole('button', { name: '기본 프로그램으로 열기' })).toHaveCount(0)

    await win.click('button[title="문서 닫기"]')
    await win.waitForSelector('.empty')
    await expect(win.locator('.recent__item')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('PPTX — 연결된 프로그램이 없으면 알리고, 다른 문서는 그대로 열린다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    await expect(win.locator('.empty__formats')).not.toContainText('PPTX')
    await dropRealPath(app, fixture('sample.pptx'))
    await win.getByRole('heading', { name: TITLE }).waitFor()
    await recordExternal(app, 'No application is associated')
    await win.getByRole('button', { name: '기본 프로그램으로 열기' }).click()
    await win.locator('.dropzone__diag--error').getByText('기본 프로그램으로 열지 못했습니다').waitFor()
    await dropRealPath(app, fixture('sample.docx'))
    await win.waitForSelector('.docx-host .docx-wrapper > *')
  } finally {
    await app.close()
  }
})

test('PPTX — 안내가 뜬 뒤 파일이 사라지면 실패를 알린다', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ssgkimchi-pptx-'))
  const path = join(dir, '발표.pptx')
  writeFileSync(path, 'x') // 내용이 깨져 있어도 읽지 않고 안내한다
  const app = await launchWith(path)
  try {
    const win = await app.firstWindow()
    await win.getByRole('heading', { name: TITLE }).waitFor()
    const opened = await recordExternal(app)
    rmSync(path)
    await win.getByRole('button', { name: '기본 프로그램으로 열기' }).click()
    await win.locator('.dropzone__diag--error').waitFor()
    expect(await opened()).toEqual([])
  } finally {
    await app.close()
  }
})

test('PPTX — 경로 없는 드롭은 저장하라고 안내한다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    await win.evaluate(() => {
      const data = new DataTransfer()
      data.items.add(new File(['x'], '첨부.pptx'))
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }))
    })
    await win.getByRole('heading', { name: TITLE }).waitFor()
    await win.getByText('먼저 폴더에 저장').waitFor()
    await expect(win.getByRole('button', { name: '기본 프로그램으로 열기' })).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('열기 창의 확장자 목록에 PPTX 가 없다', async () => {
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
    const filters = await app.evaluate(() => JSON.stringify((globalThis as unknown as { filters: unknown }).filters))
    expect(filters).toContain('hwpx')
    expect(filters).not.toContain('pptx')
  } finally {
    await app.close()
  }
})
