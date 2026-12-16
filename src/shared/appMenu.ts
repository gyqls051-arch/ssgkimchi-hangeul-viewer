/** 앱 메뉴의 항목. 단축키를 맡는 메인 메뉴와 화면의 메뉴 단추가 같은 목록을 쓴다. */
export type AppMenuId =
  | 'open'
  | 'print'
  | 'quit'
  | 'resetZoom'
  | 'zoomIn'
  | 'zoomOut'
  | 'fullscreen'
  | 'checkUpdate'
  | 'updateSettings'
  | 'releasePage'
  | 'info'

export interface AppMenuItem {
  id: AppMenuId
  label: string
  /** 화면에 보이는 단축키 */
  keys?: string
}

/** 큰 메뉴 → 구분선으로 나눈 묶음 → 항목 */
export const APP_MENU: ReadonlyArray<{ label: string; sections: AppMenuItem[][] }> = [
  {
    label: '파일',
    sections: [
      [
        { id: 'open', label: '열기…', keys: 'Ctrl+O' },
        { id: 'print', label: '인쇄…', keys: 'Ctrl+P' }
      ],
      [{ id: 'quit', label: '종료' }]
    ]
  },
  {
    label: '보기',
    sections: [
      [
        { id: 'resetZoom', label: '실제 크기', keys: 'Ctrl+0' },
        { id: 'zoomIn', label: '확대', keys: 'Ctrl++' },
        { id: 'zoomOut', label: '축소', keys: 'Ctrl+-' }
      ],
      [{ id: 'fullscreen', label: '전체 화면', keys: 'F11' }]
    ]
  },
  {
    label: '도움말',
    sections: [
      [
        { id: 'checkUpdate', label: '업데이트 확인…' },
        { id: 'updateSettings', label: '새 버전 알림 설정…' },
        { id: 'releasePage', label: '공식 배포 페이지 열기…' }
      ],
      [{ id: 'info', label: '프로그램 정보 · 라이선스…' }]
    ]
  }
]
