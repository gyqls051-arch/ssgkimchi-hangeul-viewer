/**
 * 메인 ↔ 렌더러 사이 계약(IPC) 타입.
 * preload(구현)와 renderer(window.api 타입), main(fileService 반환)이 공유한다.
 * 여기엔 electron import가 없어야 한다 — 렌더러 타입체크에 안전하게 포함되도록.
 */

import type { AppMenuId } from '../shared/appMenu'

/** 문서 크기 상한 (메인 descriptor read + 렌더러 드롭 폴백이 공유) */
export const MAX_DOC_BYTES = 128 * 1024 * 1024

/** 메인 프로세스가 디스크에서 읽어 렌더러로 넘기는 문서 한 건 */
export interface OpenedFile {
  /** 파일 이름 (경로 제외) */
  name: string
  /** 소문자 확장자, 점 포함 (예: ".hwp") */
  ext: string
  /** 원본 바이트 */
  bytes: ArrayBuffer
}

/** 메인이 연 문서. seq 는 열기 요청마다 커지는 번호로, 시작·결과·실패·취소를 잇는다. */
export interface OpenedDocumentMessage extends OpenedFile {
  seq: number
  /** 지난번에 보던 위치와 배율. 기억한 것이 없으면 없다. */
  view?: DocView
}

/** 쪽이 있는 문서(한글·PDF)의 보기 위치 */
export interface DocView {
  /** 화면 맨 위에 걸린 쪽 (1부터) */
  page: number
  /** 그 쪽에서 지나간 비율 (0~1) */
  offset: number
  scale: number
  fitWidth: boolean
}

export type OpenFailureCode =
  | 'missing'
  | 'unreachable'
  | 'denied'
  | 'too-large'
  | 'unsafe'
  | 'encrypted'
  | 'damaged'
  | 'empty'
  | 'changed'
  | 'not-regular'
  | 'unsupported'
  | 'preview-off'
  | 'preview-off-self'
  | 'unknown'

/** 메인 프로세스가 읽기·검증 단계에서 거부한 문서. 절대경로는 포함하지 않는다. */
export interface OpenFailure {
  /** 메인의 열기 번호. 경로 없는 드롭이면 없다. */
  seq?: number
  name: string
  code: OpenFailureCode
  /** 접어 두는 기술 정보 (없으면 빈 문자열) */
  detail: string
}

export type LegalDocumentId = 'license' | 'notices' | 'fonts' | 'ui-font' | 'privacy' | 'sbom'

/** 문서 배율 명령. 창(Chromium) 배율이 아니라 뷰어의 문서 scale 만 바꾼다. */
export type DocumentZoomCommand = 'in' | 'out' | 'reset'

/** 공식 배포 페이지. 서명 전 배포본은 새 버전을 여기서 직접 받는다. */
export const RELEASES_URL =
  'https://github.com/gyqls051-arch/ssgkimchi-hangeul-viewer/releases/latest'

/** PDF 대체 글꼴(Liberation Sans 1.07.4)과 시각·글리프가 맞는 소스 묶음 */
export const FONT_SOURCE_URL =
  'https://github.com/liberationfonts/liberation-1.7-fonts/archive/b72da688058b451a9aef8baf0fc1d4ddc49060e5.tar.gz'

/** 최근 연 파일 항목. 실제 경로 대신 무작위 opaque id만 renderer에 노출한다. */
export interface RecentItem {
  id: string
  name: string
  ext: string
  openedAt: number
}

export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'no-update'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'installing'
  | 'error'

/**
 * auto = 앱 안에서 내려받아 서명을 확인하고 설치한다(서명된 설치본).
 * manual = 최신 버전 번호만 비교하고 설치 파일은 공식 배포 페이지에서 직접 받는다(그 밖의 전부).
 */
export type UpdateDelivery = 'auto' | 'manual'
export type UpdateErrorCode =
  | 'network'
  | 'signature'
  | 'metadata'
  | 'policy'
  | 'configuration'
  | 'install'
  | 'blocked'
  | 'disk'
  | 'internal'

