import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import DocBar from './shell/DocBar'
import Toolbar from './shell/Toolbar'
import DropZone, { type LocalOpenResult } from './shell/DropZone'
import EmptyState from './shell/EmptyState'
import ErrorBoundary from './shell/ErrorBoundary'
import ExitDialog from './shell/ExitDialog'
import Icon from './shell/Icon'
import InfoDialog from './shell/InfoDialog'
import PromoBanner from './shell/PromoBanner'
import { DocActionsContext, DocError, DocLoading } from './shell/DocStatus'
import { openFailureProblem } from './shell/openFailureProblem'
import UpdateDialog from './shell/UpdateDialog'
import UpdateNotice from './shell/UpdateNotice'
import { resolveViewer } from './viewers/registry'
import type { DocInput, ViewerEntry } from './viewers/types'
import type { OpenFailure, UpdateSnapshot } from '../../preload/api'
import { createLogger } from './lib/logger'
import { extOf } from './lib/magic'
import { commandFromKey, dispatchDocumentZoom } from './lib/documentZoom'

const log = createLogger('app')
const PRINT_DISABLED_MESSAGE =
  '현재 버전은 전체 문서 출력의 정확성을 보장할 수 없어 인쇄 기능을 비활성화했습니다.'

/** 지금 유효한 열기 하나. main 은 메인이 매긴 번호, local 은 경로 없는 드롭 번호. */
type OpenTicket = `main:${number}` | `local:${number}`

/** 열지 못한 문서의 이름 줄. 형식은 확장자로만 안다. */
const barOf = (name: string): { name: string; ext: string; format: string } => {
  const ext = extOf(name)
  return { name, ext, format: ext.slice(1).toUpperCase() || '파일' }
}

export interface Notice {
  kind: 'info' | 'error' | 'success'
  text: string
}

