import { describe, expect, it } from 'vitest'
import { parseReleaseNotes } from '../../src/renderer/src/lib/releaseNotes'

describe('배포 글 나누기', () => {
  it('제목·목록·굵은 글씨·링크 이름을 기호 없이 나눈다', () => {
    expect(
      parseReleaseNotes('## 바뀐 점 ##\n- **속도** 개선\n  * `설정` 창\n2. [안내](https://example.com "글") 보기\n\n첫 줄\n둘째 줄')
    ).toEqual([
      { kind: 'heading', pieces: [{ text: '바뀐 점' }] },
      {
        kind: 'list',
        items: [
          { pieces: [{ text: '속도', strong: true }, { text: ' 개선' }], depth: 0, mark: '•' },
          { pieces: [{ text: '설정 창' }], depth: 1, mark: '•' },
          { pieces: [{ text: '안내 보기' }], depth: 0, mark: '2.' }
        ]
      },
      { kind: 'text', pieces: [{ text: '첫 줄\n둘째 줄' }] }
    ])
  })

  it('기호처럼 보이는 보통 글은 바꾸지 않는다', () => {
    for (const line of ['3 * 4 * 5', 'snake__case__name', '#1 문제', '-5도', '**열기만', '<b>글자</b>', '2026.12 배포']) {
      expect(parseReleaseNotes(line)).toEqual([{ kind: 'text', pieces: [{ text: line }] }])
    }
  })

  it('글이 잘린 자리에 기호나 주소 조각을 남기지 않는다', () => {
    expect(parseReleaseNotes('자세한 [안내](https://exam…')).toEqual([{ kind: 'text', pieces: [{ text: '자세한 안내…' }] }])
    expect(parseReleaseNotes('- **굵은 글…')).toEqual([
      { kind: 'list', items: [{ pieces: [{ text: '굵은 글…' }], depth: 0, mark: '•' }] }
    ])
  })

  it('이상하게 긴 글도 바로 끝난다', () => {
    const started = performance.now()
    for (const odd of ['*', '[', '_', '`', '[a](', '**a', ' #']) parseReleaseNotes(odd.repeat(1_000))
    expect(performance.now() - started).toBeLessThan(500)
  })
})
