import { describe, expect, it } from 'vitest'
import { findMatchSpans } from '../../src/renderer/src/viewers/pdf/findHighlight'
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
