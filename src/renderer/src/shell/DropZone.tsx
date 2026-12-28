import { useEffect, useRef, useState, type ReactNode } from 'react'
import { extOf } from '../lib/magic'
import { createLogger } from '../lib/logger'
import { REGISTRY } from '../viewers/registry'
import { MAX_DOC_BYTES, type OpenFailure } from '../../../preload/api'
import { describeOpenFailure, PREVIEW_OFF_EXT } from '../../../shared/openFailure'
import { checkZipDocument, ZIP_EXT } from '../../../shared/zipGuard'
import type { DocInput } from '../viewers/types'
import Icon from './Icon'

const log = createLogger('dropzone')

export type LocalOpenResult = { doc: DocInput } | { failure: OpenFailure } | { notice: string }

interface Props {
  /** 경로 없는 파일 열기를 시작한다. 돌려받은 함수로 결과를 한 번 알린다. */
  onLocalOpen: () => (result: LocalOpenResult) => void
  /** 여러 파일을 놓았을 때의 안내. 한 파일이면 null. 문서가 뜬 뒤에 보여야 하므로 바로 띄우지 않는다 */
  onExtraFiles: (text: string | null) => void
  children: ReactNode
}

const SUPPORTED_EXTS = new Set(REGISTRY.flatMap((v) => v.extensions))
const FORMAT_BADGES = REGISTRY.flatMap((v) => v.extensions).map((e) =>
  e.replace('.', '').toUpperCase()
)
const MAX_MB = Math.floor(MAX_DOC_BYTES / 1024 / 1024)

/** 드래그 데이터에 "파일"이 들어있는지 (텍스트/이미지 내부 드래그는 false) */
function hasFiles(e: DragEvent): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes('Files')
}

/**
 * 창 전체 파일 드래그&드롭 (window + 캡처 단계).
 * - dragstart 차단: 문서 내용(텍스트/이미지)을 드래그로 "이동"하려는 동작을 막아
 *   텍스트 선택을 방해하지 않고 파일드롭 오버레이가 잘못 뜨지 않게 한다(핵심).
 * - 오버레이 표시는 depth 카운팅 대신 ①dragleave(relatedTarget=null=창 밖) 즉시 숨김
 *   + ②dragover 침묵 감지 타이머(스펙상 커서가 창 안에 있는 동안 ~350ms 간격 재발화)의
 *   2중 구조 — enter/leave 짝이 어긋나도 오버레이가 눌어붙지 않는다.
 * - 드롭 파일은 preload(webUtils.getPathForFile)를 통해 메인 프로세스의 단일 열기
 *   경로로 위임 → 다이얼로그·파일연결과 동일하게 검증되고 최근 목록에도 남는다.
 *   경로가 없는 File(압축파일/메일 첨부에서 드래그)과 미지원 확장자(안내 카드 표시용)만
 *   렌더러에서 직접 읽되 크기 상한과 ZIP 구조 검사를 메인과 똑같이 적용한다.
 * - 관리자 권한 실행 시 Windows(UIPI)가 일반 탐색기→앱 드래그를 차단(앱 외적 제약).
 */
