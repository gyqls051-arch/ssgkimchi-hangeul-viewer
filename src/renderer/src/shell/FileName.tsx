/** 확장자와 함께 끝에 남길 글자 수 */
const TAIL_STEM = 4
const MAX_EXT = 6

/** 자리가 모자라면 가운데를 줄여 확장자를 남기는 파일 이름. 전체 이름은 감싸는 요소의 title 이 맡는다. */
export default function FileName({ name, className = '' }: { name: string; className?: string }) {
  const letters = Array.from(name)
  const dot = letters.lastIndexOf('.')
  const ext = dot > 0 && letters.length - dot <= MAX_EXT ? letters.length - dot : 0
  const cut = Math.max(0, letters.length - ext - TAIL_STEM)
  return (
    <span className={`filename ${className}`}>
      <span className="filename__head">{letters.slice(0, cut).join('')}</span>
      <span className="filename__tail">{letters.slice(cut).join('')}</span>
    </span>
  )
}
