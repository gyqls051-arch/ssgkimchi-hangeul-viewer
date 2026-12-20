/**
 * PDF 찾기 결과를 PDF.js 텍스트 레이어 위에 CSS Custom Highlight API 로 표시한다.
 * 텍스트 레이어 DOM 을 바꾸지 않고 Range 만 등록하므로 선택·복사 동작이 그대로 유지된다.
 */
export interface MatchSpan {
  start: number
  end: number
}

/** text 안에서 query(대소문자 무시)가 나타나는 모든 위치. 겹치지 않게 앞으로만 찾는다. */
export function findMatchSpans(text: string, query: string): MatchSpan[] {
  const needle = query.toLowerCase()
  if (!needle) return []
  const hay = text.toLowerCase()
  const spans: MatchSpan[] = []
  let from = 0
  for (;;) {
    const index = hay.indexOf(needle, from)
    if (index < 0) break
    spans.push({ start: index, end: index + needle.length })
    from = index + needle.length
  }
  return spans
}

interface HighlightLike {
  add(range: Range): void
  delete(range: Range): void
}

interface HighlightApi {
  registry: Map<string, unknown>
  match: HighlightLike
  active: HighlightLike
}

const MATCH_NAME = 'pdf-find'
const ACTIVE_NAME = 'pdf-find-active'

let api: HighlightApi | null | undefined
const pageRanges = new Map<number, { match: Range[]; active: Range[] }>()

function getApi(): HighlightApi | null {
  if (api !== undefined) return api
  api = null
  const css = typeof CSS === 'undefined' ? null : (CSS as unknown as { highlights?: Map<string, unknown> })
  const ctor = (globalThis as unknown as { Highlight?: new (...ranges: Range[]) => HighlightLike }).Highlight
  if (css?.highlights && typeof ctor === 'function') {
    api = { registry: css.highlights, match: new ctor(), active: new ctor() }
  }
  return api
}

function textNodesOf(container: HTMLElement): Text[] {
  const nodes: Text[] = []
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text
    if (text.data.length > 0) nodes.push(text)
  }
  return nodes
}

interface NodeStart {
  node: Text
  start: number
}

function locateStart(spans: NodeStart[], pos: number): { node: Text; offset: number } | null {
  for (const { node, start } of spans) {
    if (pos < start + node.data.length) return { node, offset: pos - start }
  }
  return null
}

function locateEnd(spans: NodeStart[], pos: number): { node: Text; offset: number } | null {
  for (const { node, start } of spans) {
    if (pos <= start + node.data.length) return { node, offset: pos - start }
  }
  return null
}

function createRange(spans: NodeStart[], start: number, end: number): Range | null {
  const from = locateStart(spans, start)
  const to = locateEnd(spans, end)
  if (!from || !to) return null
  const range = document.createRange()
  try {
    range.setStart(from.node, from.offset)
    range.setEnd(to.node, to.offset)
  } catch {
    return null
  }
  return range.collapsed ? null : range
}

/** 이 쪽 텍스트 레이어에서 query 와 일치하는 부분을 표시한다. active 면 현재 결과 쪽으로 더 진하게 표시한다. */
export function applyFindHighlight(
  pageNumber: number,
  container: HTMLElement,
  query: string,
  active: boolean
): void {
  clearFindHighlight(pageNumber)
  const trimmed = query.trim()
  if (!trimmed) return
  const nodes = textNodesOf(container)
  if (nodes.length === 0) return
  const spans: NodeStart[] = []
  let full = ''
  for (const node of nodes) {
    spans.push({ node, start: full.length })
    full += node.data
  }
  const matches = findMatchSpans(full, trimmed)
  if (matches.length === 0) return
  const highlightApi = getApi()
  if (!highlightApi) return
  const matchRanges: Range[] = []
  const activeRanges: Range[] = []
  for (const match of matches) {
    const range = createRange(spans, match.start, match.end)
    if (!range) continue
    matchRanges.push(range)
    if (active) activeRanges.push(range)
  }
  if (matchRanges.length === 0) return
  for (const range of matchRanges) highlightApi.match.add(range)
  for (const range of activeRanges) highlightApi.active.add(range)
  pageRanges.set(pageNumber, { match: matchRanges, active: activeRanges })
  highlightApi.registry.set(MATCH_NAME, highlightApi.match)
  if (activeRanges.length > 0) highlightApi.registry.set(ACTIVE_NAME, highlightApi.active)
}

/** 이 쪽에 등록한 찾기 표시를 지운다(텍스트 레이어를 다시 그리거나 검색어가 바뀔 때). */
export function clearFindHighlight(pageNumber: number): void {
  const existing = pageRanges.get(pageNumber)
  if (!existing) return
  pageRanges.delete(pageNumber)
  const highlightApi = getApi()
  if (!highlightApi) return
  for (const range of existing.match) highlightApi.match.delete(range)
  for (const range of existing.active) highlightApi.active.delete(range)
}
