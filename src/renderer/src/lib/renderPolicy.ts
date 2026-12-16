/**
 * 문서에서 만들어진 URL·CSS 값의 허용 규칙. DOM 을 만지지 않는 순수 함수라 단위 시험이 직접 부른다.
 * 실제 적용은 sanitizeRendered.ts 가 한다.
 */

const IMAGE_MIME = /^image\/(?:png|jpe?g|gif|bmp|webp|avif|x-icon|svg\+xml)$/u
/** docx-preview 는 그림 종류를 적지 않으므로(application/octet-stream) base64 앞부분으로 알아낸다. */
const BASE64_IMAGE: Array<[prefix: string, mime: string]> = [
  ['iVBORw0KGgo', 'image/png'],
  ['/9j/', 'image/jpeg'],
  ['R0lGOD', 'image/gif'],
  ['Qk', 'image/bmp'],
  ['UklGR', 'image/webp'],
  ['PHN2Zy', 'image/svg+xml'],
  ['PD94bWw', 'image/svg+xml']
]
const UNNAMED_MIME = new Set(['', 'application/octet-stream', 'image/*'])

/** 화면에 그릴 수 있는 그림만 정확한 종류를 붙여 돌려준다. 그 밖(text/html, EMF 등)은 null. */
export function safeImageDataUrl(value: string): string | null {
  const comma = value.indexOf(',')
  if (!/^data:/iu.test(value) || comma < 0) return null
  const [mime, ...parameters] = value.slice(5, comma).toLowerCase().split(';')
  if (IMAGE_MIME.test(mime)) return value
  if (!UNNAMED_MIME.has(mime) || parameters.at(-1) !== 'base64') return null
  const body = value.slice(comma + 1)
  const detected = BASE64_IMAGE.find(([prefix]) => body.startsWith(prefix))
  return detected ? `data:${detected[1]};base64,${body}` : null
}

const URL_ATTRIBUTES = new Set([
  'src',
  'srcset',
  'href',
  'xlink:href',
  'poster',
  'background',
  'data',
  'action',
  'formaction',
  'cite',
  'longdesc',
  'ping'
])

/** 속성 하나의 허용 값. 바꿔야 하면 바꾼 값, 지워야 하면 null. */
export function safeAttribute(tag: string, name: string, value: string): string | null {
  if (!URL_ATTRIBUTES.has(name)) {
    // style 속성은 CSSOM 으로 따로 정화한다. 나머지는 fill="url(#...)" 같은 SVG 참조만 통과한다.
    return name === 'style' || !/url\s*\(/iu.test(value) ? value : safeCssValue(value)
  }
  const url = value.trim()
  if (tag === 'a' || tag === 'area') return /^(?:https?:|mailto:|tel:|#)/iu.test(url) ? value : null
  if (name === 'srcset') return null
  if (tag === 'img' || tag === 'image' || name === 'poster') return safeImageDataUrl(url)
  if (tag === 'audio' || tag === 'video' || tag === 'source') {
    return /^data:(?:audio|video)\//iu.test(url) ? url : null
  }
  return url.startsWith('#') ? url : null
}

function decodeCssEscapes(value: string): string {
  return value
    .replace(/\\([0-9a-f]{1,6})\s?/giu, (_match, hex: string) => {
      const code = Number.parseInt(hex, 16)
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    })
    .replace(/\\(.)/gu, '$1')
}

const LOADING_FUNCTION = /(?:^|[^\w-])(?:-webkit-)?(?:image-set|image|src|cross-fade)\s*\(/iu
const URL_FUNCTION = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')]*?))\s*\)/giu

/** CSS 값 안의 주소는 문서 속 그림(data:)과 같은 문서 참조(#id)만 남긴다. 아니면 null. */
export function safeCssValue(value: string): string | null {
  if (!/[\\(]/u.test(value)) return value
  const plain = decodeCssEscapes(value).replace(/\/\*[\s\S]*?\*\//gu, '')
  if (LOADING_FUNCTION.test(plain)) return null
  const expected = plain.match(/url\s*\(/giu)?.length ?? 0
  if (expected === 0) return value

  let checked = 0
  let safe = true
  const result = plain.replace(URL_FUNCTION, (_match, double?: string, single?: string, bare?: string) => {
    checked += 1
    const url = double ?? single ?? bare ?? ''
    const next = /^#[\w-]+$/u.test(url) ? url : safeImageDataUrl(url)
    if (!next || /["\\\n]/u.test(next)) safe = false
    return `url("${next}")`
  })
  return safe && checked === expected ? result : null
}

/** 문서에 들어 있는 글꼴은 앱 글꼴과 이름이 겹치지 않게 별칭으로 등록하고, 쓰는 자리 앞에 별칭을 끼운다. */
export function withFontAliases(value: string, aliases: ReadonlyMap<string, string>): string {
  if (aliases.size === 0) return value
  return (value.match(/"[^"]*"|'[^']*'|[^,"']+/gu) ?? [])
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const alias = aliases.get(fontKey(part))
      return alias ? `${alias}, ${part}` : part
    })
    .join(', ')
}

export function fontKey(family: string): string {
  return family.trim().replace(/^["']|["']$/gu, '').toLowerCase()
}
