import { useContext } from 'react'
import DocBar from '../shell/DocBar'
import { DocActionsContext, StatusArt } from '../shell/DocStatus'
import type { ViewerProps } from './types'

function humanSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** 지원하지 않는 형식이거나 확장자와 실제 내용이 다른 파일의 안내 화면 */
export default function Placeholder({ doc }: ViewerProps) {
  const { openOther } = useContext(DocActionsContext)
  return (
    <>
      <DocBar name={doc.name} ext={doc.ext} format={doc.ext.slice(1).toUpperCase() || '파일'} />
      <div className="doc-status doc-status--error placeholder" role="alert" aria-atomic="true">
        <StatusArt />
        <h2 className="doc-status__title">이 파일은 열 수 없습니다</h2>
        <div className="placeholder__meta">
          <span className="pill">{doc.ext || '확장자 없음'}</span>
          <span>{humanSize(doc.bytes.byteLength)}</span>
        </div>
        <p className="doc-status__text">
          지원하지 않는 형식이거나, 확장자와 실제 내용이 다르거나, 암호가 걸린 문서입니다.
        </p>
        <p className="doc-status__text">
          한글(HWP·HWPX), PDF, Word(DOCX), Excel(XLSX), PowerPoint(PPTX) 파일을 열어 주세요. 구형 DOC·XLS·PPT는 새
          형식으로 저장하면 열 수 있습니다.
        </p>
        <div className="doc-status__actions">
          <button type="button" className="btn btn--primary btn--mid" onClick={openOther}>
            다른 파일 열기
          </button>
        </div>
      </div>
    </>
  )
}
