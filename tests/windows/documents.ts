import { _electron as electron } from '@playwright/test'
import JSZip from 'jszip'
import * as XLSX from 'xlsx'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, deflateSync, inflateRawSync } from 'node:zlib'

const root = join(__dirname, '..', '..')
export const fixture = (name: string): string => join(root, 'tests', 'fixtures', name)
export const folder = (name = 'hv-check-'): string => mkdtempSync(join(tmpdir(), name))
/** 공백과 제어 글자를 뺀 비교용 글자 */
export const bare = (text: string): string => text.normalize('NFC').replace(/[\s\p{C}]/gu, '')

export const RED = [220, 30, 30] as const
export const BLUE = [20, 60, 210] as const
export const RED_HEX = 'DC1E1E'

/** 왼쪽 절반은 빨강, 오른쪽 절반은 파랑인 PNG */
export function twoColorPng(width = 200, height = 100): Buffer {
  const rows = Buffer.concat(
    Array.from({ length: height }, () => {
      const row = Buffer.alloc(1 + width * 3)
      for (let x = 0; x < width; x += 1) row.set(x < width / 2 ? RED : BLUE, 1 + x * 3)
      return row
    })
  )
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

const pack = (parts: Record<string, string | Buffer>): Promise<Buffer> => {
  const zip = new JSZip()
  for (const [name, data] of Object.entries(parts)) zip.file(name, data)
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const esc = (text: string): string => text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;')
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships'
const types = (overrides: Record<string, string>): string =>
  `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>${Object.entries(
    overrides
  )
    .map(([part, type]) => `<Override PartName="${part}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`)
    .join('')}</Types>`
const rels = (list: Array<[id: string, type: string, target: string]>): string =>
  `${XML}<Relationships xmlns="${PKG_REL}">${list
    .map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`)
    .join('')}</Relationships>`

export const PARAGRAPHS = [
  '2026년도 하반기 업무 계획서',
  '가나다라마바사 아자차카타파하 — 뷁쀍 똠방각하 펲시콜라',
  'Mixed English 문장과 숫자 1,234,567원 그리고 기호 ※○●§ (괄호) “따옴표”',
  '제12조(목적) 이 규정은 문서가 그대로 보이는지 확인하는 데 목적이 있다.'
]
export const TABLE = [
  ['구분', '수량', '비고'],
  ['연필', '12자루', '재고 있음'],
  ['공책', '3,400권', '주문 & 확인 <필요>']
]
export const SECOND_PAGE = '둘째 쪽에만 있는 문장입니다. 확인 낱말은 해바라기.'
export const HEADER = '머리글 – 대외비 아님'
export const FOOTER = '바닥글 끝줄'

export async function makeDocx(): Promise<Buffer> {
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  const p = (text: string, before = ''): string => `<w:p><w:r>${before}<w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`
  const border = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
    .map((side) => `<w:${side} w:val="single" w:sz="8" w:space="0" w:color="000000"/>`)
    .join('')
  const table = `<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders></w:tblPr><w:tblGrid>${'<w:gridCol w:w="3000"/>'.repeat(3)}</w:tblGrid>${TABLE.map(
    (row) => `<w:tr>${row.map((cell) => `<w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr>${p(cell)}</w:tc>`).join('')}</w:tr>`
  ).join('')}</w:tbl>`
  const picture = `<w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="1828800" cy="914400"/><wp:docPr id="1" name="그림"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="1" name="그림"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId3"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1828800" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
  return pack({
    '[Content_Types].xml': types({
      '/word/document.xml': 'wordprocessingml.document.main',
      '/word/header1.xml': 'wordprocessingml.header',
      '/word/footer1.xml': 'wordprocessingml.footer'
    }),
    '_rels/.rels': rels([['rId1', 'officeDocument', 'word/document.xml']]),
    'word/_rels/document.xml.rels': rels([
      ['rId1', 'header', 'header1.xml'],
      ['rId2', 'footer', 'footer1.xml'],
      ['rId3', 'image', 'media/image1.png']
    ]),
    'word/media/image1.png': twoColorPng(),
    'word/header1.xml': `${XML}<w:hdr xmlns:w="${W}">${p(HEADER)}</w:hdr>`,
    'word/footer1.xml': `${XML}<w:ftr xmlns:w="${W}">${p(FOOTER)}</w:ftr>`,
    'word/document.xml': `${XML}<w:document xmlns:w="${W}" xmlns:r="${REL}"><w:body>${PARAGRAPHS.map((text) => p(text)).join('')}${table}${picture}${p(SECOND_PAGE, '<w:br w:type="page"/>')}<w:sectPr><w:headerReference w:type="default" r:id="rId1"/><w:footerReference w:type="default" r:id="rId2"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`
  })
}

export const SHEET_ROWS = 150
/** 첫 시트의 보이는 값. 150행 40열이라 화면에는 나눠서 나온다. */
export const sheetCell = (row: number, column: number): string =>
  row === 0 ? `항목 ${column + 1}` : column === 0 ? `한글 이름 ${row}` : String(row * 100 + column)

export async function makeXlsx(): Promise<Buffer> {
  const S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const shared: string[] = []
  const string = (text: string): number => {
    if (!shared.includes(text)) shared.push(text)
    return shared.indexOf(text)
  }
  const at = (row: number, column: number): string => XLSX.utils.encode_cell({ r: row, c: column })
  const first = Array.from({ length: SHEET_ROWS }, (_, row) => {
    const cells = Array.from({ length: 40 }, (_unused, column) => {
      const text = sheetCell(row, column)
      return row === 0 || column === 0
        ? `<c r="${at(row, column)}" t="s"><v>${string(text)}</v></c>`
        : `<c r="${at(row, column)}"><v>${text}</v></c>`
    })
    return `<row r="${row + 1}">${cells.join('')}</row>`
  }).join('')
  const second = [
    `<row r="1"><c r="A1" t="inlineStr"><is><t>서식 확인</t></is></c><c r="B1" s="1"><v>1234567</v></c><c r="C1" s="2"><v>0.256</v></c><c r="D1" s="3"><v>46023</v></c></row>`,
    `<row r="2"><c r="A2"><f>B1*2</f><v>2469134</v></c><c r="B2" t="b"><v>1</v></c><c r="C2" t="e"><v>#DIV/0!</v></c><c r="D2" t="str"><f>"합"&amp;"계"</f><v>합계</v></c></row>`
  ].join('')
  const sheet = (rows: string): string => `${XML}<worksheet xmlns="${S}"><sheetData>${rows}</sheetData></worksheet>`
  return pack({
    '[Content_Types].xml': types({
      '/xl/workbook.xml': 'spreadsheetml.sheet.main',
      '/xl/worksheets/sheet1.xml': 'spreadsheetml.worksheet',
      '/xl/worksheets/sheet2.xml': 'spreadsheetml.worksheet',
      '/xl/worksheets/sheet3.xml': 'spreadsheetml.worksheet',
      '/xl/sharedStrings.xml': 'spreadsheetml.sharedStrings',
      '/xl/styles.xml': 'spreadsheetml.styles'
    }),
    '_rels/.rels': rels([['rId1', 'officeDocument', 'xl/workbook.xml']]),
    'xl/_rels/workbook.xml.rels': rels([
      ['rId1', 'worksheet', 'worksheets/sheet1.xml'],
      ['rId2', 'worksheet', 'worksheets/sheet2.xml'],
      ['rId3', 'worksheet', 'worksheets/sheet3.xml'],
      ['rId4', 'sharedStrings', 'sharedStrings.xml'],
      ['rId5', 'styles', 'styles.xml']
    ]),
    'xl/workbook.xml': `${XML}<workbook xmlns="${S}" xmlns:r="${REL}"><sheets><sheet name="매출 현황" sheetId="1" r:id="rId1"/><sheet name="숨긴 시트" sheetId="3" state="hidden" r:id="rId3"/><sheet name="서식" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    'xl/worksheets/sheet1.xml': sheet(first),
    'xl/worksheets/sheet2.xml': sheet(second),
    'xl/worksheets/sheet3.xml': sheet('<row r="1"><c r="A1" t="inlineStr"><is><t>보이면 안 됨</t></is></c></row>'),
    'xl/sharedStrings.xml': `${XML}<sst xmlns="${S}" count="${shared.length}" uniqueCount="${shared.length}">${shared.map((text) => `<si><t xml:space="preserve">${esc(text)}</t></si>`).join('')}</sst>`,
    'xl/styles.xml': `${XML}<styleSheet xmlns="${S}"><fonts count="1"><font/></fonts><fills count="1"><fill/></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="3" applyNumberFormat="1"/><xf numFmtId="10" applyNumberFormat="1"/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>`
  })
}

/** 슬라이드의 글 상자. 비율은 슬라이드(960x540) 기준 픽셀 */
export interface SlideText {
  text: string
  size: number
  x: number
  y: number
  w: number
  h: number
}
export const SLIDES: SlideText[][] = [
  [{ text: '분기 실적 발표 자료', size: 40, x: 60, y: 60, w: 840, h: 90 }],
  [{ text: '둘째 장 해바라기', size: 40, x: 60, y: 60, w: 840, h: 90 }],
  [{ text: '마지막 장 감사합니다', size: 40, x: 60, y: 360, w: 840, h: 90 }]
]
export const SLIDE_IMAGE = { x: 100, y: 220, w: 400, h: 200 }
export const SLIDE_TABLE = { x: 60, y: 200, w: 840, h: 180 }

export async function makePptx(extraSlides = 0): Promise<Buffer> {
  const NS = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`
  const box = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }, tag = 'a'): string =>
    `<${tag}:xfrm><a:off x="${x * 9525}" y="${y * 9525}"/><a:ext cx="${w * 9525}" cy="${h * 9525}"/></${tag}:xfrm>`
  const text = (item: SlideText, id: number): string =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="글${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${box(item)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="ko-KR" sz="${item.size * 75}"><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:latin typeface="맑은 고딕"/><a:ea typeface="맑은 고딕"/></a:rPr><a:t>${esc(item.text)}</a:t></a:r></a:p></p:txBody></p:sp>`
  const image = `<p:pic><p:nvPicPr><p:cNvPr id="20" name="그림"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${box(SLIDE_IMAGE)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
  const line = ['L', 'R', 'T', 'B'].map((side) => `<a:ln${side} w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln${side}>`).join('')
  const table = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="21" name="표"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${box(SLIDE_TABLE, 'p')}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid>${`<a:gridCol w="${280 * 9525}"/>`.repeat(3)}</a:tblGrid>${TABLE.map(
    (row, index) => `<a:tr h="${60 * 9525}">${row.map((cell) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="ko-KR" sz="1800"/><a:t>${esc(cell)}</a:t></a:r></a:p></a:txBody><a:tcPr>${line}${index === 0 ? `<a:solidFill><a:srgbClr val="${RED_HEX}"/></a:solidFill>` : '<a:noFill/>'}</a:tcPr></a:tc>`).join('')}</a:tr>`
  ).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
  const group = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>'
  const tree = (body: string): string => `<p:cSld><p:spTree>${group}${body}</p:spTree></p:cSld>`
  const map = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>'
  const bodies = [
    text(SLIDES[0][0], 2) + image,
    text(SLIDES[1][0], 2) + table,
    text(SLIDES[2][0], 2),
    ...Array.from({ length: extraSlides }, (_, index) => text({ ...SLIDES[2][0], text: `추가 장 ${index + 1}` }, 2))
  ]
  const colors = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink']
    .map((name) => `<a:${name}><a:srgbClr val="${name.startsWith('lt') ? 'FFFFFF' : name.startsWith('dk') ? '000000' : '4472C4'}"/></a:${name}>`)
    .join('')
  const fontSet = '<a:latin typeface="맑은 고딕"/><a:ea typeface="맑은 고딕"/><a:cs typeface=""/>'
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
  const slides = Object.fromEntries(
    bodies.flatMap((body, index) => [
      [`ppt/slides/slide${index + 1}.xml`, `${XML}<p:sld ${NS}>${tree(body)}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`],
      [
        `ppt/slides/_rels/slide${index + 1}.xml.rels`,
        rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ...(index === 0 ? [['rId2', 'image', '../media/image1.png'] as [string, string, string]] : [])])
      ]
    ])
  )
  return pack({
    '[Content_Types].xml': types({
      '/ppt/presentation.xml': 'presentationml.presentation.main',
      '/ppt/slideMasters/slideMaster1.xml': 'presentationml.slideMaster',
      '/ppt/slideLayouts/slideLayout1.xml': 'presentationml.slideLayout',
      '/ppt/theme/theme1.xml': 'theme',
      ...Object.fromEntries(bodies.map((_, index) => [`/ppt/slides/slide${index + 1}.xml`, 'presentationml.slide']))
    }),
    '_rels/.rels': rels([['rId1', 'officeDocument', 'ppt/presentation.xml']]),
    'ppt/presentation.xml': `${XML}<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rIdM"/></p:sldMasterIdLst><p:sldIdLst>${bodies.map((_, index) => `<p:sldId id="${256 + index}" r:id="rId${index + 1}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${960 * 9525}" cy="${540 * 9525}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rels([
      ['rIdM', 'slideMaster', 'slideMasters/slideMaster1.xml'],
      ...bodies.map((_, index) => [`rId${index + 1}`, 'slide', `slides/slide${index + 1}.xml`] as [string, string, string])
    ]),
    'ppt/slideMasters/slideMaster1.xml': `${XML}<p:sldMaster ${NS}>${tree('')}${map}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml']]),
    'ppt/slideLayouts/slideLayout1.xml': `${XML}<p:sldLayout ${NS} type="blank">${tree('')}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]),
    'ppt/theme/theme1.xml': `${XML}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="t"><a:themeElements><a:clrScheme name="c">${colors}</a:clrScheme><a:fontScheme name="f"><a:majorFont>${fontSet}</a:majorFont><a:minorFont>${fontSet}</a:minorFont></a:fontScheme><a:fmtScheme name="s"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${`<a:ln w="6350">${fill}</a:ln>`.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`,
    'ppt/media/image1.png': twoColorPng(),
    ...slides
  })
}

