import type { ReactNode } from 'react'
import FileName from './FileName'

/** 문서 형식 이름표. 색은 형식마다 정해져 있다. */
export function FormatPill({ ext, label }: { ext: string; label: string }) {
  return <span className={`pill pill--${ext.replace('.', '').toLowerCase()}`}>{label}</span>
}

interface Props {
  name: string
  ext: string
  /** 이름표에 적을 형식 */
  format: string
  /** 도구가 있을 때의 이름. 없으면 문서 이름만 있는 줄이다 */
  toolsLabel?: string
  children?: ReactNode
}

/** 제목줄 바로 아래 한 줄: 문서 이름과 보기 도구 */
export default function DocBar({ name, ext, format, toolsLabel, children }: Props) {
  return (
    <div className="docbar" role={toolsLabel ? 'toolbar' : undefined} aria-label={toolsLabel}>
      <div className="docbar__file" title={name}>
        <FormatPill ext={ext} label={format} />
        <FileName name={name} className="toolbar__filename" />
      </div>
      {children}
    </div>
  )
}
