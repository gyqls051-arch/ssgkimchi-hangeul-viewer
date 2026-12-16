import { app, shell } from 'electron'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { LegalDocumentId } from '../preload/api'

const FILES: Record<LegalDocumentId, string> = {
  license: 'LICENSE',
  notices: 'THIRD_PARTY_NOTICES.txt',
  fonts: 'LIBERATION_FONTS_LICENSE.txt',
  'ui-font': 'PRETENDARD_FONT_LICENSE.txt',
  privacy: 'PRIVACY.md',
  sbom: 'sbom.cdx.json'
}

/** 설치본은 resources, 개발 실행은 저장소 루트에 같은 파일이 있다. */
const documentRoot = (): string =>
  app.isPackaged ? process.resourcesPath : join(__dirname, '..', '..')

/** 이름표로만 고를 수 있다. renderer 가 경로를 넘길 방법은 없다. */
export async function readLegalDocument(id: unknown): Promise<string | null> {
  if (typeof id !== 'string' || !Object.hasOwn(FILES, id)) return null
  return readFile(join(documentRoot(), FILES[id as LegalDocumentId]), 'utf8')
}

/** 약 20MB 인 Chromium 고지는 화면에 싣지 않고 실행 파일 옆의 원문 위치를 열어 준다. */
export function revealChromiumNotices(): boolean {
  const path = join(dirname(process.execPath), 'LICENSES.chromium.html')
  if (!existsSync(path)) return false
  shell.showItemInFolder(path)
  return true
}
