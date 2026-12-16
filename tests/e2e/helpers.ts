import { _electron as electron, type ElectronApplication } from '@playwright/test'
import JSZip from 'jszip'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = join(__dirname, '..', '..')
export const mainEntry = join(root, 'out', 'main', 'index.js')
export const fixture = (name: string): string => join(root, 'tests', 'fixtures', name)

export const newUserData = (): string => mkdtempSync(join(tmpdir(), 'ssgkimchi-e2e-'))

/**
 * 빌드된 앱을 electron 으로 띄운다.
 * - ELECTRON_RUN_AS_NODE 제거(순수 Node 가 아닌 electron 으로 실행)
 * - SSGKIMCHI_OPEN_ON_START 로 지정 파일 자동 열기(dev/preview 한정). 없으면 홈 화면
 * - SSGKIMCHI_OFFSCREEN 으로 창을 화면 밖에 두어 쓰던 PC 를 방해하지 않는다(dev/preview 한정)
 * - 실행마다 별도 --user-data-dir → 단일 인스턴스 락 경합/플래키 방지. 껐다 켜는 시험만 같은 폴더를 넘긴다
 */
export async function launchWith(
  file?: string,
  extraEnv: Record<string, string> = {},
  userData = newUserData(),
  extraArgs: string[] = []
): Promise<ElectronApplication> {
  const env = { ...process.env, SSGKIMCHI_OFFSCREEN: '1', ...extraEnv } as Record<string, string>
  delete env.ELECTRON_RUN_AS_NODE
  delete env.SSGKIMCHI_OPEN_ON_START
  if (file) env.SSGKIMCHI_OPEN_ON_START = file
  return electron.launch({
    args: [
      mainEntry,
      `--user-data-dir=${userData}`,
      // 화면 밖 창도 보이는 창처럼 그리게 한다
      '--disable-features=CalculateNativeWinOcclusion',
      ...extraArgs
    ],
    env
  })
}

export const launchBlank = (extraEnv?: Record<string, string>): Promise<ElectronApplication> =>
  launchWith(undefined, extraEnv)

/** preload 가 실경로 드롭에서 보내는 drop:open 을 같은 모양(sender + senderFrame)으로 흉내낸다. */
export async function dropRealPath(app: ElectronApplication, path: string): Promise<void> {
  await app.evaluate(({ ipcMain, BrowserWindow }, target) => {
    const contents = BrowserWindow.getAllWindows()[0].webContents
    ipcMain.emit('drop:open', { sender: contents, senderFrame: contents.mainFrame }, target)
  }, path)
}

/**
 * 실제 브라우저·프로그램 대신 열려던 주소와 경로를 적어 둔다. 외부 링크 확인창은 "열기" 로 답한다.
 * @param pathResult 기본 프로그램 실행 결과. 빈 글자가 성공이다
 */
export async function recordExternal(
  app: ElectronApplication,
  pathResult = ''
): Promise<() => Promise<string[]>> {
  await app.evaluate(({ shell, dialog }, result) => {
    const opened: string[] = []
    ;(globalThis as unknown as { opened: string[] }).opened = opened
    shell.openExternal = async (url) => void opened.push(url)
    shell.openPath = async (path) => {
      opened.push(path)
      return result
    }
    dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as never
  }, pathResult)
  return () => app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened)
}

/** 쪽마다 "Page n" 만 적힌 PDF. 쪽 크기를 번갈아 바꿔 그려진 뒤 크기가 달라지는 문서를 만든다. */
export function makePdf(pages: number): Buffer {
  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ]
  for (let page = 1; page <= pages; page += 1) {
    const text = `BT /F1 40 Tf 60 400 Td (Page ${page}) Tj ET`
    const height = page % 3 === 0 ? 500 : 842
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 ${height}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length + 2} 0 R >>`,
      `<< /Length ${text.length} >>\nstream\n${text}\nendstream`
    )
  }
  let body = '%PDF-1.4\n'
  const offsets = objects.map((object, index) => {
    const offset = body.length
    body += `${index + 1} 0 obj\n${object}\nendobj\n`
    return offset
  })
  const start = body.length
  body +=
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('') +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`
  return Buffer.from(body, 'latin1')
}

/**
 * 구역마다 한 쪽인 한글 문서. rhwp 빈 문서의 구역을 복제하고, 매 세 번째 쪽을 낮춰 쪽 크기를 섞는다.
 * 쪽마다 "Page n" 이 적혀 있다.
 */
export async function makeHwp(pages: number, format: 'hwp' | 'hwpx'): Promise<Buffer> {
  const { default: init, HwpDocument } = await import('@rhwp/core')
  globalThis.measureTextWidth = (_font: string, text: string) => text.length * 8
  await init({
    module_or_path: readFileSync(join(root, 'node_modules', '@rhwp', 'core', 'rhwp_bg.wasm'))
  })
  const blank = HwpDocument.createEmpty()
  blank.createBlankDocument()
  blank.insertText(0, 0, 0, 'Page 0')
  const zip = await JSZip.loadAsync(blank.exportHwpx())
  const section = await zip.file('Contents/section0.xml')!.async('string')
  const list = await zip.file('Contents/content.hpf')!.async('string')
  const items: string[] = []
  const refs: string[] = []
  for (let index = 0; index < pages; index += 1) {
    const xml = section.replace('Page 0', `Page ${index + 1}`)
    zip.file(
      `Contents/section${index}.xml`,
      index % 3 === 2 ? xml.replace('height="84186"', 'height="50000"') : xml
    )
    if (index === 0) continue
    items.push(`<opf:item id="section${index}" href="Contents/section${index}.xml" media-type="application/xml"/>`)
    refs.push(`<opf:itemref idref="section${index}" linear="yes"/>`)
  }
  zip.file(
    'Contents/content.hpf',
    list
      .replace('</opf:manifest>', `${items.join('')}</opf:manifest>`)
      .replace('</opf:spine>', `${refs.join('')}</opf:spine>`)
  )
  const hwpx = await zip.generateAsync({ type: 'nodebuffer' })
  const doc = new HwpDocument(hwpx)
  const heights = Array.from(
    { length: doc.pageCount() },
    (_, page) => (JSON.parse(doc.getPageInfo(page)) as { height: number }).height
  )
  if (heights.length !== pages || !(heights[2] < heights[0])) throw new Error('쪽 크기가 섞인 문서를 만들지 못했습니다')
  return format === 'hwpx' ? hwpx : Buffer.from(doc.exportHwp())
}
