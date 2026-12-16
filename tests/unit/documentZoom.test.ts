import { describe, expect, it } from 'vitest'
import { commandFromKey } from '../../src/renderer/src/lib/documentZoom'

const key = (value: string, code = '', extras: Partial<KeyboardEvent> = {}): KeyboardEvent =>
  ({ key: value, code, ctrlKey: true, altKey: false, metaKey: false, ...extras }) as KeyboardEvent

describe('문서 배율 단축키 해석', () => {
  it('본래키와 텐키의 확대·축소·실제 크기를 구분한다', () => {
    expect(commandFromKey(key('=', 'Equal'))).toBe('in')
    expect(commandFromKey(key('+', 'Equal', { shiftKey: true }))).toBe('in')
    expect(commandFromKey(key('+', 'NumpadAdd'))).toBe('in')
    expect(commandFromKey(key('-', 'Minus'))).toBe('out')
    expect(commandFromKey(key('-', 'NumpadSubtract'))).toBe('out')
    expect(commandFromKey(key('0', 'Digit0'))).toBe('reset')
    expect(commandFromKey(key('0', 'Numpad0'))).toBe('reset')
  })

  it('Ctrl/Cmd 가 없거나 Alt 가 함께면 문서 배율 키가 아니다', () => {
    expect(commandFromKey(key('=', 'Equal', { ctrlKey: false }))).toBeNull()
    expect(commandFromKey(key('=', 'Equal', { ctrlKey: false, metaKey: true }))).toBe('in')
    expect(commandFromKey(key('=', 'Equal', { altKey: true }))).toBeNull()
  })
})
