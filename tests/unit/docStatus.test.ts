import { expect, it } from 'vitest'
import { technicalDetail } from '../../src/renderer/src/shell/DocStatus'

it('기술 정보는 로컬 경로를 가리고 300자로 자른다', () => {
  expect(technicalDetail(new Error('fail at C:\\Users\\someone\\a.xlsx\n line 3'))).toBe(
    'fail at (로컬 경로) line 3'
  )
  expect(technicalDetail('file:///C:/Users/someone/a.js:1 x')).toBe('(로컬 경로)')
  expect(technicalDetail('가'.repeat(5_000))).toHaveLength(301)
  expect(technicalDetail(undefined)).toBe('')
})

it.each([
  ['공백', String.raw`open C:\Users\홍 길동\기밀 보고서.xlsx`, 'open (로컬 경로)'],
  ['큰따옴표', String.raw`open "C:\Users\홍 길동\기밀 보고서.xlsx" failed`, 'open "(로컬 경로)" failed'],
  ['작은따옴표', String.raw`ENOENT, open 'C:\Users\홍 길동\기밀.xlsx'`, "ENOENT, open '(로컬 경로)'"],
  ['이름 안의 작은따옴표', String.raw`open 'C:\홍's 폴더\기밀 1.xlsx' failed`, "open '(로컬 경로)' failed"],
  ['닫히지 않은 따옴표', String.raw`open "C:\홍 길동\기밀.xlsx`, 'open "(로컬 경로)'],
  ['슬래시', 'open D:/홍 길동/기밀 보고서.xlsx', 'open (로컬 경로)'],
  ['UNC', String.raw`open \\기밀서버\공유 폴더\홍 길동\a.xlsx`, 'open (로컬 경로)'],
  ['따옴표 UNC', String.raw`open "\\기밀서버\공유 폴더\a.xlsx" failed`, 'open "(로컬 경로)" failed'],
  ['긴 경로 접두어', String.raw`open \\?\UNC\기밀서버\공유\a b.xlsx`, 'open (로컬 경로)'],
  ['JSON 으로 이스케이프된 UNC', String.raw`{"path":"\\\\기밀서버\\공유\\a b.xlsx"}`, '{"path":"(로컬 경로)"}'],
  ['파일 URL UNC', 'open file://기밀서버/공유/a b.xlsx', 'open (로컬 경로)'],
  ['슬래시 UNC', 'open //기밀서버/공유/a b.xlsx', 'open (로컬 경로)']
])('%s 경로의 일부도 남기지 않는다', (_name, message, expected) => {
  expect(technicalDetail(message)).toBe(expected)
})

it('다음 줄의 설명과 웹 주소는 남긴다', () => {
  expect(technicalDetail('C:\\홍 길동\\a.xlsx\nBad zip')).toBe('(로컬 경로) Bad zip')
  expect(technicalDetail('see https://example.com/a b')).toBe('see https://example.com/a b')
})
