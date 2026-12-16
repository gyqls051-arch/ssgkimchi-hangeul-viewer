import type { DocView } from '../preload/api'

/** 저장했거나 IPC 로 받은 보기 위치를 검사한다. 하나라도 이상하면 null(처음부터 보여 준다). */
export function normalizeDocView(value: unknown): DocView | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { page, offset, scale, fitWidth } = value as Record<string, unknown>
  if (
    !Number.isSafeInteger(page) ||
    (page as number) < 1 ||
    typeof offset !== 'number' ||
    !(offset >= 0 && offset <= 1) ||
    typeof scale !== 'number' ||
    !(scale >= 0.25 && scale <= 5) ||
    typeof fitWidth !== 'boolean'
  ) {
    return null
  }
  return { page: page as number, offset, scale, fitWidth }
}
