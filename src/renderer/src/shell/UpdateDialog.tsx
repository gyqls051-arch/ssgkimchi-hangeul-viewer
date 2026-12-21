import { useCallback, useEffect, useRef, useState } from 'react'
import { RELEASES_URL, type UpdateErrorCode, type UpdateSnapshot } from '../../../preload/api'
import Icon from './Icon'
import Modal from './Modal'
import ReleaseNotes from './ReleaseNotes'

const ERROR_MESSAGES: Record<UpdateErrorCode, string> = {
  network:
    '배포 서버에 연결하지 못했습니다. 인터넷 연결이나 방화벽을 확인한 뒤 다시 시도해 주세요.',
  signature: '업데이트 서명을 확인할 수 없어 다운로드를 차단했습니다.',
  metadata: '배포 정보를 확인할 수 없어 진행하지 않았습니다. 공식 배포 페이지에서 직접 확인해 주세요.',
  policy: '안정 버전 업데이트 정책에 맞지 않아 적용을 차단했습니다.',
  configuration: '업데이트 보안 설정을 확인할 수 없어 요청을 차단했습니다.',
  install: '지난 업데이트 설치를 마치지 못했어요. 받아 둔 설치 파일로 다시 설치할 수 있어요.',
  blocked:
    '기존 설치 폴더의 파일을 보호하기 위해 자동 업데이트를 멈췄어요. 설치 폴더의 파일을 먼저 다른 위치에 복사한 뒤 공식 배포 페이지에서 새로 설치해 주세요.',
  disk: '저장 공간이 부족해 업데이트를 시작하지 않았어요. 공간을 비운 뒤 다시 시도해 주세요.',
  internal: '업데이트를 처리하지 못했습니다. 공식 배포 페이지에서 직접 받아 주세요.'
}

interface Props {
  open: boolean
  snapshot: UpdateSnapshot
  onClose: () => void
}

/** 다시 확인할 수 있을 때까지 남은 초. 바로 할 수 있으면 0. */
function waitSeconds(snapshot: UpdateSnapshot, now: number): number {
  return snapshot.retryAt ? Math.max(0, Math.ceil((snapshot.retryAt - now) / 1000)) : 0
}

/** 저장 공간이 모자라면 어느 드라이브에 얼마가 더 필요한지, 설치를 마치지 못했는데 받아 둔 파일이 없으면 새로 받으라고 알린다. */
function errorMessage(snapshot: UpdateSnapshot): string {
  const code = snapshot.errorCode ?? 'internal'
  if (code === 'disk' && snapshot.shortage) {
    const megabytes = Math.max(10, Math.ceil(snapshot.shortage.bytes / (10 * 1024 * 1024)) * 10)
    const amount = megabytes >= 1024 ? `${(megabytes / 1024).toFixed(1)}GB` : `${megabytes}MB`
    return `저장 공간이 부족해 업데이트를 시작하지 않았어요. ${snapshot.shortage.drive} 드라이브에 약 ${amount} 더 필요해요. 공간을 비운 뒤 다시 시도해 주세요.`
  }
  if (code === 'install' && !snapshot.canReinstall) {
    return '지난 업데이트 설치를 마치지 못했어요. 공식 배포 페이지에서 설치 파일을 받아 다시 설치해 주세요.'
  }
  return ERROR_MESSAGES[code]
}