type Rhwp = typeof import('@rhwp/core')
let engine: Rhwp | null = null
export async function rhwp(): Promise<Rhwp> {
  if (engine) return engine
  const loaded = await import('@rhwp/core')
  globalThis.measureTextWidth = (_font: string, text: string) => text.length * 8
  await loaded.default({ module_or_path: readFileSync(join(root, 'node_modules', '@rhwp', 'core', 'rhwp_bg.wasm')) })
  return (engine = loaded)
}

/** 빈 문서의 본문에 문단·표·그림을 직접 적어 넣은 한글 문서(두 쪽) */
export async function makeHangul(format: 'hwp' | 'hwpx'): Promise<Buffer> {
  const { HwpDocument } = await rhwp()
  const blank = HwpDocument.createEmpty()
  blank.createBlankDocument()
  blank.insertText(0, 0, 0, '첫 문단 자리')
  const zip = await JSZip.loadAsync(blank.exportHwpx())
  const section = await zip.file('Contents/section0.xml')!.async('string')
  const list = await zip.file('Contents/content.hpf')!.async('string')
  const p = (body: string, pageBreak = 0): string =>
    `<hp:p id="0" paraPrIDRef="0" styleIDRef="0" pageBreak="${pageBreak}" columnBreak="0" merged="0"><hp:run charPrIDRef="0">${body}</hp:run></hp:p>`
  const t = (text: string): string => `<hp:t>${esc(text)}</hp:t>`
  const place = (inline: number): string =>
    `<hp:pos treatAsChar="${inline}" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/><hp:outMargin left="0" right="0" top="0" bottom="0"/>`
  const cell = (text: string, row: number, column: number): string =>
    `<hp:tc name="" header="0" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="1"><hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">${p(t(text))}</hp:subList><hp:cellAddr colAddr="${column}" rowAddr="${row}"/><hp:cellSpan colSpan="1" rowSpan="1"/><hp:cellSz width="13000" height="2000"/><hp:cellMargin left="141" right="141" top="141" bottom="141"/></hp:tc>`
  const table = `<hp:tbl id="101" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="3" colCnt="3" cellSpacing="0" borderFillIDRef="1" noAdjust="0"><hp:sz width="39000" widthRelTo="ABSOLUTE" height="6000" heightRelTo="ABSOLUTE" protect="0"/>${place(1)}<hp:inMargin left="0" right="0" top="0" bottom="0"/>${TABLE.map((row, r) => `<hp:tr>${row.map((text, c) => cell(text, r, c)).join('')}</hp:tr>`).join('')}</hp:tbl><hp:t/>`
  const [w, h] = [15000, 7500]
  const same = '<hc:transMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:scaMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:rotMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/>'
  const picture = (inline: number): string => `<hp:pic id="102" zOrder="1" numberingType="PICTURE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" href="" groupLevel="0" instid="103" reverse="0"><hp:offset x="0" y="0"/><hp:orgSz width="${w}" height="${h}"/><hp:curSz width="${w}" height="${h}"/><hp:flip horizontal="0" vertical="0"/><hp:rotationInfo angle="0" centerX="${w / 2}" centerY="${h / 2}" rotateimage="1"/><hp:renderingInfo>${same}</hp:renderingInfo><hc:img binaryItemIDRef="image1" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/><hp:imgRect><hc:pt0 x="0" y="0"/><hc:pt1 x="${w}" y="0"/><hc:pt2 x="${w}" y="${h}"/><hc:pt3 x="0" y="${h}"/></hp:imgRect><hp:imgClip left="0" right="${w}" top="0" bottom="${h}"/><hp:inMargin left="0" right="0" top="0" bottom="0"/><hp:imgDim dimwidth="${w}" dimheight="${h}"/><hp:effects/><hp:sz width="${w}" widthRelTo="ABSOLUTE" height="${h}" heightRelTo="ABSOLUTE" protect="0"/>${place(inline)}</hp:pic><hp:t/>`
  zip.file('BinData/image1.png', twoColorPng())
  zip.file(
    'Contents/content.hpf',
    list.replace('</opf:manifest>', '<opf:item id="image1" href="BinData/image1.png" media-type="image/png" isEmbeded="1"/></opf:manifest>')
  )
  const line = `<hp:linesegarray><hp:lineseg textpos="0" vertpos="0" vertsize="${h}" textheight="${h}" baseline="${h * 0.85}" spacing="600" horzpos="0" horzsize="42520" flags="393216"/></hp:linesegarray>`
  // 엔진은 줄 정보(lineseg)가 없는 문단의 글자처럼 취급한 그림을 그리지 않을 수 있다. 어느 모양이 보이는지 적어 둔다.
  const shapes = {
    '글자처럼, 줄 정보 없음': p(picture(1)),
    '글자처럼, 줄 정보 있음': p(picture(1)).replace(/<\/hp:p>$/u, `${line}</hp:p>`),
    '자리 차지': p(picture(0))
  }
  let chosen: Buffer | null = null
  let last: Buffer | null = null
  for (const [name, paragraph] of Object.entries(shapes)) {
    zip.file(
      'Contents/section0.xml',
      section
        .replace('첫 문단 자리', PARAGRAPHS[0])
        .replace('</hs:sec>', `${PARAGRAPHS.slice(1).map((text) => p(t(text))).join('')}${p(table)}${paragraph}${p(t(SECOND_PAGE), 1)}</hs:sec>`)
    )
    const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
    const images = (new HwpDocument(bytes).renderPageSvg(0).match(/<image/gu) ?? []).length
    console.log(`NOTE HWPX 그림(${name}): 엔진이 그린 그림 ${images}개`)
    if (images === 1) chosen = bytes
    last = bytes
  }
  const doc = new HwpDocument(chosen ?? last!)
  if (!chosen) {
    console.log('NOTE 직접 적은 그림이 보이지 않아 엔진의 그림 넣기를 씁니다')
    doc.insertPicture(0, 0, 0, '', twoColorPng(), w, h, 200, 100, 'png', '그림', 20_000, 50_000)
  }
  return format === 'hwpx' ? (chosen ?? Buffer.from(doc.exportHwpx())) : Buffer.from(doc.exportHwp())
}

