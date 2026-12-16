import createDOMPurify from 'dompurify'
import { fontKey, safeAttribute, safeCssValue, withFontAliases } from './renderPolicy'

// 다른 뷰어(HWP)의 정화 규칙과 섞이지 않게 별도 인스턴스에 규칙을 건다.
const purifier = createDOMPurify(window)
const NO_FONTS: ReadonlyMap<string, string> = new Map()

purifier.addHook('uponSanitizeAttribute', (node, data) => {
  const next = safeAttribute(node.nodeName.toLowerCase(), data.attrName, data.attrValue)
  if (next === null) data.keepAttr = false
  else data.attrValue = next
})

// 실제 판정은 위 훅이 한다. 여기서는 DOMPurify 기본 규칙과 같은 범위만 허용한다.
const ALLOWED_URI =
  /^(?:(?:https?|mailto|tel):|[^a-z]|[a-z+.-]+(?:[^a-z+.:-]|$))/i

/**
 * 외부 라이브러리가 문서로 만든 DOM 을 제자리에서 정화한다(CSP·Shadow DOM 격리와 별개의 방어선).
 * 노드를 새로 만들지 않으므로 라이브러리가 쥔 참조(탭 간격 계산)는 유지된다.
 * 입력·탐색·임베드 요소는 라이브러리의 정상 출력에 없고, 위장 화면을 만드는 데 쓰일 수 있어 막는다.
 */
export function sanitizeRendered(
  root: Element,
  fontAliases: ReadonlyMap<string, string> = NO_FONTS
): void {
  purifier.sanitize(root, {
    IN_PLACE: true,
    ALLOWED_URI_REGEXP: ALLOWED_URI,
    FORBID_TAGS: ['form', 'input', 'button', 'textarea', 'select', 'dialog', 'marquee']
  })
  if (root.matches('style')) cleanStyleElement(root, fontAliases)
  for (const element of root.querySelectorAll('style')) cleanStyleElement(element, fontAliases)
  for (const element of [root, ...root.querySelectorAll('[style]')]) {
    const text = element.getAttribute('style')
    if (text && (fontAliases.size > 0 || /position|[\\(]/iu.test(text))) {
      cleanDeclarations((element as HTMLElement | SVGElement).style, fontAliases)
    }
  }
}

function parseStyle(element: Element): CSSStyleSheet {
  // 만들어 낸 시트에서는 @import 가 처음부터 무시된다.
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(element.textContent ?? '')
  return sheet
}

function cleanStyleElement(
  element: Element,
  fontAliases: ReadonlyMap<string, string> = NO_FONTS
): void {
  const sheet = parseStyle(element)
  cleanRules(sheet, fontAliases)
  element.textContent = [...sheet.cssRules].map((rule) => rule.cssText).join('\n')
}

/** 아는 규칙만 남긴다. @font-face·@import·@property·@page 등 문서 전체에 영향을 주는 규칙은 지운다. */
function cleanRules(
  owner: CSSStyleSheet | CSSGroupingRule,
  fontAliases: ReadonlyMap<string, string>
): void {
  for (let index = owner.cssRules.length - 1; index >= 0; index -= 1) {
    const rule = owner.cssRules[index]
    if (rule instanceof CSSStyleRule && !/:host|::slotted|::part/iu.test(rule.selectorText)) {
      cleanDeclarations(rule.style, fontAliases)
      cleanRules(rule, fontAliases)
    } else if (rule instanceof CSSMediaRule || rule instanceof CSSSupportsRule) {
      cleanRules(rule, fontAliases)
    } else if (rule instanceof CSSKeyframesRule) {
      for (const frame of rule.cssRules) {
        cleanDeclarations((frame as CSSKeyframeRule).style, fontAliases)
      }
    } else {
      owner.deleteRule(index)
    }
  }
}

function cleanDeclarations(
  style: CSSStyleDeclaration,
  fontAliases: ReadonlyMap<string, string>
): void {
  const unresolved: string[] = []
  for (const name of [...style]) {
    const value = style.getPropertyValue(name)
    if (value === '') {
      // background: var(--x) url(...) 처럼 축약형에 변수가 섞이면 낱개 값이 비어 보인다.
      unresolved.push(name)
      continue
    }
    // fixed·sticky 와, 변수로 감춘 값은 문서 영역 밖에 붙을 수 있어 지운다.
    let next =
      name === 'position' && !/^(?:static|relative|absolute)$/iu.test(value)
        ? null
        : safeCssValue(value)
    if (next !== null && (name === 'font-family' || /^--docx-.*-font$/u.test(name))) {
      next = withFontAliases(next, fontAliases)
    }
    if (next === null) style.removeProperty(name)
    else if (next !== value) style.setProperty(name, next, style.getPropertyPriority(name))
  }
  if (unresolved.length > 0 && safeCssValue(style.cssText) === null) {
    for (const name of unresolved) style.removeProperty(name)
  }
}

let fontBatch = 0

/**
 * 문서에 들어 있는 글꼴(@font-face 의 data: 주소)을 별칭으로 등록한다.
 * Shadow DOM 안의 @font-face 는 동작하지 않고, 원래 이름으로 등록하면 앱 글꼴이 바뀔 수 있다.
 */
export function registerDocumentFonts(root: Element): {
  aliases: ReadonlyMap<string, string>
  release: () => void
} {
  const aliases = new Map<string, string>()
  const faces: FontFace[] = []
  const batch = ++fontBatch
  for (const element of root.querySelectorAll('style')) {
    if (!element.textContent?.includes('@font-face')) continue
    for (const rule of parseStyle(element).cssRules) {
      if (!(rule instanceof CSSFontFaceRule)) continue
      const family = fontKey(rule.style.getPropertyValue('font-family'))
      const data = /url\("?data:[^;,"]*;base64,([a-z0-9+/=]+)"?\)/iu.exec(
        rule.style.getPropertyValue('src')
      )
      if (!family || !data) continue
      const alias = aliases.get(family) ?? `document-font-${batch}-${aliases.size}`
      aliases.set(family, alias)
      const bytes = Uint8Array.from(atob(data[1]), (character) => character.charCodeAt(0))
      const face = new FontFace(alias, bytes, {
        weight: rule.style.getPropertyValue('font-weight') || 'normal',
        style: rule.style.getPropertyValue('font-style') || 'normal'
      })
      faces.push(face)
      document.fonts.add(face)
      // 깨진 글꼴이면 별칭 다음에 적힌 원래 이름으로 그려진다.
      face.load().catch(() => document.fonts.delete(face))
    }
  }
  return { aliases, release: () => faces.forEach((face) => document.fonts.delete(face)) }
}