function statusText(snapshot: UpdateSnapshot, now: number): string {
  switch (snapshot.phase) {
    case 'idle':
      if (snapshot.updatedTo) return `업데이트했어요. 지금 ${snapshot.updatedTo} 버전이에요.`
      return '지금 확인을 누르면 공식 배포 페이지의 최신 버전과 비교합니다.'
    case 'checking':
      return '최신 버전을 확인하고 있습니다…'
    case 'no-update':
      return `현재 ${snapshot.currentVersion} 버전이 최신입니다.`
    case 'available':
      return snapshot.delivery === 'manual'
        ? `새 버전 ${snapshot.availableVersion ?? ''} 설치 파일을 공식 배포 페이지에서 받아 주세요.`
        : `${snapshot.availableVersion ?? '새'} 버전으로 앱 안에서 업데이트할 수 있어요.`
    case 'downloading':
      return snapshot.cancelRequested
        ? '다운로드를 취소하고 있습니다…'
        : `업데이트를 다운로드하고 있습니다. ${Math.round(snapshot.progressPercent ?? 0)}%`
    case 'downloaded':
      return `${snapshot.availableVersion ?? '새'} 버전 다운로드가 완료되었습니다. 설치는 재시작 후 진행됩니다.`
    case 'installing':
      return '앱을 종료하고 업데이트 설치를 시작합니다…'
    case 'error': {
      const message = errorMessage(snapshot)
      const seconds = waitSeconds(snapshot, now)
      return seconds > 0 ? `${message} 약 ${seconds}초 후 다시 확인할 수 있습니다.` : message
    }
  }
}

