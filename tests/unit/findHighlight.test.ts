import { describe, expect, it } from 'vitest'
import { findMatchSpans, locateMatches } from '../../src/renderer/src/viewers/pdf/findHighlight'
import { openFailureProblem } from '../../src/renderer/src/shell/openFailureProblem'

describe('PDF 찾기 일치 범위', () => {
  it('대소문자를 가리지 않고 모든 일치 위치를 찾는다', () => {
    expect(findMatchSpans('Page Two search target', 'page')).toEqual([{ start: 0, end: 4 }])
    expect(findMatchSpans('page Page PAGE', 'Page')).toEqual([
      { start: 0, end: 4 },
      { start: 5, end: 9 },
      { start: 10, end: 14 }
    ])
  })

  it('한글과 빈 검색어를 처리한다', () => {
    expect(findMatchSpans('한글 문서 한글', '한글')).toEqual([
      { start: 0, end: 2 },
      { start: 6, end: 8 }
    ])
    expect(findMatchSpans('abc', '')).toEqual([])
    expect(findMatchSpans('abc', 'zz')).toEqual([])
  })

  it('조각 경계를 넘는 검색어를 조각별 위치로 바꾼다', () => {
    // 검색 인덱스(search.ts)와 같은 규칙으로 조각을 이어 찾는다.
    expect(locateMatches(['싹싹', '뷰어'], '싹싹 뷰어')).toEqual([
      { start: { index: 0, offset: 0 }, end: { index: 1, offset: 2 } }
    ])
    expect(locateMatches(['foo', 'bar'], 'o b')).toEqual([
      { start: { index: 0, offset: 2 }, end: { index: 1, offset: 1 } }
    ])
    expect(locateMatches(['foo', 'bar', 'baz'], 'bar baz')).toEqual([
      { start: { index: 1, offset: 0 }, end: { index: 2, offset: 3 } }
    ])
  })

  it('글꼴이 바뀌어 나뉜 한글과 숫자를 붙여 쓴 검색어로 찾는다', () => {
    expect(locateMatches(['계약 제', '3', '조 (목적)'], '제3조')).toEqual([
      { start: { index: 0, offset: 3 }, end: { index: 2, offset: 1 } }
    ])
    expect(locateMatches(['2026', '년'], '2026년')).toEqual([
      { start: { index: 0, offset: 0 }, end: { index: 1, offset: 1 } }
    ])
    expect(locateMatches(['싹싹', ' ', '뷰어'], '싹싹 뷰어')).toEqual([
      { start: { index: 0, offset: 0 }, end: { index: 2, offset: 2 } }
    ])
  })

  it('실제 띄어쓰기와 나뉜 숫자는 붙여 찾지 않는다', () => {
    expect(locateMatches(['사람이', ' ', '사는'], '이사')).toEqual([])
    expect(locateMatches(['10', '20'], '1020')).toEqual([])
    expect(locateMatches(['a+b (1)'], '+B (1)')).toEqual([
      { start: { index: 0, offset: 1 }, end: { index: 0, offset: 7 } }
    ])
  })

  it('한 조각 안의 일치와 없는 일치는 그대로 처리한다', () => {
    expect(locateMatches(['abc def', 'ghi'], 'DEF')).toEqual([
      { start: { index: 0, offset: 4 }, end: { index: 0, offset: 7 } }
    ])
    expect(locateMatches(['foo', 'bar'], 'foobar')).toEqual([])
    expect(locateMatches(['foo', 'bar'], '')).toEqual([])
  })
})

describe('열기 실패 화면 문구', () => {
  it('지원하지 않는 형식에는 다시 시도 단추를 주지 않는다', () => {
    const problem = openFailureProblem({ name: '메모.txt', code: 'unsupported', detail: '', seq: 1 })
    expect(problem.retry).toBe(false)
  })

  it('손상·없는 파일은 다시 시도할 수 있다', () => {
    expect(openFailureProblem({ name: 'a.pdf', code: 'damaged', detail: '', seq: 1 }).retry).toBe(true)
    expect(openFailureProblem({ name: 'a.pdf', code: 'missing', detail: '', seq: 1 }).retry).toBe(true)
  })

  it('구형 PPT 안내는 제목의 내용을 되풀이하지 않는다', () => {
    const problem = openFailureProblem({ name: '발표.ppt', code: 'preview-off', detail: '', seq: 1 })
    expect(problem.title).toBe('구형 PowerPoint(PPT) 미리보기는 지원하지 않습니다')
    expect(problem.cause).not.toContain('지원하지 않습니다')
    expect(problem.cause).not.toContain('구형 PowerPoint')
    expect(problem.fix).toContain('PPTX')
  })
})