/** 새 버전 알림 설정 (settings.json) */
export interface UpdatePrefs {
  /** 시작할 때 새 버전을 확인한다. 꺼져 있으면 시작할 때 인터넷에 요청하지 않는다. */
  autoCheck: boolean
  /** 이 시각(epoch ms)까지 먼저 알리지 않는다. */
  snoozeUntil: number | null
  /** 이 버전만 먼저 알리지 않는다. 더 새로운 버전은 다시 알린다. */
  skippedVersion: string | null
}

/** renderer-safe 업데이트 상태. URL·다운로드 경로·원본 오류는 포함하지 않는다. */
export interface UpdateSnapshot {
  revision: number
  phase: UpdatePhase
  delivery: UpdateDelivery
  currentVersion: string
  availableVersion?: string
  /** 새 버전의 변경 내용. 태그를 지우고 짧게 자른 글자만 들어 있다. */
  releaseNotes?: string
  prefs: UpdatePrefs
  /** 새 버전을 먼저 알리지 않는 까닭. 알려도 되면 없다. */
  suppressed?: 'skipped' | 'snoozed'
  progressPercent?: number
  cancelRequested?: boolean
  errorCode?: UpdateErrorCode
  retryAt?: number
  /** 저장 공간이 모자라 시작하지 못했다: 드라이브 이름(예: C:)과 더 필요한 바이트. */
  shortage?: { drive: string; bytes: number }
  /** 지난 설치를 끝내지 못했고 받아 둔 설치 파일로 다시 설치할 수 있다. */
  canReinstall?: boolean
  /** 방금 앱 안 업데이트로 이 버전이 됐다(설치 프로그램의 완료 표시와 지금 버전이 같을 때만). */
  updatedTo?: string
}

/** contextBridge로 렌더러에 노출되는 화이트리스트 API (1메서드 = 1동작) */
export interface ViewerApi {
  /** 열기 다이얼로그를 띄운다. 선택/읽기 결과는 onOpenFile 콜백으로 전달된다. */
  openFileDialog(): Promise<void>
  /**
   * main 기반 열기 요청이 시작될 때 그 번호로 호출된다. @returns 해제 함수
   * cancels 는 main 이 그때까지 받은 취소 번호다. 화면의 번호와 다르면 취소보다 앞선 시작이므로 버린다.
   */
  onOpenIntent(cb: (seq: number, cancels: number) => void): () => void
  /** 시작한 열기가 결과 없이 취소됐을 때 호출된다. @returns 해제 함수 */
  onOpenCancelled(cb: (seq: number) => void): () => void
  /**
   * 파일이 열릴 때(다이얼로그·메뉴·파일연결 모두) 호출되는 콜백 등록.
   * @returns 해제 함수
   */
  onOpenFile(cb: (file: OpenedDocumentMessage) => void): () => void
  /** 읽기·검증에 실패했을 때 호출되는 콜백 등록. @returns 해제 함수 */
  onOpenFailed(cb: (failure: OpenFailure) => void): () => void
  /** 그 번호로 연 파일을 디스크에서 다시 읽는다. 다시 읽을 경로가 없으면 false. */
  retryOpen(seq: number): Promise<boolean>
  /** 그 번호로 열려던 PPTX 를 Windows 기본 프로그램으로 연다. 열지 못했으면 false. */
  openInDefaultApp(seq: number): Promise<boolean>
  /** 그 번호로 연 문서의 보기 위치를 기억한다. 최근 목록에 없는 문서면 버린다. */
  saveView(seq: number, view: DocView): void
  /** renderer의 더 최신 pathless drop이 시작됐을 때 진행 중인 main read를 취소한다. cancels 는 화면이 1씩 올리는 취소 번호. */
  cancelPendingOpen(cancels: number): void
  /** "인쇄" 메뉴/단축키가 눌렸을 때 호출되는 콜백 등록. @returns 해제 함수 */
  onPrint(cb: () => void): () => void
  /** 메뉴의 실제 크기·확대·축소가 눌렸을 때 호출되는 콜백 등록. @returns 해제 함수 */
  onDocumentZoom(cb: (command: DocumentZoomCommand) => void): () => void
  /** open-file 리스너 부착 완료를 메인에 알린다 (큐된 파일 전송 트리거) */
  notifyReady(): void
  /**
   * 드롭된 File의 OS 경로를 얻어 메인 프로세스 열기 경로(검증+최근목록)로 위임한다.
   * 진짜 드래그된 파일만 경로가 나온다(렌더러가 합성한 File은 불가 → 임의 경로 주입 차단).
   * @returns 경로를 얻어 위임했으면 true, 경로 없는 File(압축/첨부 드래그 등)이면 false
   */
  openDroppedFile(file: File): boolean
  /** 검증·사용자 확인 후 HTTPS 링크를 기본 브라우저로 연다. */
  openExternal(url: string): Promise<boolean>
  /** 최근 연 파일 목록 (절대경로 미포함) */
  listRecent(): Promise<RecentItem[]>
  /** opaque id가 가리키는 최근 파일을 연다. stale id는 실패한다. */
  openRecent(id: string): Promise<boolean>
  /** 최근 목록에서 하나만 지운다. 원본 파일은 건드리지 않는다. */
  removeRecent(id: string): Promise<void>
  /** 최근 목록 비우기 */
  clearRecent(): Promise<void>
  /** 제목줄의 메뉴 단추에서 고른 항목을 실행한다. */
  runMenuItem(id: AppMenuId): void
  /** 종료 확인 팝업 표시 요청. @returns 해제 함수 */
  onShowExitDialog(cb: () => void): () => void
  /** 종료 확인 모달을 취소해 다음 닫기 요청을 다시 받을 수 있게 한다. */
  cancelExit(): void
  /** 종료 확인 모달에서 "종료" 선택 → 실제 종료 진행 */
  confirmExit(): void

