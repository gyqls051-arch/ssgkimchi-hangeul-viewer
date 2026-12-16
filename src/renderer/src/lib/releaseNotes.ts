/**
 * 배포 글(Markdown)을 화면에 그릴 조각으로 나눈다.
 * 바깥에서 오는 글이므로 HTML 을 만들지 않는다. 결과는 모두 글자이고, 링크도 주소 없이 이름만 남긴다.
 */
export interface NotePiece {
  text: string
  strong?: true
}
export type NoteBlock =
  | { kind: 'heading' | 'text'; pieces: NotePiece[] }
  | { kind: 'list'; items: Array<{ pieces: NotePiece[]; depth: number; mark: string }> }

/** 굵은 글씨만 나누고 링크·그림·코드·기울임 기호는 벗긴다. 짝이 맞지 않는 기호는 그대로 둔다. */
function inline(source: string): NotePiece[] {
  const plain = source
    .replace(/!?\[([^[\]]*)\]\([^()\s]*(?:\s+"[^"]*")?\)/gu, '$1')
    .replace(/`([^`]+)`/gu, '$1')
    // 긴 글은 메인이 잘라 … 를 붙인다. 잘린 자리의 짝 없는 기호도 벗긴다
    .replace(/!?\[([^[\]]*)\]\([^()\s]*…$/u, '$1…')
    .replace(/\*\*([^*]+…)$/u, '$1')
  return plain
    .split(/(\*\*[^*]+\*\*|(?<![\p{L}\p{N}_])__[^_]+__(?![\p{L}\p{N}_]))/u)
    .map((part, index): NotePiece => {
      // split 은 괄호로 잡은 조각(굵은 글씨)을 홀수 자리에 둔다
      if (index % 2 === 1) return { text: part.slice(2, -2), strong: true }
      return { text: part.replace(/(?<![*\p{L}\p{N}])\*([^*\s](?:[^*]*[^*\s])?)\*(?![*\p{L}\p{N}])/gu, '$1') }
    })
    .filter(({ text }) => text !== '')
}

export function parseReleaseNotes(source: string): NoteBlock[] {
  const blocks: NoteBlock[] = []
  let paragraph: string[] = []
  const flush = (): void => {
    if (paragraph.length > 0) blocks.push({ kind: 'text', pieces: inline(paragraph.join('\n')) })
    paragraph = []
  }
  for (const line of source.split('\n')) {
    const heading = /^ {0,3}#{1,6}\s+(\S.*)$/u.exec(line)
    const item = /^(\s*)(?:[-*+]|(\d{1,3})[.)])\s+(\S.*)$/u.exec(line)
    if (/^\s*$/u.test(line) || /^ {0,3}(?:```|~~~|([-*_])(?:\s*\1){2,}\s*$)/u.test(line)) {
      flush() // 빈 줄, 코드 묶음의 경계, 가로줄
    } else if (heading) {
      flush()
      blocks.push({ kind: 'heading', pieces: inline(heading[1].replace(/\s+#+\s*$/u, '')) })
    } else if (item) {
      flush()
      const entry = {
        pieces: inline(item[3].replace(/^\[[ xX]\]\s+/u, '')),
        depth: Math.min(2, Math.floor(item[1].replaceAll('\t', '  ').length / 2)),
        mark: item[2] ? `${item[2]}.` : '•'
      }
      const last = blocks.at(-1)
      if (last?.kind === 'list') last.items.push(entry)
      else blocks.push({ kind: 'list', items: [entry] })
    } else {
      paragraph.push(line.trim().replace(/^>\s?/u, ''))
    }
  }
  flush()
  return blocks
}