export default function DropZone({ onLocalOpen, onExtraFiles, children }: Props) {
  // 0 = 드래그 없음, n = 드래그 중인 파일 개수 (오버레이 힌트에 사용)
  const [dragCount, setDragCount] = useState(0)
  const idleTimer = useRef<number | undefined>(undefined)

  useEffect(() => {
    const hide = (): void => {
      if (idleTimer.current) clearTimeout(idleTimer.current)
      setDragCount(0)
    }

    // 내부 콘텐츠 드래그 금지 (텍스트 선택 보호 + 오버레이 오작동 방지)
    const onDragStart = (e: DragEvent): void => e.preventDefault()

    const onDragOver = (e: DragEvent): void => {
      if (!hasFiles(e)) return
      e.preventDefault()
      setDragCount(Math.max(1, e.dataTransfer?.items.length ?? 1))
      // dragover 가 멎으면(창 밖 이탈·ESC 취소 등 leave 유실 케이스) 자동 숨김
      if (idleTimer.current) clearTimeout(idleTimer.current)
      idleTimer.current = window.setTimeout(() => setDragCount(0), 900)
    }

    const onDragLeave = (e: DragEvent): void => {
      // relatedTarget 이 null 이면 창 밖으로 나간 것 — 즉시 숨김 (요소 간 이동은 무시)
      if (e.relatedTarget === null) hide()
    }

    const onDrop = (e: DragEvent): void => {
      if (!hasFiles(e)) return
      e.preventDefault()
      hide()

      const files = e.dataTransfer?.files
      if (!files || files.length === 0) return
      const file = files[0]
      onExtraFiles(files.length > 1 ? `파일 ${files.length}개 중 첫 번째(${file.name})만 엽니다.` : null)

      // 1) 지원 포맷 + 실경로 → 메인 프로세스 단일 열기 경로 (검증 + 최근 목록)
      const ext = extOf(file.name)
      const previewOff = ext === PREVIEW_OFF_EXT
      if ((SUPPORTED_EXTS.has(ext) || previewOff) && window.api.openDroppedFile(file)) return

      // 2) 경로 없는 File 또는 미지원 확장자는 renderer bounded fallback이 최신 열기 의도다.
      // App 이 이전 열기를 무효화하고, 닫거나 다른 파일을 열면 이 결과를 버린다.
      const finish = onLocalOpen()
      if (previewOff) {
        finish({ failure: { name: file.name, code: 'preview-off', detail: '' } })
        return
      }
      if (file.size > MAX_DOC_BYTES) {
        finish({ notice: `파일이 너무 커서 열지 않았습니다. 최대 ${MAX_MB}MB까지 열 수 있습니다.` })
        return
      }
      file.arrayBuffer().then(
        async (bytes) => {
          try {
            if (bytes.byteLength === 0) throw new Error('빈 파일입니다.')
            if (ZIP_EXT.has(ext)) await checkZipDocument(bytes)
          } catch (err: unknown) {
            finish({ failure: { name: file.name, ...describeOpenFailure(err) } })
            return
          }
          finish({ doc: { name: file.name, ext, bytes } })
        },
        (err: unknown) => {
          log.error('드롭 파일 읽기 실패:', err)
          finish({ notice: '파일을 읽지 못했습니다. 폴더에 저장한 뒤 다시 끌어다 놓아 주세요.' })
        }
      )
    }

    const opts: AddEventListenerOptions = { capture: true }
    window.addEventListener('dragstart', onDragStart, opts)
    window.addEventListener('dragover', onDragOver, opts)
    window.addEventListener('dragleave', onDragLeave, opts)
    window.addEventListener('drop', onDrop, opts)
    return () => {
      window.removeEventListener('dragstart', onDragStart, opts)
      window.removeEventListener('dragover', onDragOver, opts)
      window.removeEventListener('dragleave', onDragLeave, opts)
      window.removeEventListener('drop', onDrop, opts)
      if (idleTimer.current) clearTimeout(idleTimer.current)
    }
  }, [onLocalOpen, onExtraFiles])

  return (
    <div className="dropzone">
      {children}
      {dragCount > 0 && (
        <div className="dropzone__overlay" role="status" aria-live="polite">
          <div className="dropzone__card">
            <Icon name="save" size={36} />
            <div className="dropzone__hint">여기에 놓아서 열기</div>
            {dragCount > 1 && (
              <div className="dropzone__sub">파일 {dragCount}개 중 첫 번째만 열립니다</div>
            )}
            <div className="dropzone__formats" aria-hidden="true">
              {FORMAT_BADGES.map((f) => (
                <span key={f} className="pill">
                  {f}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
