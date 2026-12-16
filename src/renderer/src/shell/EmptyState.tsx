import { useCallback, useEffect, useState } from 'react'
import type { Notice } from '../App'
import Character from './Character'
import ConfirmDialog from './ConfirmDialog'
import { FormatPill } from './DocBar'
import FileName from './FileName'
import Icon from './Icon'

interface Props {
  onOpen: () => void
  onInfo: () => void
  onNotice: (kind: Notice['kind'], text: string) => void
}

type RecentItem = Awaited<ReturnType<typeof window.api.listRecent>>[number]

const FORMATS = ['HWP · HWPX', 'PDF', 'DOCX', 'XLSX']

const EXT_LABEL: Record<string, string> = {
  '.pdf': 'PDF',
  '.hwp': '한글',
  '.hwpx': '한글',
  '.docx': 'Word',
  '.xlsx': 'Excel',
  '.pptx': 'PowerPoint' // 이전 버전에서 연 항목이 목록에 남아 있을 수 있다
}

/** 문서가 열리지 않았을 때의 첫 화면 (지원 포맷 안내 + 최근 파일) */
export default function EmptyState({ onOpen, onInfo, onNotice }: Props) {
  const [recent, setRecent] = useState<RecentItem[]>([])
  const [confirmingClear, setConfirmingClear] = useState(false)

  const refresh = useCallback(() => {
    void window.api.listRecent().then(setRecent)
  }, [])

  useEffect(() => refresh(), [refresh])

  const remove = useCallback(
    (item: RecentItem) => {
      window.api.removeRecent(item.id).then(refresh, () =>
        onNotice('error', '목록에서 지우지 못했습니다. 디스크 여유 공간을 확인하고 다시 시도해 주세요.')
      )
    },
    [refresh, onNotice]
  )

  const clear = useCallback(() => {
    setConfirmingClear(false)
    window.api.clearRecent().then(
      () => {
        refresh()
        onNotice('success', '최근 연 파일 목록을 비웠습니다.')
      },
      () => onNotice('error', '목록을 비우지 못했습니다. 디스크 여유 공간을 확인하고 다시 시도해 주세요.')
    )
  }, [refresh, onNotice])

  return (
    <div className="empty">
      <div className="empty__hero">
        <Character className="empty__character" />
        <div className="empty__intro">
          <h1 className="empty__title">문서를 열어보세요</h1>
          <p className="empty__sub">파일을 이 창에 끌어다 놓거나 직접 선택하세요.</p>
          <button
            id="open-document-button"
            type="button"
            className="btn btn--primary btn--lg"
            onClick={onOpen}
          >
            <Icon name="folder" />
            파일 열기
          </button>
          <ul className="empty__formats" aria-label="열 수 있는 형식">
            {FORMATS.map((format) => (
              <li key={format}>{format}</li>
            ))}
          </ul>
        </div>
      </div>

      <section className="recent" aria-labelledby="recent-title">
        <div className="recent__head">
          <h2 id="recent-title" className="recent__title">
            최근 연 파일
          </h2>
          {recent.length > 0 && (
            <button
              type="button"
              className="btn btn--bare recent__clear"
              onClick={() => setConfirmingClear(true)}
            >
              <Icon name="bin" />
              목록 비우기
            </button>
          )}
        </div>
        {recent.length === 0 && (
          <p className="recent__none">아직 연 파일이 없습니다. 문서를 열면 여기에 표시됩니다.</p>
        )}
        <ul className="recent__list">
          {recent.map((r) => (
            <li key={r.id} className="recent__row">
              <button
                type="button"
                className="recent__item"
                // 진행·실패는 App 이 열기 번호로 받는다.
                onClick={() => void window.api.openRecent(r.id).catch(refresh)}
                title={r.name}
              >
                <FormatPill
                  ext={r.ext}
                  label={EXT_LABEL[r.ext] ?? r.ext.replace('.', '').toUpperCase()}
                />
                <FileName name={r.name} className="recent__name" />
              </button>
              <button
                type="button"
                className="iconbtn iconbtn--plain"
                aria-label={`${r.name} 목록에서 지우기`}
                title="목록에서 지우기 (파일은 그대로 남습니다)"
                onClick={() => remove(r)}
              >
                <Icon name="close" size={18} />
              </button>
            </li>
          ))}
        </ul>
      </section>

      <button type="button" className="btn btn--bare empty__info" onClick={onInfo}>
        프로그램 정보 · 라이선스
      </button>

      <ConfirmDialog
        open={confirmingClear}
        title="최근 연 파일 목록을 비울까요?"
        description="목록만 지워집니다. 원본 문서는 그대로 남습니다."
        cancelLabel="그대로 두기"
        confirmLabel="목록 비우기"
        onCancel={() => setConfirmingClear(false)}
        onConfirm={clear}
      />
    </div>
  )
}
