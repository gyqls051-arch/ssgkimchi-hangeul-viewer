import * as pdfjsLib from 'pdfjs-dist'
// Vite 의 ?url 임포트 → dev/prod 모두에서 올바른 워커 자산 URL
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

// workerSrc 로 설정하면 PDF.js 가 문서마다 독립 워커를 생성한다.
// (단일 workerPort 공유 시, 한 문서의 destroy() 가 공유 워커까지 파괴해
//  StrictMode 의 이중 마운트에서 "worker is being destroyed" 오류가 났다.)
pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl

/** CJK(한글 등) cMap·표준폰트·그림 디코더 경로 — predev/prebuild 가 public/pdfjs 로 복사한다. 모두 / 로 끝나야 한다. */
export const PDFJS_ASSET_OPTIONS = {
  cMapUrl: './pdfjs/cmaps/',
  cMapPacked: true,
  standardFontDataUrl: './pdfjs/standard_fonts/',
  // 스캔 PDF 의 JBIG2·CCITT(jbig2.wasm)와 JPEG 2000(openjpeg.wasm) 그림에 필요하다. 없으면 그 그림이 빈칸이 된다.
  // wasm 을 못 쓸 때의 JS 디코더는 워커가 직접 import 하므로 워커 파일이 아니라 문서 기준의 절대 주소로 준다.
  wasmUrl: new URL('./pdfjs/wasm/', document.baseURI).href,
  // 위 자산은 화면 쪽에서 읽어 워커에 넘긴다. 세 경로가 모두 있으면 http 로 여는 개발 실행에서는 워커가 직접 읽는 쪽으로
  // 바뀌고, 그러면 상대 경로가 워커 파일 기준으로 풀려 cMap 을 못 찾는다.
  useWorkerFetch: false,
  // CSP 친화: PDF.js 가 eval 을 시도하지 않게 한다
  isEvalSupported: false
} as const

export { pdfjsLib }
