import { test, expect } from '@playwright/test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import type { Page } from '@playwright/test'
import { dropRealPath, fixture, launchBlank, launchWith } from './helpers'

/** 시험 문서의 파일 몇 개를 바꿔 임시 문서를 만든다 */
async function modified(
  name: string,
  edit: (read: (path: string) => Promise<string>) => Promise<Record<string, string | Buffer>>
): Promise<string> {
  const zip = await JSZip.loadAsync(readFileSync(fixture(name)))
  const files = await edit((path) => zip.file(path)!.async('string'))
  for (const [path, content] of Object.entries(files)) zip.file(path, content)
  const target = join(mkdtempSync(join(tmpdir(), 'ssgkimchi-sanitize-')), name)
  writeFileSync(target, await zip.generateAsync({ type: 'nodebuffer' }))
  return target
}

const RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const relationships = (body: string): string =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${body}</Relationships>`

const linkedDocx = (): Promise<string> =>
  modified('sample.docx', async (read) => ({
    'word/document.xml': (await read('word/document.xml')).replace(
      '<w:sectPr>',
      `<w:p xmlns:r="${RELS}"><w:hyperlink r:id="bad"><w:r><w:t>나쁜링크</w:t></w:r></w:hyperlink>` +
        '<w:hyperlink r:id="good"><w:r><w:t>좋은링크</w:t></w:r></w:hyperlink></w:p><w:sectPr>'
    ),
    'word/_rels/document.xml.rels': relationships(
      `<Relationship Id="bad" Type="${RELS}/hyperlink" Target="javascript:alert(1)" TargetMode="External"/>` +
        `<Relationship Id="good" Type="${RELS}/hyperlink" Target="https://example.com/" TargetMode="External"/>`
    )
  }))

test('DOCX 링크의 javascript: 주소는 지우고 정상 링크는 남긴다', async () => {
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    await recordLosses(win)
    await dropRealPath(app, await linkedDocx())
    await win.getByText('나쁜링크').waitFor()
    await expect(win.locator('.doc-status')).toHaveCount(0)
    await expect(win.locator('.docx-host a', { hasText: '나쁜링크' })).not.toHaveAttribute('href')
    await expect(win.locator('.docx-host a', { hasText: '좋은링크' })).toHaveAttribute(
      'href',
      'https://example.com/'
    )
    expect(await losses(win)).toEqual([expect.stringContaining('A@href=javascript:')])
  } finally {
    await app.close()
  }
})

/** 문서 스타일이 앱 화면에 닿았는지 보려고 툴바 단추의 실제 모양을 읽는다. */
const chromeStyle = (win: Page): Promise<string> =>
  win.evaluate(() =>
    ['.toolbar', '#open-document-button', '.toolbar__title'].map((selector) => {
      const style = getComputedStyle(document.querySelector(selector)!)
      return [style.display, style.position, style.visibility, style.fontFamily, style.color, style.backgroundColor]
    }).join('|')
  )

// 글꼴 이름 자리에 규칙을 끼워 넣어 앱 화면을 숨기고 덮으려는 문서
const HOSTILE_FONT =
  'a}.toolbar,button,.doc-status{display:none!important}:host{position:fixed!important;inset:0}' +
  '.docx{position:fixed;background-image:url(https://example.com/x.png)}' +
  "@import&#x20;'https://example.com/a.css';body{color:red}.x{font-family:b"
const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const hostileDocx = (): Promise<string> =>
  modified('sample.docx', async () => ({
    'word/styles.xml':
      `<w:styles xmlns:w="${WORD}"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/>` +
      `<w:rPr><w:rFonts w:ascii="'q',${HOSTILE_FONT}"/></w:rPr></w:style></w:styles>`,
    'word/_rels/document.xml.rels': relationships(
      `<Relationship Id="rIdS" Type="${RELS}/styles" Target="styles.xml"/>`
    )
  }))

test('DOCX 가 만든 스타일은 문서 영역 밖의 앱 화면을 바꾸지 못한다', async () => {
  const path = await hostileDocx()
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    const before = await chromeStyle(win)
    await dropRealPath(app, path)
    await win.waitForSelector('.docx-host .docx-wrapper > *')
    expect(await chromeStyle(win)).toBe(before)

    const inside = await win.evaluate(() => {
      const host = document.querySelector('.docx-host')!
      const root = host.shadowRoot!
      return {
        css: [...root.querySelectorAll('style')].map((style) => style.textContent).join('\n'),
        leaked: document.querySelectorAll('.docx-wrapper, .docx-host style').length,
        hostPosition: getComputedStyle(host).position,
        sectionPosition: getComputedStyle(root.querySelector('section')!).position
      }
    })
    expect(inside.css).toContain('.toolbar') // 공격 규칙이 실제로 만들어졌는지(시험이 헛돌지 않는지) 확인
    expect(inside.css).not.toMatch(/example\.com|@import|:host|position:\s*fixed/u)
    expect(inside.leaked).toBe(0)
    expect(inside.hostPosition).toBe('static')
    expect(inside.sectionPosition).toBe('relative')
  } finally {
    await app.close()
  }
})

test('DOCX 렌더가 중간에 실패해도 앱 화면이 그대로이고 만들다 만 문서가 남지 않는다', async () => {
  const path = await hostileDocx()
  const app = await launchBlank()
  try {
    const win = await app.firstWindow()
    await win.waitForSelector('.empty')
    const before = await chromeStyle(win)
    // 스타일을 붙인 다음 단계(쪽 만들기)에서 실패하게 한다
    await win.evaluate(() => {
      const create = document.createElement.bind(document)
      document.createElement = ((tag: string) => {
        if (tag === 'section') throw new Error('시험용 실패')
        return create(tag)
      }) as typeof document.createElement
    })
    await dropRealPath(app, path)
    await win.waitForSelector('.docx-status--error')
    expect(await chromeStyle(win)).toBe(before)
    await expect(win.getByRole('button', { name: '다른 파일 열기' })).toBeVisible()
    expect(
      await win.evaluate(
        () => document.querySelector('.docx-host')!.shadowRoot!.querySelector('.document-sandbox')!.childNodes.length
      )
    ).toBe(0)
  } finally {
    await app.close()
  }
})

test('DOCX 에 들어 있는 글꼴은 별칭으로 동작하고 문서를 닫으면 해제된다', async () => {
  const key = '00112233-4455-6677-8899-AABBCCDDEEFF'
  const mask = [...Buffer.from(key.replaceAll('-', ''), 'hex')].reverse()
  const font = readFileSync(
    join(__dirname, '../../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf')
  )
  for (let index = 0; index < 32; index += 1) font[index] ^= mask[index % 16]
  const path = await modified('sample.docx', async (read) => ({
    'word/document.xml': (await read('word/document.xml')).replace(
      '<w:sectPr>',
      '<w:p><w:r><w:rPr><w:rFonts w:ascii="Segoe UI"/></w:rPr><w:t>embedded</w:t></w:r></w:p><w:sectPr>'
    ),
    'word/fontTable.xml': `<w:fonts xmlns:w="${WORD}" xmlns:r="${RELS}"><w:font w:name="Segoe UI"><w:embedRegular r:id="rIdF" w:fontKey="{${key}}"/></w:font></w:fonts>`,
    'word/_rels/fontTable.xml.rels': relationships(
      `<Relationship Id="rIdF" Type="${RELS}/font" Target="fonts/font1.odttf"/>`
    ),
    'word/fonts/font1.odttf': font,
    'word/_rels/document.xml.rels': relationships(
      `<Relationship Id="rIdT" Type="${RELS}/fontTable" Target="fontTable.xml"/>`
    )
  }))
  const app = await launchWith(path)
  try {
    const win = await app.firstWindow()
    const text = win.locator('.docx-host span', { hasText: 'embedded' })
    await text.waitFor()
    expect(await text.evaluate((element) => (element as HTMLElement).style.fontFamily)).toMatch(
      /^document-font-\d+-0, "Segoe UI"$/u
    )
    await expect
      .poll(() => win.evaluate(() => [...document.fonts].map((face) => [face.family, face.status].join(' '))))
      .toEqual([
        expect.stringMatching(/^"?app-ui-[0-9a-f-]{36}"? loaded$/u), // 앱 화면 글꼴. 늘 하나다
        expect.stringMatching(/^document-font-\d+-0 loaded$/u)
      ])
    await win.click('button[title="문서 닫기"]')
    expect(await win.evaluate(() => [...document.fonts].map((face) => face.family.replaceAll('"', '')))).toEqual([
      expect.stringMatching(/^app-ui-[0-9a-f-]{36}$/u)
    ])
  } finally {
    await app.close()
  }
})

/** 정화가 문서에서 지우는 요소·속성을 window.lost 에 적게 한다. 문서를 열기 전에 부른다. */
const recordLosses = (win: Page): Promise<void> =>
  win.evaluate(() => {
    // 문서는 Shadow DOM(DOCX 는 화면에 붙기 전)에서 정화되므로 지우는 동작 자체를 기록한다.
    const lost: string[] = []
    ;(window as unknown as { lost: string[] }).lost = lost
    const fromDocument = (node: Node): boolean => {
      const element = node instanceof Element ? node : node.parentElement
      return !!element?.closest('.docx-wrapper, style')
    }
    const record = (node: Node, label: string): void => {
      if (node.nodeType !== Node.COMMENT_NODE && fromDocument(node)) lost.push(label)
    }
    const { remove, removeAttributeNode } = Element.prototype
    const { removeChild } = Node.prototype
    Element.prototype.remove = function () {
      record(this, `remove ${this.nodeName}`)
      remove.call(this)
    }
    Node.prototype.removeChild = function <T extends Node>(child: T): T {
      record(child, `removeChild ${child.nodeName}:${child.textContent?.slice(0, 40)}`)
      return removeChild.call(this, child) as T
    }
    Element.prototype.removeAttributeNode = function (attribute) {
      // 원본에 그림이 없는 img 는 화면에 효과가 없다
      const harmless = attribute.name === 'src' && attribute.value === 'null'
      if (!harmless) record(this, `${this.nodeName}@${attribute.name}=${attribute.value.slice(0, 60)}`)
      return removeAttributeNode.call(this, attribute)
    }
  })

const losses = (win: Page): Promise<string[]> =>
  win.evaluate(() => (window as unknown as { lost: string[] }).lost)

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'

/** 표 스타일 · 머리행 조건부 서식 · 칸 합치기 · 책갈피가 있는 문서. 시험이 직접 만든다. */
const tableDocx = (): Promise<string> => {
  const cell = (text: string, props = ''): string =>
    `<w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/>${props}</w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr>` +
    `<w:proofErr w:type="spellStart"/><w:r><w:t>${text}</w:t></w:r><w:proofErr w:type="spellEnd"/></w:p></w:tc>`
  const row = (cells: string, props = ''): string => `<w:tr><w:trPr>${props}</w:trPr>${cells}</w:tr>`
  const border = (names: string[]): string =>
    names.map((name) => `<w:${name} w:val="single" w:sz="8" w:space="0" w:color="4F81BD"/>`).join('')
  const table =
    `<w:tbl ${W_NS}><w:tblPr><w:tblStyle w:val="TestGrid"/><w:tblW w:w="9000" w:type="dxa"/>` +
    '<w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr>' +
    '<w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>' +
    row(
      cell('이름', '<w:gridSpan w:val="2"/>') + cell('값'),
      '<w:cnfStyle w:val="100000000000" w:firstRow="1"/><w:trHeight w:val="500"/><w:tblHeader/>'
    ) +
    row(cell('가', '<w:vMerge w:val="restart"/><w:vAlign w:val="center"/>') + cell('나') + cell('1')) +
    row(cell('', '<w:vMerge/>') + cell('다', '<w:shd w:val="clear" w:color="auto" w:fill="FFFF00"/>') + cell('2')) +
    `</w:tbl><w:p ${W_NS}><w:bookmarkStart w:id="0" w:name="_GoBack"/><w:bookmarkEnd w:id="0"/></w:p>`
  return modified('sample.docx', async (read) => ({
    'word/document.xml': (await read('word/document.xml')).replace('<w:sectPr>', `${table}<w:sectPr>`),
    'word/styles.xml':
      `<w:styles ${W_NS}><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/>` +
      '<w:tblPr><w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
      '<w:style w:type="table" w:styleId="TestGrid"><w:name w:val="Test Grid"/><w:basedOn w:val="TableNormal"/>' +
      `<w:tblPr><w:tblBorders>${border(['top', 'left', 'bottom', 'right', 'insideH', 'insideV'])}</w:tblBorders></w:tblPr>` +
      '<w:tblStylePr w:type="firstRow"><w:rPr><w:b/><w:color w:val="FFFFFF"/></w:rPr>' +
      '<w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="4F81BD"/></w:tcPr></w:tblStylePr></w:style></w:styles>',
    'word/_rels/document.xml.rels': relationships(
      `<Relationship Id="rIdS" Type="${RELS}/styles" Target="styles.xml"/>`
    )
  }))
}

/** 본문 그림 · 떠 있는 그림 · 차트 자리 · 옛 방식(VML) 도형이 있는 문서. 시험이 직접 만든다. */
const shapesDocx = (): Promise<string> => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  )
  const names =
    `${W_NS} xmlns:r="${RELS}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ` +
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
    'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" ' +
    'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" ' +
    'xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"'
  const size = '<wp:extent cx="1828800" cy="914400"/><wp:effectExtent l="0" t="0" r="0" b="0"/>'
  const about = (id: number): string => `<wp:docPr id="${id}" name="그림 ${id}" descr="시험 그림"/><wp:cNvGraphicFramePr/>`
  const picture =
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>' +
    '<pic:nvPicPr><pic:cNvPr id="0" name="image1.png"/><pic:cNvPicPr/></pic:nvPicPr>' +
    '<pic:blipFill><a:blip r:embed="rIdP"/><a:srcRect l="10000" r="10000"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
    '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1828800" cy="914400"/></a:xfrm>' +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>'
  const chart =
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart r:id="rIdC"/></a:graphicData></a:graphic>'
  const paragraph = (body: string): string => `<w:p ${names}><w:r><w:rPr><w:noProof/></w:rPr>${body}</w:r></w:p>`
  const inline = (id: number, graphic: string): string =>
    paragraph(
      `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">${size}${about(id)}${graphic}</wp:inline></w:drawing>`
    )
  const anchored = paragraph(
    '<w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="2" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">' +
      '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>914400</wp:posOffset></wp:positionH>' +
      `<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>${size}<wp:wrapNone/>${about(2)}${picture}</wp:anchor></w:drawing>`
  )
  const vml = paragraph(
    '<w:pict><v:rect id="box" style="width:120pt;height:40pt" fillcolor="#ccffcc" strokecolor="#336633"/></w:pict>'
  )
  return modified('sample.docx', async (read) => ({
    'word/document.xml': (await read('word/document.xml')).replace(
      '<w:sectPr>',
      `${inline(1, picture)}${anchored}${inline(3, chart)}${vml}<w:sectPr>`
    ),
    'word/media/image1.png': png,
    '[Content_Types].xml': (await read('[Content_Types].xml')).replace(
      '</Types>',
      '<Default Extension="png" ContentType="image/png"/></Types>'
    ),
    'word/_rels/document.xml.rels': relationships(
      `<Relationship Id="rIdP" Type="${RELS}/image" Target="media/image1.png"/>`
    )
  }))
}

// 정화가 정상 문서의 모양을 바꾸면 안 된다: 렌더 중에 사라진 요소·속성이 없어야 한다(주석 제외).
for (const [name, make, ready] of [
  ['sample.docx', async () => fixture('sample.docx'), '.docx-wrapper > *'],
  ['표', tableDocx, 'table td[rowspan="2"]'],
  ['그림과 도형', shapesDocx, 'img[src^="blob:"], img[src^="data:"]']
] as const) {
  test(`정상 문서는 정화로 잃는 것이 없다 — ${name}`, async () => {
    const app = await launchBlank()
    try {
      const win = await app.firstWindow()
      await win.waitForSelector('.empty')
      await recordLosses(win)
      await dropRealPath(app, await make())
      await win.locator(`.docx-host ${ready}`).first().waitFor({ state: 'attached' })
      await expect(win.locator('.doc-status')).toHaveCount(0)
      expect(await losses(win)).toEqual([])
    } finally {
      await app.close()
    }
  })
}
