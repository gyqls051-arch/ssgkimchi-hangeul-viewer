/** 문서 양옆에 남기는 자리의 합 */
const SIDE_SPACE = 48
/** 아주 큰 창에서 글줄이 너무 길어지지 않게 하는 쪽 너비의 한도. A4 한글 문서로 약 151% 다. */
export const MAX_FIT_WIDTH = 1200

/** 너비 맞춤 배율. 처음 여는 문서도 이 배율로 보인다. */
export function fitWidthScale(available: number, pageWidth: number, min: number, max: number): number {
  const width = Math.min(available - SIDE_SPACE, MAX_FIT_WIDTH)
  return Math.min(max, Math.max(min, width / pageWidth))
}
