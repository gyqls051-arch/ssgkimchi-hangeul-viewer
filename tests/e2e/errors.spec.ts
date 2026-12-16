import { test, expect } from '@playwright/test'
import { copyFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fixture, launchWith } from './helpers'

// ZIP 계열은 메인 프로세스 검사에서, 나머지는 뷰어에서 거부된다. 어느 쪽이든 같은 실패 화면이어야 한다.
const cases: Array<[string, string]> = [
  ['corrupt/corrupt.pdf', '.pdf-status--error'],
  ['corrupt/corrupt.hwp', '.hwp-status--error'],
  ['corrupt/corrupt.docx', '.doc-status--error'],
  ['corrupt/corrupt.xlsx', '.doc-status--error'],
  ['corrupt/corrupt.pptx', '.doc-status--error']
]

test.describe('손상 파일 → graceful 오류 (크래시·블랭크 없음)', () => {
  for (const [file, selector] of cases) {
    test(`${file} → ${selector}`, async () => {
      const app = await launchWith(fixture(file))
      try {
        const win = await app.firstWindow()
        await win.waitForSelector(selector)
        expect(await win.getByRole('button', { name: '다시 시도' }).count()).toBe(1)
        expect(await win.getByRole('button', { name: '다른 파일 열기' }).count()).toBe(1)
        await win.getByText('기술 정보').click()
        expect(await win.locator('.doc-status__detail pre').innerText()).not.toContain('fixtures')
        // 창이 살아있는지(크래시 아님) 확인
        expect(await win.title()).toContain('싹싹뷰어')
      } finally {
        await app.close()
      }
    })
  }
})

test('없는 파일 → 원인 안내, 파일이 돌아오면 다시 시도로 열린다', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'ssgkimchi-retry-')), '문서.pdf')
  const app = await launchWith(path)
  try {
    const win = await app.firstWindow()
    await win.getByText('파일이 옮겨졌거나').waitFor()
    copyFileSync(fixture('sample.pdf'), path)
    await win.getByRole('button', { name: '다시 시도' }).click()
    await win.waitForSelector('.pdf-page__canvas')
  } finally {
    await app.close()
  }
})

test('파서가 거부한 문서도 다시 시도하면 디스크의 고친 파일을 읽는다', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'ssgkimchi-reparse-')), '문서.pdf')
  copyFileSync(fixture('corrupt/corrupt.pdf'), path)
  const app = await launchWith(path)
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.pdf-status--error')
    copyFileSync(fixture('sample.pdf'), path)
    await win.getByRole('button', { name: '다시 시도' }).click()
    await win.waitForSelector('.pdf-page__canvas')
  } finally {
    await app.close()
  }
})
