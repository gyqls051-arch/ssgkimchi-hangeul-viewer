import { describe, expect, it } from 'vitest'
import {
  safeAttribute,
  safeCssValue,
  safeImageDataUrl,
  withFontAliases
} from '../../src/renderer/src/lib/renderPolicy'

const PNG = 'iVBORw0KGgoAAAA='
const png = `data:image/png;base64,${PNG}`

describe('문서 속 그림 주소', () => {
  it('종류가 적히지 않은 그림은 내용으로 종류를 붙인다', () => {
    expect(safeImageDataUrl(png)).toBe(png)
    expect(safeImageDataUrl(`data:application/octet-stream;base64,${PNG}`)).toBe(png)
    expect(safeImageDataUrl(`data:image/*;base64,${PNG}`)).toBe(png)
  })

  it.each([
    'data:text/html,<script>1</script>',
    'data:application/octet-stream;base64,PGh0bWw+',
    'data:image/x-emf;base64,AQAAAA==',
    'data:,iVBORw0KGgo',
    'https://example.com/a.png'
  ])('%s 는 지운다', (url) => expect(safeImageDataUrl(url)).toBeNull())
})

describe('속성별 주소 규칙', () => {
  it.each([
    ['img', 'src', png, png],
    ['image', 'xlink:href', png, png],
    ['img', 'src', 'blob:app://bundle/own', null],
    ['img', 'srcset', png, null],
    ['video', 'src', 'blob:app://bundle/own', null],
    ['video', 'src', 'data:text/html,x', null],
    ['audio', 'src', 'data:audio/mp3;base64,AA==', 'data:audio/mp3;base64,AA=='],
    ['a', 'href', 'https://example.com/', 'https://example.com/'],
    ['a', 'href', 'blob:app://bundle/own', null],
    ['a', 'href', 'javascript:alert(1)', null],
    ['use', 'href', '#shape', '#shape'],
    ['use', 'href', 'https://example.com/a.svg#x', null],
    ['rect', 'fill', 'url(#grad_1)', 'url("#grad_1")'],
    ['rect', 'fill', 'url(https://example.com/a#b)', null],
    ['p', 'class', 'docx', 'docx']
  ])('<%s %s="%s"> → %s', (tag, name, value, expected) => {
    expect(safeAttribute(tag, name, value)).toBe(expected)
  })
})

describe('CSS 값', () => {
  it.each([
    'red',
    'translate(10px, 5px)',
    'var(--docx-accent1-color)',
    'rgb(1, 2, 3)',
    '"counter(docx-num-1-0, decimal)"'
  ])('%s 는 그대로 둔다', (value) => expect(safeCssValue(value)).toBe(value))

  it('문서 속 그림은 남기고 종류를 바로잡는다', () => {
    expect(safeCssValue(`url(data:application/octet-stream;base64,${PNG})`)).toBe(`url("${png}")`)
  })

  it.each([
    'url(https://example.com/a.png)',
    'url( "//example.com/a" )',
    '\\75rl(https://example.com/a.png)',
    'u\\72 l(https://example.com/a.png)',
    'ur/**/l(x) url(https://example.com)',
    `url(${png}), url(https://example.com/a.png)`,
    'image-set("https://example.com/a.png" 1x)',
    '-webkit-image-set(url(https://example.com/a) 1x)',
    'src("https://example.com/a")',
    'url(blob:app://bundle/own)',
    'url(data:text/html,x)',
    'url(https://example.com/a'
  ])('%s 는 지운다', (value) => expect(safeCssValue(value)).toBeNull())
})

it('문서 글꼴 별칭은 원래 이름 앞에 끼운다', () => {
  const aliases = new Map([['my font', 'document-font-1-0']])
  expect(withFontAliases(`Arial, 'My Font', var(--docx-minorHAnsi-font)`, aliases)).toBe(
    `Arial, document-font-1-0, 'My Font', var(--docx-minorHAnsi-font)`
  )
})