export default function UpdateDialog({ open, snapshot, onClose }: Props) {
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const [now, setNow] = useState(() => Date.now())
  const [saveFailed, setSaveFailed] = useState(false)

  useEffect(() => {
    if (!open) return
    setNow(Date.now())
    const retryAt = snapshot.retryAt
    if (!retryAt) return
    const timer = window.setInterval(() => {
      setNow(Date.now())
      if (Date.now() >= retryAt) window.clearInterval(timer)
    }, 1_000)
    return () => window.clearInterval(timer)
  }, [open, snapshot.retryAt])

  const manual = snapshot.delivery === 'manual'
  const busy = snapshot.phase === 'installing'
  const failed = snapshot.phase === 'error'
  const wait = waitSeconds(snapshot, now)

  const run = useCallback((action: () => Promise<UpdateSnapshot | null>) => {
    void action().catch(() => {
      // main이 정제된 error snapshot을 별도 이벤트로 보낸다. raw IPC 오류는 UI에 표시하지 않는다.
    })
  }, [])

  const savePrefs = useCallback((save: () => Promise<UpdateSnapshot | null>) => {
    setSaveFailed(false)
    save().catch(() => setSaveFailed(true))
  }, [])

  const { autoCheck, snoozeUntil, skippedVersion } = snapshot.prefs
  const snoozed = snoozeUntil !== null && snoozeUntil > now
  const available = snapshot.phase === 'available'

  const checkable = ['idle', 'checking', 'no-update', 'error'].includes(snapshot.phase)
  const checkLabel =
    snapshot.phase === 'checking' ? '확인 중…' : wait > 0 ? `${wait}초 후 다시 확인` : '지금 확인'

  return (
    <Modal
      open={open}
      title={available ? '새 버전이 나왔어요' : '업데이트'}
      eyebrow="싹싹뷰어"
      locked={busy}
      panelClassName="update-dialog"
      initialFocusRef={closeButtonRef}
      onClose={onClose}
    >
      <div className="update-dialog__row update-dialog__row--spread">
        <span className="update-dialog__version">설치된 버전 {snapshot.currentVersion}</span>
        {checkable && (
          <button
            type="button"
            className="textbtn"
            onClick={() => run(window.api.checkForUpdates)}
            disabled={wait > 0 || snapshot.phase === 'checking'}
          >
            <Icon name="retry" size={18} />
            {checkLabel}
          </button>
        )}
      </div>

      <div
        className={`update-dialog__status${failed ? ' update-dialog__status--error' : ''}`}
        role={failed ? 'alert' : 'status'}
        aria-atomic="true"
      >
        {statusText(snapshot, now)}
      </div>

      {snapshot.releaseNotes && (
        <div
          className="update-dialog__notes"
          role="region"
          aria-label={`${snapshot.availableVersion} 변경 내용`}
          tabIndex={0}
        >
          <h3>{snapshot.availableVersion} 변경 내용</h3>
          <ReleaseNotes source={snapshot.releaseNotes} />
        </div>
      )}
      {available && !snapshot.releaseNotes && (
        <p className="update-dialog__note">변경 내용은 공식 배포 페이지에서 볼 수 있습니다.</p>
      )}

      {snapshot.phase === 'downloading' && (
        <div className="update-dialog__progress">
          <label htmlFor="update-download-progress">다운로드 진행률</label>
          <progress id="update-download-progress" max={100} value={snapshot.progressPercent ?? 0} />
        </div>
      )}

      <div className="update-dialog__row">
        {available && !manual && (
          <button
            type="button"
            className="btn btn--primary btn--mid"
            onClick={() => run(window.api.downloadUpdate)}
          >
            <Icon name="save" />
            지금 업데이트
          </button>
        )}
        {snapshot.phase === 'downloaded' && (
          <button
            type="button"
            className="btn btn--primary btn--mid"
            onClick={() => run(window.api.installUpdate)}
          >
            재시작 후 설치
          </button>
        )}
        {snapshot.phase === 'downloading' && (
          <button
            type="button"
            className="btn btn--mid"
            onClick={() => run(window.api.cancelUpdateDownload)}
            disabled={snapshot.cancelRequested}
          >
            {snapshot.cancelRequested ? '취소 중…' : '다운로드 취소'}
          </button>
        )}
        {failed && snapshot.errorCode === 'install' && snapshot.canReinstall && (
          <button
            type="button"
            className="btn btn--primary btn--mid"
            onClick={() => run(window.api.reinstallUpdate)}
          >
            다시 설치하기
          </button>
        )}
        {(manual || failed) && (
          <button
            type="button"
            className={available ? 'btn btn--primary btn--mid' : 'btn'}
            onClick={() => void window.api.openExternal(RELEASES_URL)}
          >
            {available && <Icon name="save" />}
            공식 배포 페이지 열기
          </button>
        )}
        {available && !snapshot.suppressed && (
          <>
            <button
              type="button"
              className="btn btn--bare"
              onClick={() => savePrefs(window.api.snoozeUpdate)}
            >
              7일 동안 안 보기
            </button>
            <button
              type="button"
              className="btn btn--bare"
              onClick={() => savePrefs(window.api.skipUpdate)}
            >
              이 버전 건너뛰기
            </button>
          </>
        )}
      </div>

      {manual && (
        <p className="update-dialog__note">
          이 설치본에는 코드 서명이 없어 앱 안에서 자동으로 설치하지 않습니다. 새 버전은 공식 배포
          페이지에서 받아 그대로 실행하면 기존 설치 위에 덮어씁니다.
        </p>
      )}

      <div className="update-dialog__prefs">
        <label className="update-dialog__check">
          시작할 때 새 버전 확인
          <input
            type="checkbox"
            role="switch"
            className="switch"
            checked={autoCheck}
            onChange={(event) => {
              const enabled = event.target.checked
              savePrefs(() => window.api.setUpdateAutoCheck(enabled))
            }}
          />
        </label>
        <p className="update-dialog__note">
          켜면 시작할 때 GitHub 배포 정보를 한 번 확인합니다. 끄면 시작할 때 인터넷에 요청하지 않고,
          지금 확인을 누를 때만 확인합니다. 새 버전을 자동으로 설치하지 않습니다.
        </p>
        {(snoozed || skippedVersion) && (
          <div className="update-dialog__row">
            <span>
              {[
                snoozed && `${new Date(snoozeUntil).toLocaleDateString('ko-KR')}까지 알리지 않습니다.`,
                skippedVersion && `${skippedVersion} 버전은 건너뜁니다.`
              ]
                .filter(Boolean)
                .join(' ')}
            </span>
            <button
              type="button"
              className="textbtn"
              onClick={() => savePrefs(window.api.resumeUpdateAlerts)}
            >
              알림 다시 받기
            </button>
          </div>
        )}
        {saveFailed && (
          <p className="update-dialog__note" role="alert">
            설정을 저장하지 못해 이전 상태로 두었습니다. 디스크 여유 공간을 확인한 뒤 다시 눌러 주세요.
          </p>
        )}
      </div>
    </Modal>
  )
}
