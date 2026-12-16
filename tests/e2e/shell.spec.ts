import { test, expect } from '@playwright/test'
import { dropRealPath, fixture, launchBlank, recordExternal } from './helpers'

test('업데이트 — 서명 없는 실행은 자동 설치 대신 공식 배포 페이지를 안내한다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.getByRole('button', { name: '업데이트', exact: true }).click()
    const dialog = win.getByRole('dialog')
    await dialog.getByText('코드 서명이 없어').waitFor()
    await expect(dialog.getByRole('button', { name: '지금 확인' })).toBeEnabled()
    await expect(dialog.getByRole('button', { name: '공식 배포 페이지 열기' })).toBeEnabled()
    await win.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('프로그램 정보 — 라이선스·고지·개인정보·구성요소 원문을 앱에서 읽는다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.getByRole('button', { name: '프로그램 정보 · 라이선스' }).click()
    const body = win.locator('.info-dialog__document')
    for (const [tab, expected] of [
      ['오픈소스 고지', '@RHWP/CORE WEBASSEMBLY SCOPE DISCLOSURE'],
      ['오픈소스 고지', '@SILURUS/OOXML PPTX WEBASSEMBLY & PRESET GEOMETRY DISCLOSURE'],
      ['오픈소스 고지', 'Mozilla Public License Version 2.0'],
      ['글꼴 라이선스', 'Copyright (c) 2007 Red Hat, Inc.'],
      ['화면 글꼴 라이선스', 'SIL OPEN FONT LICENSE Version 1.1'],
      ['개인정보', 'settings.json'],
      ['구성요소 목록', 'CycloneDX'],
      ['이용 조건', '싹싹김치']
    ]) {
      await win.getByRole('button', { name: tab, exact: true }).click()
      await expect(body).toContainText(expected)
    }
    // 글꼴 화면에는 예외 조항·전문·소스 주소가 모두 있고, 단추는 그 소스 주소를 연다.
    await win.getByRole('button', { name: '글꼴 라이선스', exact: true }).click()
    await expect(body).toContainText('Version 1.07.4')
    await expect(body).toContainText('As a special exception, if you create a document')
    await expect(body).toContainText('GNU GENERAL PUBLIC LICENSE')
    await expect(body).toContainText('b72da688058b451a9aef8baf0fc1d4ddc49060e5.tar.gz')
    const opened = await recordExternal(app)
    await win.getByRole('button', { name: '글꼴 소스 내려받기' }).click()
    await expect.poll(opened).toEqual([
      'https://github.com/liberationfonts/liberation-1.7-fonts/archive/b72da688058b451a9aef8baf0fc1d4ddc49060e5.tar.gz'
    ])
  } finally {
    await app.close()
  }
})

test('최근 목록 비우기 — 확인을 거치고 결과를 알린다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    await dropRealPath(app, fixture('sample.pdf'))
    await win.waitForSelector('.pdf-page__canvas')
    await win.click('button[title="문서 닫기"]')
    await win.waitForSelector('.recent__item')

    await win.locator('.recent__clear').click()
    await win.getByRole('button', { name: '그대로 두기' }).click()
    await expect(win.locator('.recent__item')).toHaveCount(1)

    await win.locator('.recent__clear').click()
    await win.getByRole('dialog').getByRole('button', { name: '목록 비우기' }).click()
    await win.waitForSelector('.dropzone__diag--success')
    await expect(win.locator('.recent__item')).toHaveCount(0)
  } finally {
    await app.close()
  }
})