  /** 배너의 목적지(메인에 고정된 주소 하나)를 기본 브라우저로 연다. */
  openPromo(): Promise<boolean>
  /** 설치본에 들어 있는 라이선스·고지·개인정보 문서 원문을 읽는다. */
  readLegalDocument(id: LegalDocumentId): Promise<string | null>
  /** Chromium 고지 원문 파일이 있는 폴더를 연다. 파일이 없으면 false. */
  revealChromiumNotices(): Promise<boolean>
  /** 네이티브 메뉴가 프로그램 정보 화면을 요청할 때 구독. @returns 해제 함수 */
  onShowInfoDialog(cb: () => void): () => void

  /** 현재 업데이트 상태를 조회한다. 신뢰 검증 실패 시 null. */
  getUpdateState(): Promise<UpdateSnapshot | null>
  /** 사용자가 명시적으로 stable 업데이트 확인을 요청한다. */
  checkForUpdates(): Promise<UpdateSnapshot | null>
  /** 시작할 때 확인을 켜고 끈다. 저장하지 못하면 거부된다(아래 셋도 같다). */
  setUpdateAutoCheck(enabled: boolean): Promise<UpdateSnapshot | null>
  /** 새 버전 알림을 7일 동안 보이지 않는다. */
  snoozeUpdate(): Promise<UpdateSnapshot | null>
  /** 지금 알려진 새 버전만 알리지 않는다. */
  skipUpdate(): Promise<UpdateSnapshot | null>
  /** 7일 미루기와 건너뛴 버전을 모두 지운다. */
  resumeUpdateAlerts(): Promise<UpdateSnapshot | null>
  /** 확인된 업데이트 다운로드를 명시적으로 시작한다. */
  downloadUpdate(): Promise<UpdateSnapshot | null>
  /** 진행 중인 업데이트 다운로드를 취소한다. */
  cancelUpdateDownload(): Promise<UpdateSnapshot | null>
  /** 다운로드된 업데이트의 native 확인·설치를 요청한다. */
  installUpdate(): Promise<UpdateSnapshot | null>
  /** 지난 설치를 끝내지 못했을 때 받아 둔 설치 파일로 다시 설치한다. 파일 경로는 화면에 오지 않는다. */
  reinstallUpdate(): Promise<UpdateSnapshot | null>
  /** 업데이트 상태 변경 구독. @returns 해제 함수 */
  onUpdateState(cb: (snapshot: UpdateSnapshot) => void): () => void
  /** 네이티브 메뉴가 업데이트 화면 표시를 요청할 때 구독. @returns 해제 함수 */
  onShowUpdateDialog(cb: () => void): () => void

  /** 호스트 플랫폼 (예: "win32") */
  readonly platform: string
}
