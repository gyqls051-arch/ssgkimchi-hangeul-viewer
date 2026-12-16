/** 격리 영역에도 필요한 앱 공통 규칙. 전역 CSS 는 Shadow DOM 안으로 들어오지 않는다. */
const BASE_CSS = `
* { box-sizing: border-box; }
::selection { background: rgba(59, 130, 246, 0.4); }
::-webkit-scrollbar { width: 12px; height: 12px; }
::-webkit-scrollbar-thumb { background: var(--scroll-thumb); background-clip: padding-box; border-radius: 6px; border: 3px solid transparent; }
::-webkit-scrollbar-thumb:hover { background-color: var(--scroll-thumb-hover); }
`

/**
 * 문서에서 나온 DOM 과 스타일을 host 의 Shadow DOM 안에 가둔다.
 * 문서의 선택자는 이 안에서만 맞고, 앱의 툴바·오류 안내·대화상자에는 닿지 않는다.
 * 열 때마다 새 빈 영역을 주므로 늦게 끝난 이전 렌더는 화면 밖의 버려진 노드에만 쓴다.
 */
export function createDocumentSandbox(host: HTMLElement, css: string): HTMLDivElement {
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(BASE_CSS + css)
  root.adoptedStyleSheets = [sheet]
  const mount = document.createElement('div')
  mount.className = 'document-sandbox'
  root.replaceChildren(mount)
  return mount
}