export default function App() {
  const [doc, setDoc] = useState<DocInput | null>(null)
  const [entry, setEntry] = useState<ViewerEntry | null>(null)
  // 읽기 단계에서 거부된 문서. 문서와 동시에 존재하지 않는다.
  const [failure, setFailure] = useState<OpenFailure | null>(null)
  const [opening, setOpening] = useState(false)
  const [notice, setNotice] = useState<(Notice & { id: number }) | null>(null)
  // 여러 파일을 놓았을 때의 안내. 열기 시작이 안내를 지우므로 문서가 뜰 때 보여 준다.
  // 놓은 뒤 처음 시작한 열기의 번호를 달아 두어, 그 사이에 연 다른 문서에는 보이지 않게 한다.
  const extraFilesRef = useRef<{ text: string; ticket: OpenTicket | null } | null>(null)
  const [updateSnapshot, setUpdateSnapshot] = useState<UpdateSnapshot | null>(null)
  const [dialog, setDialog] = useState<'update' | 'info' | null>(null)
  const [updateNoticeClosed, setUpdateNoticeClosed] = useState(false)
  // 취소·닫기는 null, 새 열기는 새 값. 값이 다른 결과는 늦게 온 것이므로 버린다.
  const activeOpenRef = useRef<OpenTicket | null>(null)
  const localOpenRef = useRef(0)
  // main 에 보낸 취소 횟수. 취소를 보내기 전에 출발한 시작 알림을 구분한다.
  const cancelsRef = useRef(0)
  // 열기마다 증가하는 고유 키 — 같은 파일명이라도 뷰어를 새로 마운트해
  // 직전 문서의 리소스 해제(free)와 stale 렌더를 확실히 분리한다.
  const [openId, setOpenId] = useState(0)

  const notify = useCallback((kind: Notice['kind'], text: string) => {
    setNotice((previous) => ({ id: (previous?.id ?? 0) + 1, kind, text }))
  }, [])

  /** 새 열기를 유효한 열기로 삼는다. */
  const startOpen = useCallback((ticket: OpenTicket) => {
    activeOpenRef.current = ticket
    if (extraFilesRef.current) extraFilesRef.current.ticket ??= ticket
    setOpening(true)
    setNotice(null)
  }, [])

  const openDoc = useCallback((d: DocInput) => {
    const extra = extraFilesRef.current
    const isDropped = extra !== null && extra.ticket === activeOpenRef.current
    activeOpenRef.current = null
    setOpening(false)
    setFailure(null)
    // 이전 문서 화면에서 띄운 안내(인쇄 비활성 등)는 새 문서 화면에 남기지 않는다.
    setNotice(null)
    if (isDropped) {
      notify('info', extra.text)
      extraFilesRef.current = null
    }
    const resolved = resolveViewer(d.name, new Uint8Array(d.bytes))
    log.info(`열기: ${d.name} → ${resolved.id}`)
    setDoc(d)
    setEntry(resolved)
    setOpenId((n) => n + 1)
  }, [notify])

  const showFailure = useCallback((next: OpenFailure) => {
    activeOpenRef.current = null
    extraFilesRef.current = null
    setOpening(false)
    setDoc(null)
    setEntry(null)
    setFailure(next)
    setNotice(null)
  }, [])

  const cancelOpening = useCallback(() => {
    activeOpenRef.current = null
    extraFilesRef.current = null
    setOpening(false)
    window.api.cancelPendingOpen(++cancelsRef.current)
  }, [])

  const noteExtraFiles = useCallback((text: string | null) => {
    extraFilesRef.current = text ? { text, ticket: null } : null
  }, [])

  /** 경로 없는 드롭을 새 열기로 등록한다. 돌려준 함수는 이 열기가 아직 유효할 때만 결과를 화면에 반영한다. */
  const beginLocalOpen = useCallback(() => {
    const ticket: OpenTicket = `local:${++localOpenRef.current}`
    startOpen(ticket)
    // pathless File 읽기가 새 사용자 의도이므로, 이전 main descriptor read를 즉시 무효화한다.
    window.api.cancelPendingOpen(++cancelsRef.current)
    return (result: LocalOpenResult) => {
      if (activeOpenRef.current !== ticket) return
      if ('doc' in result) openDoc(result.doc)
      else if ('failure' in result) showFailure(result.failure)
      else {
        activeOpenRef.current = null
        extraFilesRef.current = null
        setOpening(false)
        notify('error', result.notice)
      }
    }
  }, [startOpen, openDoc, showFailure, notify])

  // 다이얼로그·메뉴·파일연결로 열린 파일은 모두 이 단일 채널로 들어온다.
  useEffect(() => {
    const offIntent = window.api.onOpenIntent((seq, cancels) => {
      // 취소·닫기·새 드롭보다 먼저 시작된 열기의 늦은 알림이 최신 선택을 밀어내지 않게 한다.
      if (cancels !== cancelsRef.current) return
      startOpen(`main:${seq}`)
    })
    const offCancelled = window.api.onOpenCancelled((seq) => {
      if (activeOpenRef.current !== `main:${seq}`) return
      activeOpenRef.current = null
      extraFilesRef.current = null
      setOpening(false)
    })
    const offFailed = window.api.onOpenFailed((next) => {
      if (activeOpenRef.current === `main:${next.seq}`) showFailure(next)
    })
    const offFile = window.api.onOpenFile(({ seq, name, ext, bytes, view }) => {
      // 닫았거나 더 최신 열기가 시작된 뒤 늦게 도착한 결과는 표시하지 않는다.
      if (activeOpenRef.current === `main:${seq}`) openDoc({ name, ext, bytes, seq, view })
    })
    // 리스너 부착 완료를 알려 메인이 큐된 파일(파일연결 cold-start 등)을 전송하게 한다.
    window.api.notifyReady()
    return () => {
      offIntent()
      offCancelled()
      offFailed()
      offFile()
    }
  }, [startOpen, openDoc, showFailure])

  // push listener를 먼저 붙인 뒤 snapshot을 조회하고 revision으로 경합을 제거한다.
  useEffect(() => {
    let active = true
    const applySnapshot = (next: UpdateSnapshot): void => {
      if (!active) return
      setUpdateSnapshot((previous) =>
        !previous || next.revision >= previous.revision ? next : previous
      )
    }
    const offState = window.api.onUpdateState(applySnapshot)
    const offShow = window.api.onShowUpdateDialog(() => setDialog('update'))
    const offInfo = window.api.onShowInfoDialog(() => setDialog('info'))
    void window.api
      .getUpdateState()
      .then((snapshot) => {
        if (snapshot) applySnapshot(snapshot)
      })
      .catch((error: unknown) => log.warn('업데이트 상태 조회 실패', error))
    return () => {
      active = false
      offState()
      offShow()
      offInfo()
    }
  }, [])

  // 현재 viewer들은 페이지/표 범위를 가상화하므로 window.print()는 조용히 일부만 출력한다.
  // 완전한 print-mode가 구현되기 전까지 메뉴는 명시적 안내만 하고 fail closed한다.
  useEffect(
    () => window.api.onPrint(() => notify('info', PRINT_DISABLED_MESSAGE)),
    [notify]
  )

  // 본래키·텐키의 Ctrl+확대축소를 Chromium 창 배율이 아니라 문서 배율 명령으로 돌린다.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const command = commandFromKey(event)
      if (!command) return
      event.preventDefault()
      dispatchDocumentZoom(command)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 5_000)
    return () => window.clearTimeout(timer)
  }, [notice])

  // 문서 안의 모든 anchor 기본 동작을 먼저 차단하고, 절대 HTTPS URL만 확인 후 외부 브라우저로 연다.
  useEffect(() => {
    const onAnchorActivation = (event: MouseEvent): void => {
      // DOCX 는 Shadow DOM 안에 있어 event.target 이 바깥 host 로 바뀐다. 실제 누른 요소를 쓴다.
      const [origin] = event.composedPath()
      const target = origin instanceof Element ? origin : null
      const anchor = target?.closest('a')
      if (!anchor) return

      event.preventDefault()
      event.stopPropagation()

      const href = anchor.getAttribute('href') || anchor.getAttribute('xlink:href') || ''
      try {
        const parsed = new URL(href)
        if (parsed.protocol !== 'https:') return
        void window.api.openExternal(parsed.href).catch((error: unknown) => {
          log.warn('외부 링크 요청 실패', error)
        })
      } catch {
        // 상대/손상 URL과 javascript:, file:, data: 등은 기본 탐색 없이 폐기한다.
      }
    }
    document.addEventListener('click', onAnchorActivation, true)
    document.addEventListener('auxclick', onAnchorActivation, true)
    return () => {
      document.removeEventListener('click', onAnchorActivation, true)
      document.removeEventListener('auxclick', onAnchorActivation, true)
    }
  }, [])

  // 텍스트 선택 중 .selecting 토글 (PDF·한글 텍스트레이어 공통)
  // → endOfContent 가 확장돼 빈 여백으로 드래그해도 선택이 윗줄로 튀지 않음
  useEffect(() => {
    const sel = '.textLayer, .hwp-textlayer'
    const onDown = (e: PointerEvent): void => {
      const tl = (e.target as HTMLElement | null)?.closest?.(sel)
      if (tl) tl.classList.add('selecting')
    }
    const onUp = (): void => {
      document
        .querySelectorAll('.textLayer.selecting, .hwp-textlayer.selecting')
        .forEach((el) => el.classList.remove('selecting'))
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('pointerup', onUp)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('pointerup', onUp)
    }
  }, [])

  const handleOpenClick = useCallback(() => {
    void window.api.openFileDialog()
  }, [])

  const handleClose = useCallback(() => {
    // 아직 읽는 중이면(경로 없는 드롭 포함) 그 결과도 버린다
    cancelOpening()
    setFailure(null)
    setDoc(null)
    setEntry(null)
    setNotice(null)
    // 닫기 버튼이 unmount된 뒤 남아 있는 열기 버튼으로 키보드 포커스를 옮긴다.
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('#open-document-button')?.focus())
  }, [cancelOpening])

  const handleRetry = useCallback(() => {
    const seq = doc?.seq ?? failure?.seq
    void (async () => {
      // 메모리에 남은 바이트가 아니라 디스크의 지금 파일을 다시 읽는다.
      if (seq !== undefined && (await window.api.retryOpen(seq))) return
      notify('info', '원본 위치를 알 수 없는 파일입니다. 폴더에 저장한 파일을 다시 선택해 주세요.')
      await window.api.openFileDialog()
    })().catch((error: unknown) => log.warn('다시 열기 실패', error))
  }, [doc, failure, notify])

  const handleDefaultApp = useCallback(() => {
    const seq = failure?.seq
    if (seq === undefined) return
    const failed = (): void =>
      notify(
        'error',
        '기본 프로그램으로 열지 못했습니다. 탐색기에서 파일을 오른쪽 단추로 누르고 연결 프로그램을 골라 주세요.'
      )
    window.api.openInDefaultApp(seq).then((opened) => {
      if (!opened) failed()
    }, failed)
  }, [failure, notify])

  const docActions = useMemo(
    () => ({
      retry: handleRetry,
      openOther: handleOpenClick,
      openInDefaultApp: handleDefaultApp,
      close: handleClose
    }),
    [handleRetry, handleOpenClick, handleDefaultApp, handleClose]
  )

  const openInfoDialog = useCallback(() => setDialog('info'), [])
  const openUpdateDialog = useCallback(() => setDialog('update'), [])
  const closeDialog = useCallback(() => setDialog(null), [])
  const closeUpdateNotice = useCallback(() => setUpdateNoticeClosed(true), [])
  const muteUpdate = useCallback(
    (save: () => Promise<unknown>, done: string) => {
      save().then(
        () => notify('success', done),
        () => notify('error', '설정을 저장하지 못했습니다. 디스크 여유 공간을 확인한 뒤 다시 눌러 주세요.')
      )
    },
    [notify]
  )

  // 선택된 포맷의 뷰어를 코드 스플리팅으로 lazy 로드.
  const Viewer = useMemo(() => (entry ? lazy(entry.load) : null), [entry])
  const newVersion = updateSnapshot?.phase === 'available' && !updateSnapshot.suppressed
  const unfinishedInstall = updateSnapshot?.phase === 'error' && updateSnapshot.errorCode === 'install'
  const atHome = !doc && !failure && !opening

  return (
    <DocActionsContext.Provider value={docActions}>
      <div className="app">
        <Toolbar
          fileName={opening ? undefined : (doc?.name ?? failure?.name)}
          updateAvailable={newVersion}
          onOpen={atHome ? undefined : handleOpenClick}
          onUpdate={openUpdateDialog}
          onClose={doc || failure ? handleClose : undefined}
          zoomable={
            entry?.id === 'pdf' ||
            entry?.id === 'hwp' ||
            entry?.id === 'docx' ||
            entry?.id === 'pptx'
          }
        />
        {updateSnapshot && (newVersion || unfinishedInstall) && !updateNoticeClosed && (
          <UpdateNotice
            snapshot={updateSnapshot}
            hidden={dialog === 'update'}
            onDetails={openUpdateDialog}
            onSnooze={() => muteUpdate(window.api.snoozeUpdate, '새 버전 알림을 7일 동안 보이지 않습니다.')}
            onSkip={() =>
              muteUpdate(
                window.api.skipUpdate,
                `${updateSnapshot.availableVersion} 버전은 더 알리지 않습니다. 다음 버전부터 다시 알려 드립니다.`
              )
            }
            onDismiss={closeUpdateNotice}
          />
        )}
        <DropZone onLocalOpen={beginLocalOpen} onExtraFiles={noteExtraFiles}>
          <main className="stage">
            {atHome && (
              <EmptyState onOpen={handleOpenClick} onInfo={openInfoDialog} onNotice={notify} />
            )}
            {/* 읽는 동안 이전 화면은 그대로 두고 가린다. 열기를 취소하면 보던 위치로 돌아간다. */}
            {opening && (
              <div className="stage__opening">
                <DocLoading text="파일을 읽는 중…" onCancel={cancelOpening} />
              </div>
            )}
            {(doc || failure) && (
              <div className="stage__content" inert={opening}>
                {failure && (
                  <>
                    <DocBar {...barOf(failure.name)} />
                    <DocError problem={openFailureProblem(failure)} />
                  </>
                )}
                {doc && Viewer && (
                  <ErrorBoundary key={openId}>
                    <Suspense fallback={<DocLoading text="문서 보기를 준비하는 중…" />}>
                      <Viewer doc={doc} />
                    </Suspense>
                  </ErrorBoundary>
                )}
              </div>
            )}
          </main>
          {notice && (
            <div
              key={notice.id}
              className={`dropzone__diag dropzone__diag--${notice.kind}`}
              role={notice.kind === 'error' ? 'alert' : 'status'}
              aria-atomic="true"
            >
              <Icon name={notice.kind === 'error' ? 'alert' : notice.kind === 'success' ? 'check' : 'document'} />
              <span>{notice.text}</span>
            </div>
          )}
        </DropZone>
        <PromoBanner />
        {updateSnapshot && (
          <UpdateDialog open={dialog === 'update'} snapshot={updateSnapshot} onClose={closeDialog} />
        )}
        <InfoDialog
          open={dialog === 'info'}
          version={updateSnapshot?.currentVersion}
          onClose={closeDialog}
        />
        <ExitDialog onBeforeOpen={closeDialog} />
      </div>
    </DocActionsContext.Provider>
  )
}
