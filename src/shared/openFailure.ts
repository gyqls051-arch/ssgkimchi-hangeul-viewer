import type { OpenFailureCode } from '../preload/api'

/** 미리보기를 끈 구형 형식(.ppt). 내용을 읽지 않고 안내와 기본 프로그램으로 열기만 제공한다. */
export const PREVIEW_OFF_EXT = '.ppt'

const RULES: Array<[RegExp, OpenFailureCode]> = [
  [/미리보기를 지원하지 않는/u, 'preview-off'],
  [/암호화/u, 'encrypted'],
  [/빈 파일/u, 'empty'],
  // 압축 해제 크기·항목 수·압축률 한도(압축 폭탄 방어)
  [/압축 해제 크기|안전 한도|허용 범위|Zip64/u, 'unsafe'],
  [/너무 큽니다/u, 'too-large'],
  [/변경|잘리거나/u, 'changed'],
  [/심볼릭|정규 파일/u, 'not-regular'],
  [/지원하지 않는 형식/u, 'unsupported'],
  [/ZIP/u, 'damaged']
]

/** 드라이브·네트워크 폴더가 끊겼을 때 나는 오류 */
const UNREACHABLE = new Set([
  'EIO', 'ENXIO', 'ENODEV', 'UNKNOWN', 'ENETUNREACH', 'ENETDOWN', 'EHOSTUNREACH', 'EHOSTDOWN',
  'ETIMEDOUT', 'ECONNRESET', 'ENOTCONN'
])

/**
 * 파일 읽기·검증 실패를 화면에 보일 원인으로 바꾼다.
 * 운영체제 오류의 원문에는 절대경로가 들어 있어 detail 로 내보내지 않는다.
 */
export function describeOpenFailure(error: unknown): { code: OpenFailureCode; detail: string } {
  const errno = (error as { code?: unknown } | null)?.code
  if (typeof errno === 'string') {
    if (errno === 'ENOENT' || errno === 'ENOTDIR') return { code: 'missing', detail: errno }
    if (['EACCES', 'EPERM', 'EBUSY'].includes(errno)) return { code: 'denied', detail: errno }
    if (UNREACHABLE.has(errno)) return { code: 'unreachable', detail: errno }
    return { code: 'unknown', detail: errno }
  }
  const message = error instanceof Error ? error.message : String(error)
  const code = RULES.find(([pattern]) => pattern.test(message))?.[1] ?? 'unknown'
  return { code, detail: code === 'unknown' || code === 'preview-off' ? '' : message }
}
