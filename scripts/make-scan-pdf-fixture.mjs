#!/usr/bin/env node
/**
 * 테스트용 스캔 PDF(4페이지, 쪽마다 64×64 그림 하나) 생성.
 * PDF.js 가 wasm 디코더로만 푸는 그림이 들어 있다: 1쪽 JBIG2, 2쪽 JPEG 2000, 3쪽 CCITT G4 팩스.
 * 4쪽은 내용이 깨진 JPEG 2000 이라 디코더가 있어도 풀지 못한다.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// 흰 바탕에 검은 도형을 그려 직접 만든 그림. JBIG2 는 쪽 정보와 MMR 영역 조각 두 개로 되어 있다.
const JBIG2 =
  'AAAAADAAAQAAABMAAABAAAAAQAAAAAAAAAAAAAAAAAAAASYAAQAAAD0AAABAAAAAQAAAAAAAAAAAAAH/MwL//////kgfCD6fCD/0' +
  '+n/p/////9r/a7X+GF2uGFx//////j/gAgAg'
const JPX =
  '/0//UQApAAAAAABAAAAAQAAAAAAAAAAAAAAAQAAAAEAAAAAAAAAAAAABBwEB/1IADAAAAAEAAgQEAAH/XAAKQEBISFBISFD/ZAAl' +
  'AAFDcmVhdGVkIGJ5IE9wZW5KUEVHIHZlcnNpb24gMi41LjT/kAAKAAAAAAJQAAH/k9+FrhksCTgrpI18lCdUpmJJDGuqbfPuIxt0' +
  'DK8TcjD9iHKKKh2lSiQ8Yq33pTjSAB0TY2aPpnVqkDIgbo0aWrwTAcvs+01HzCPUTs5ujFlha4VPv1cf4xgfvgJrVcQK+2I/B0eP' +
  'Yyjk6Y7iO+UUCh31iG5YPSbQbPukrRVpYD/6Y+oUMBs2F5ak0OjWBg+hoKvVlD1RhB9RZnmKN5sUKNg3iJXvVJm+EZssyBV5ubEG' +
  '9MdAj10bkcrSZ4o1TdFq0DOiCG38YRd7jrQBAwrTzjLNjeyZLUi6dhnPz8FCfgdw+0kAGc1+8O3cH4czfoCSsA5lErPAKPdrD2rZ' +
  'u5kpsScNOMLU5KtTTDhh1nEW5lBd3ijoqvKFYIR99fGSGbs+s/yyhqLqRQNLat3cG4oow+UnI2sg3cZkSMAz5K3dDquRYU/cKx70' +
  'ZCEunBB90ujJaQAevwEIOxx11ZLfFVcp5OrLJJ0ilDlsfw8vEZ9iMRX3k6IiHFZ2WVZVVgLRc/LYDN+2IFmAo9h08/3TDLM5LBP/' +
  'f8/Ban4HUPtEwI9N+8XaRY1oLQWELob38BmrwKTdlGiBFcPR/hRANTVsDpdNW3Xv/sz94M5xUvYNhsNhsNbIbDsmPW/dfN83zfN+' +
  'ezuudL/dfN83zfN+exVlaIQVt183zfN+ei5DHtCu9dJA24P3FSTDJhzhnEiiKtGY+02pErzkAO3BEXlC4xpz896AMc5ACG7/Q75S' +
  'xIaXa98pYkEk0QOXFQPYX1t7U4gubWfNi9IH/9k='
const CCITT = '/zMC//////5IHwg+nwg/9Pp/6f/////a/2u1/hhdrhhcf/////4/4AIAIA=='

const image = (attributes, base64) => {
  const data = Buffer.from(base64, 'base64').toString('latin1')
  return (
    `<< /Type /XObject /Subtype /Image /Width 64 /Height 64 ${attributes} /Length ${data.length} >>\n` +
    `stream\n${data}\nendstream`
  )
}

const images = [
  image('/ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /JBIG2Decode', JBIG2),
  image('/ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /JPXDecode', JPX),
  image(
    '/ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /CCITTFaxDecode ' +
      '/DecodeParms << /K -1 /Columns 64 /Rows 64 /BlackIs1 false >>',
    CCITT
  ),
  image('/ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /JPXDecode', Buffer.from('broken').toString('base64'))
]

const objs = []
objs[1] = `<< /Type /Catalog /Pages 2 0 R >>`
objs[2] = `<< /Type /Pages /Kids [${images.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${images.length} >>`
const content = `q 200 0 0 200 50 50 cm /Im0 Do Q`
objs[3] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`
images.forEach((object, i) => {
  objs[4 + i * 2] =
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] ` +
    `/Resources << /XObject << /Im0 ${5 + i * 2} 0 R >> >> /Contents 3 0 R >>`
  objs[5 + i * 2] = object
})

const len = (s) => Buffer.byteLength(s, 'latin1')

let pdf = `%PDF-1.5\n`
const offsets = []
for (let i = 1; i < objs.length; i++) {
  offsets[i] = len(pdf)
  pdf += `${i} 0 obj\n${objs[i]}\nendobj\n`
}
const xrefStart = len(pdf)
pdf += `xref\n0 ${objs.length}\n0000000000 65535 f \n`
for (let i = 1; i < objs.length; i++) {
  pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
}
pdf += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`

const out = join(process.cwd(), 'tests', 'fixtures', 'scan.pdf')
await mkdir(join(process.cwd(), 'tests', 'fixtures'), { recursive: true })
await writeFile(out, Buffer.from(pdf, 'latin1'))
console.log('[fixture] wrote', out, `(${len(pdf)} bytes)`)
