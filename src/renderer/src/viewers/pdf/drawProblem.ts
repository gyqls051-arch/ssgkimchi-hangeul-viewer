/** 쪽을 그린 뒤 알 수 있는 실패. page = 쪽을 끝까지 못 그림, image = 그림을 하나 이상 못 그림 */
export type DrawProblem = 'page' | 'image'

/**
 * 다 그린 쪽에서 풀지 못한 그림이 있는지 본다.
 * PDF.js 는 그림을 풀지 못해도 render() 를 성공으로 끝내고, 그 그림 자리에 null 만 남긴다(page.objs).
 * 1비트 마스크 그림과 작은 인라인 그림의 실패는 남지 않고, 여러 쪽이 함께 쓰는 그림의 실패는 처음 그린 쪽에만 남는다.
 */
export function hasMissingImage(objs: Iterable<readonly unknown[]>): boolean {
  for (const [, data] of objs) if (data === null) return true
  return false
}

export function drawProblemText(problem: DrawProblem, pageNumber: number): string {
  return problem === 'page'
    ? `${pageNumber}쪽을 제대로 표시하지 못했습니다.`
    : `${pageNumber}쪽에 표시하지 못한 그림이 있습니다.`
}