/** HWPX 본문에 적힌 문단 글자. 화면 엔진과 따로 XML 만 읽는다. */
export async function hwpxParagraphs(bytes: Buffer): Promise<string[]> {
  const zip = await JSZip.loadAsync(bytes)
  const names = Object.keys(zip.files).filter((name) => /^Contents\/section\d+\.xml$/u.test(name))
  const xml = (await Promise.all(names.map((name) => zip.file(name)!.async('string')))).join('')
  const decode = (text: string): string =>
    text.replace(/&#(\d+);/gu, (_, code: string) => String.fromCodePoint(Number(code))).replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&quot;/gu, '"').replace(/&apos;/gu, "'").replace(/&amp;/gu, '&')
  // 문단 안에 표가 있으면 안쪽 문단이 먼저 닫히므로, 글자 묶음(run) 단위로 읽는다.
  return [...xml.matchAll(/<hp:t(?:\s[^>]*)?>(.*?)<\/hp:t>/gsu)].map(([, body]) => bare(decode(body.replace(/<[^>]+>/gu, '')))).filter(Boolean)
}

/** HWP(5.0) 본문 레코드에서 읽은 문단 글자. 화면 엔진과 따로 구조만 읽는다. */
export function hwpParagraphs(bytes: Buffer): string[] {
  const file = XLSX.CFB.read(bytes, { type: 'buffer' })
  const header = Buffer.from(XLSX.CFB.find(file, 'FileHeader')!.content as Uint8Array)
  const compressed = (header.readUInt32LE(36) & 1) !== 0
  const paragraphs: string[] = []
  file.FullPaths.forEach((path, index) => {
    if (!/BodyText\/Section\d+$/u.test(path)) return
    const raw = Buffer.from(file.FileIndex[index].content as Uint8Array)
    const data = compressed ? inflateRawSync(raw) : raw
    for (let at = 0; at + 4 <= data.length; ) {
      const head = data.readUInt32LE(at)
      at += 4
      let size = head >>> 20
      if (size === 0xfff) {
        size = data.readUInt32LE(at)
        at += 4
      }
      if ((head & 0x3ff) === 67) {
        let text = ''
        for (let i = 0; i + 1 < size; i += 2) {
          const code = data.readUInt16LE(at + i)
          if (code >= 32) text += String.fromCharCode(code)
          // 글자 하나짜리 제어(줄바꿈·문단 끝·하이픈·묶음 빈칸)가 아니면 여덟 글자 자리를 쓴다
          else if (![0, 10, 13, 24, 25, 26, 27, 28, 29, 30, 31].includes(code)) i += 14
        }
        if (bare(text)) paragraphs.push(bare(text))
      }
      at += size
    }
  })
  return paragraphs
}

export const PDF_PAGES = [
  ['2026년도 문서 확인', '첫째 쪽 본문입니다. 가나다라 마바사 아자차카.', 'English words and 숫자 98,765'],
  ['둘째 쪽', '제12조(목적) 이 규정은 2026년 3월 2일부터 시행한다.', '확인 낱말은 해바라기'],
  ['셋째 쪽', '해바라기 꽃밭과 마지막 문장'],
  ['넷째 쪽', '끝']
]

/** 저장소의 Electron 으로 한글 PDF(글자)와 스캔 그림(JPEG)을 만든다. */
export async function makePdfSources(): Promise<{ text: Buffer; scans: Buffer[] }> {
  const dir = folder()
  const main = join(dir, 'main.js')
  writeFileSync(main, "require('electron').app.whenReady()")
  const font = readFileSync(join(root, 'src/renderer/src/assets/fonts/PretendardVariable.woff2')).toString('base64')
  const page = join(dir, 'page.html')
  writeFileSync(
    page,
    `<!doctype html><meta charset="utf-8"><style>@font-face{font-family:K;src:url(data:font/woff2;base64,${font})}body{margin:0;font:20px Arial,K}section{break-after:page;padding:60px}section:last-child{break-after:auto}td{border:2px solid #000;padding:8px}</style>${PDF_PAGES.map(
      (lines, index) =>
        `<section><h1>${lines[0]}</h1>${lines.slice(1).map((line) => `<p>${esc(line)}</p>`).join('')}${
          index === 0
            ? `<table>${TABLE.map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</table><img width="400" height="200" src="data:image/png;base64,${twoColorPng().toString('base64')}">`
            : ''
        }</section>`
    ).join('')}`
  )
  const env = { ...process.env } as Record<string, string>
  delete env.ELECTRON_RUN_AS_NODE
  const app = await electron.launch({
    executablePath: createRequire(__filename)('electron') as unknown as string,
    args: [main, `--user-data-dir=${join(dir, 'profile')}`],
    env
  })
  try {
    const made = await app.evaluate(async ({ BrowserWindow }, target) => {
      const win = new BrowserWindow({ show: false })
      await win.loadFile(target)
      await win.webContents.executeJavaScript('document.fonts.ready.then(() => 0)')
      const text = (await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true })).toString('base64')
      const scans = (await win.webContents.executeJavaScript(`
        [1, 2, 3].map((n) => {
          const c = document.createElement('canvas'); c.width = 1240; c.height = 1754
          const g = c.getContext('2d'); g.fillStyle = '#f4f1e8'; g.fillRect(0, 0, 1240, 1754)
          g.fillStyle = '#111'; g.font = '70px K'; g.fillText('스캔한 공문 ' + n + '쪽', 120, 260)
          g.font = '38px K'
          for (let i = 0; i < 18; i += 1) g.fillText((i + 1) + '. 종이를 그대로 찍은 그림이라 글자를 고를 수 없습니다.', 120, 400 + i * 62)
          g.fillStyle = 'rgb(200,20,20)'; g.fillRect(860, 1450, 220, 160)
          return c.toDataURL('image/jpeg', 0.9).split(',')[1]
        })`)) as string[]
      return { text, scans }
    }, page)
    return { text: Buffer.from(made.text, 'base64'), scans: made.scans.map((scan) => Buffer.from(scan, 'base64')) }
  } finally {
    await app.close()
  }
}

