import fontUrl from '../assets/fonts/PretendardVariable.woff2?url'

/**
 * 앱 화면 글꼴을 등록한다. 글꼴 이름은 문서(Shadow DOM · SVG · canvas)에서도 통하므로,
 * 문서가 우연히든 일부러든 같은 이름을 적을 수 없게 실행할 때마다 새 이름을 쓴다.
 */
export function registerUiFont(): void {
  const name = `app-ui-${crypto.randomUUID()}`
  document.fonts.add(new FontFace(name, `url("${fontUrl}") format("woff2")`, { weight: '100 900', display: 'block' }))
  document.documentElement.style.setProperty('--font', `"${name}", "Malgun Gothic", sans-serif`)
}
