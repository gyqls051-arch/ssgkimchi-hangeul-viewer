import { afterAll, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { drawProblemText, hasMissingImage } from '../../src/renderer/src/viewers/pdf/drawProblem'

vi.mock('pdfjs-dist', () => ({ GlobalWorkerOptions: {} }))

const root = join(__dirname, '..', '..')
// 앱에 넣는 것과 같은 스크립트로 복사한 폴더를 쓴다.
const work = mkdtempSync(join(tmpdir(), 'ssgkimchi-pdfjs-'))
execFileSync(process.execPath, [join(root, 'scripts', 'copy-pdfjs-assets.mjs')], { cwd: work })
const wasmDir = join(work, 'src', 'renderer', 'public', 'pdfjs', 'wasm')
afterAll(() => rmSync(work, { recursive: true, force: true }))

interface Decoded {
  width: number
  height: number
}

/** 스캔 PDF 각 쪽의 그림을 풀고, 쪽마다 못 푼 그림이 있는지와 그림 크기를 돌려준다. */
async function decodePages(wasmUrl?: string): Promise<Array<{ missing: boolean; images: Array<Decoded | null> }>> {
  const data = new Uint8Array(readFileSync(join(root, 'tests', 'fixtures', 'scan.pdf')))
  const task = getDocument({ data, wasmUrl, useWorkerFetch: false, verbosity: 0 })
  const pdf = await task.promise
  const pages = []
  for (let number = 1; number <= pdf.numPages; number += 1) {
    const page = await pdf.getPage(number)
    const { fnArray, argsArray } = await page.getOperatorList()
    const ids = argsArray.filter((_args, index) => fnArray[index] === OPS.paintImageXObject).map((args) => args[0])
    const images = await Promise.all(
      ids.map((id: string) => new Promise<Decoded | null>((resolve) => page.objs.get(id, resolve)))
    )
    pages.push({ missing: hasMissingImage(page.objs), images })
  }
  await task.destroy()
  return pages
}

describe('스캔 PDF 그림 디코더', () => {
  it('앱에 쓰는 디코더와 라이선스 원문만 복사한다', () => {
    expect(readdirSync(wasmDir).sort()).toEqual([
      'LICENSE_JBIG2',
      'LICENSE_OPENJPEG',
      'LICENSE_PDFJS_JBIG2',
      'LICENSE_PDFJS_OPENJPEG',
      'jbig2.wasm',
      'jbig2_nowasm_fallback.js',
      'openjpeg.wasm',
      'openjpeg_nowasm_fallback.js'
    ])
  })

  // 한 번 읽은 디코더는 같은 프로세스에 남으므로 없는 경우를 먼저 본다.
  it('디코더가 없으면 네 쪽 모두 못 푼 그림이 있다고 안다', async () => {
    const pages = await decodePages()
    expect(pages.map((page) => page.missing)).toEqual([true, true, true, true])
  })

  it('복사한 폴더가 있으면 JBIG2·JPEG 2000·CCITT 를 풀고, 깨진 그림만 못 푼 것으로 안다', async () => {
    const pages = await decodePages(`${wasmDir}/`)
    expect(pages.map((page) => page.missing)).toEqual([false, false, false, true])
    for (const page of pages.slice(0, 3)) expect(page.images[0]).toMatchObject({ width: 64, height: 64 })
  })

  it('자산 경로는 / 로 끝나고, wasm 은 절대 주소이며, 워커가 직접 읽지 않는다', async () => {
    vi.stubGlobal('document', { baseURI: 'app://bundle/index.html' })
    const { PDFJS_ASSET_OPTIONS: options } = await import('../../src/renderer/src/viewers/pdf/pdfjs')
    vi.unstubAllGlobals()
    expect(options.wasmUrl).toBe('app://bundle/pdfjs/wasm/')
    for (const url of [options.cMapUrl, options.standardFontDataUrl]) expect(url).toMatch(/^\.\/pdfjs\/.+\/$/u)
    expect(options.useWorkerFetch).toBe(false)
  })
})

describe('쪽을 못 그렸을 때의 안내', () => {
  it('null 로 남은 자리만 못 푼 그림으로 본다', () => {
    expect(hasMissingImage([])).toBe(false)
    expect(hasMissingImage([['img_p0_1', { width: 1 }], ['pattern_p0_1', ['Dummy']]])).toBe(false)
    expect(hasMissingImage([['img_p0_1', { width: 1 }], ['img_p0_2', null]])).toBe(true)
  })

  it('쪽과 그림을 나눠 알린다', () => {
    expect(drawProblemText('page', 3)).toBe('3쪽을 제대로 표시하지 못했습니다.')
    expect(drawProblemText('image', 3)).toBe('3쪽에 표시하지 못한 그림이 있습니다.')
  })
})
