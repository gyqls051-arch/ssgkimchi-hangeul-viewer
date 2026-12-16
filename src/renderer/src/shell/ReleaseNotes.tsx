import { useMemo } from 'react'
import { parseReleaseNotes, type NotePiece } from '../lib/releaseNotes'

const text = (pieces: NotePiece[]) =>
  pieces.map((piece, index) =>
    piece.strong ? <strong key={index}>{piece.text}</strong> : <span key={index}>{piece.text}</span>
  )

/** 배포 글. 글자만 그리므로 글 안의 HTML 은 실행되지 않고 글자로 보인다. */
export default function ReleaseNotes({ source }: { source: string }) {
  const blocks = useMemo(() => parseReleaseNotes(source), [source])
  return blocks.map((block, index) => {
    if (block.kind === 'list') {
      return (
        <ul key={index} role="list">
          {block.items.map((item, order) => (
            <li key={order} data-depth={item.depth}>
              <span aria-hidden={item.mark === '•'}>{item.mark}</span>
              <div>{text(item.pieces)}</div>
            </li>
          ))}
        </ul>
      )
    }
    const Tag = block.kind === 'heading' ? 'h4' : 'p'
    return <Tag key={index}>{text(block.pieces)}</Tag>
  })
}
