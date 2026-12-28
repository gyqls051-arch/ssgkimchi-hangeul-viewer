#!/usr/bin/env node
/**
 * pdfjs-dist 의 cmaps / standard_fonts / wasm 을 렌더러 public 으로 복사한다.
 * - cmaps: CID-keyed(특히 한중일) 폰트의 문자 매핑. 한글 PDF 정확 렌더에 필요.
 * - standard_fonts: 비임베드 표준폰트 대체.
 * - wasm: 스캔 PDF 그림 디코더. jbig2(JBIG2·CCITT 팩스)와 openjpeg(JPEG 2000), wasm 을 못 쓸 때의 JS 판, 라이선스 원문.
 *   이 앱이 쓰지 않는 quickjs(PDF 스크립트 실행)와 qcms(ICC 색 변환, 워커가 직접 읽을 때만 동작)는 넣지 않는다.
 * predev/prebuild 에서 실행되어 ./pdfjs/ 경로로 제공된다.
 */
import { cp, mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const pdfjsRoot = dirname(require.resolve('pdfjs-dist/package.json'))
const dest = join(process.cwd(), 'src', 'renderer', 'public', 'pdfjs')

await rm(dest, { recursive: true, force: true })
await mkdir(dest, { recursive: true })
await cp(join(pdfjsRoot, 'cmaps'), join(dest, 'cmaps'), { recursive: true })
await cp(join(pdfjsRoot, 'standard_fonts'), join(dest, 'standard_fonts'), { recursive: true })

const WASM_FILES = [
  'jbig2.wasm',
  'jbig2_nowasm_fallback.js',
  'openjpeg.wasm',
  'openjpeg_nowasm_fallback.js',
  'LICENSE_JBIG2',
  'LICENSE_OPENJPEG',
  'LICENSE_PDFJS_JBIG2',
  'LICENSE_PDFJS_OPENJPEG'
]
await mkdir(join(dest, 'wasm'))
for (const name of WASM_FILES) await cp(join(pdfjsRoot, 'wasm', name), join(dest, 'wasm', name))

console.log('[pdfjs] cmaps + standard_fonts + wasm →', dest)
