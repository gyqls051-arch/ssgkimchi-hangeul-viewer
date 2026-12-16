import type { UpdateSnapshot } from '../../../preload/api'
import Icon from './Icon'

interface Props {
  snapshot: UpdateSnapshot
  /** 같은 내용을 보여 주는 업데이트 창이 떠 있는 동안 숨긴다. 닫으면 누른 단추로 초점이 돌아온다 */
  hidden: boolean
  onDetails: () => void
  onSnooze: () => void
  onSkip: () => void
  /** 이번에 켠 동안만 닫는다 */
  onDismiss: () => void
}

/** 새 버전이 있다는 한 줄 알림. 문서를 덮지 않고 도구 모음 아래에 자리를 잡는다. */
export default function UpdateNotice({ snapshot, hidden, onDetails, onSnooze, onSkip, onDismiss }: Props) {
  return (
    <section className="update-notice" aria-label="새 버전 알림" hidden={hidden}>
      <div className="update-notice__card">
      <p className="update-notice__text" role="status">
        새 버전 <strong>{snapshot.availableVersion}</strong>이 나왔습니다.
      </p>
      <button type="button" className="btn btn--primary" onClick={onDetails}>
        변경 내용 보기
      </button>
      <button type="button" className="textbtn" onClick={onSnooze}>
        7일 동안 안 보기
      </button>
      <button type="button" className="textbtn" onClick={onSkip}>
        이 버전 건너뛰기
      </button>
      <button
        type="button"
        className="iconbtn iconbtn--plain"
        aria-label="알림 닫기"
        title="알림 닫기"
        onClick={onDismiss}
      >
        <Icon name="close" size={16} />
      </button>
      </div>
    </section>
  )
}