function assemblePdf(objects: Buffer[], trailer: string): Buffer {
  const parts = [Buffer.from('%PDF-1.4\n')]
  const offsets: number[] = []
  let length = parts[0].length
  objects.forEach((object, index) => {
    offsets.push(length)
    const part = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), object, Buffer.from('\nendobj\n')])
    parts.push(part)
    length += part.length
  })
  parts.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${trailer} >>\nstartxref\n${length}\n%%EOF`,
      'latin1'
    )
  )
  return Buffer.concat(parts)
}
const stream = (head: string, data: Buffer): Buffer =>
  Buffer.concat([Buffer.from(`<< ${head} /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream')])

/** 쪽마다 JPEG 한 장뿐인 스캔 PDF */
export function makeScanPdf(scans: Buffer[]): Buffer {
  const objects = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from(`<< /Type /Pages /Count ${scans.length} /Kids [${scans.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`)
  ]
  scans.forEach((scan, i) => {
    objects.push(
      Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 ${5 + i * 3} 0 R >> >> /Contents ${4 + i * 3} 0 R >>`),
      stream('', Buffer.from('q 595 0 0 842 0 0 cm /Im0 Do Q')),
      stream('/Type /XObject /Subtype /Image /Width 1240 /Height 1754 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode', scan)
    )
  })
  return assemblePdf(objects, '')
}

function rc4(key: Buffer, data: Buffer): Buffer {
  const s = Array.from({ length: 256 }, (_, i) => i)
  for (let i = 0, j = 0; i < 256; i += 1) {
    j = (j + s[i] + key[i % key.length]) & 255
    ;[s[i], s[j]] = [s[j], s[i]]
  }
  let a = 0
  let b = 0
  return Buffer.from(
    data.map((byte) => {
      a = (a + 1) & 255
      b = (b + s[a]) & 255
      ;[s[a], s[b]] = [s[b], s[a]]
      return byte ^ s[(s[a] + s[b]) & 255]
    })
  )
}
const md5 = (data: Buffer): Buffer => createHash('md5').update(data).digest()

/** 여는 암호가 걸린 PDF(표준 보안 처리기 V1, 40비트) */
export function makeLockedPdf(): Buffer {
  const pad = Buffer.from('28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A', 'hex')
  const padded = (password: string): Buffer => Buffer.concat([Buffer.from(password, 'latin1'), pad]).subarray(0, 32)
  const id = Buffer.from('00112233445566778899aabbccddeeff', 'hex')
  const permissions = Buffer.alloc(4)
  permissions.writeInt32LE(-4)
  const owner = rc4(md5(padded('owner')).subarray(0, 5), padded('secret'))
  const key = md5(Buffer.concat([padded('secret'), owner, permissions, id])).subarray(0, 5)
  const user = rc4(key, pad)
  const content = Buffer.from('BT /F1 24 Tf 60 700 Td (Locked) Tj ET')
  const objectKey = md5(Buffer.concat([key, Buffer.from([4, 0, 0, 0, 0])])).subarray(0, 10)
  return assemblePdf(
    [
      Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
      Buffer.from('<< /Type /Pages /Count 1 /Kids [3 0 R] >>'),
      Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>'),
      stream('', rc4(objectKey, content)),
      Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
      Buffer.from(`<< /Filter /Standard /V 1 /R 2 /O <${owner.toString('hex')}> /U <${user.toString('hex')}> /P -4 >>`)
    ],
    `/Encrypt 6 0 R /ID [<${id.toString('hex')}> <${id.toString('hex')}>]`
  )
}

/** Office 가 암호를 걸어 저장한 파일의 바깥 모양(OLE 안의 EncryptedPackage) */
export function makeLockedOffice(): Buffer {
  const file = XLSX.CFB.utils.cfb_new()
  XLSX.CFB.utils.cfb_add(file, '/EncryptionInfo', Buffer.concat([Buffer.from([4, 0, 4, 0, 0x40, 0, 0, 0]), Buffer.from('<encryption/>'.repeat(400))]))
  XLSX.CFB.utils.cfb_add(file, '/EncryptedPackage', Buffer.alloc(9000, 0x5a))
  return Buffer.from(XLSX.CFB.write(file, { type: 'buffer' }) as Buffer)
}

/** 암호 표시를 켜고 본문을 읽을 수 없게 바꾼 HWP */
export function makeLockedHwp(): Buffer {
  const file = XLSX.CFB.read(readFileSync(fixture('biz_plan.hwp')), { type: 'buffer' })
  const header = XLSX.CFB.find(file, 'FileHeader')!
  const content = Buffer.from(header.content as Uint8Array)
  content.writeUInt32LE(content.readUInt32LE(36) | 2, 36)
  header.content = content
  file.FullPaths.forEach((path, index) => {
    if (!/BodyText\/Section\d+$|DocInfo$/u.test(path)) return
    file.FileIndex[index].content = rc4(Buffer.from('key'), Buffer.from(file.FileIndex[index].content as Uint8Array))
  })
  return Buffer.from(XLSX.CFB.write(file, { type: 'buffer' }) as Buffer)
}

/** 암호를 걸어 저장한 HWPX: 목록에 암호화 정보가 있고 본문이 암호문이다 */
export async function makeLockedHwpx(): Promise<Buffer> {
  const zip = await JSZip.loadAsync(await makeHangul('hwpx'))
  const names = Object.keys(zip.files).filter((name) => /^Contents\/(?:section\d+|header)\.xml$/u.test(name))
  for (const name of names) zip.file(name, rc4(Buffer.from('key'), await zip.file(name)!.async('nodebuffer')))
  zip.file(
    'META-INF/manifest.xml',
    `${XML}<odf:manifest xmlns:odf="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0">${names
      .map((name) => `<odf:file-entry odf:full-path="${name}" odf:media-type="application/xml" odf:size="1"><odf:encryption-data odf:checksum-type="SHA256" odf:checksum="AAAA"><odf:algorithm odf:algorithm-name="http://www.w3.org/2001/04/xmlenc#aes256-cbc" odf:initialisation-vector="AAAA"/><odf:key-derivation odf:key-derivation-name="PBKDF2" odf:key-size="32" odf:iteration-count="1024" odf:salt="AAAA"/></odf:encryption-data></odf:file-entry>`)
      .join('')}</odf:manifest>`
  )
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}
