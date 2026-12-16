; 싹싹뷰어(실행 파일 싹싹김치 한글뷰어.exe) 파일 연결 및 설치 화면 표시 이름.
; electron-builder 의 fileAssociations 는 확장자 기본값을 덮어쓰므로 쓰지 않는다.
; 여기서는 앱 전용 ProgID만 만들고 각 확장자의 OpenWithProgids 에만 단다.

!include LogicLib.nsh

; productName/실행 파일/설치 경로는 유지하되, 설치·제거 화면 표시 이름은 "싹싹뷰어"로 통일한다.
!macro customHeader
  !pragma warning disable 6029
  Name "싹싹뷰어"
  BrandingText "싹싹뷰어 ${VERSION}"
  !pragma warning default 6029
!macroend

; 이 표시는 설치 관리자가 이전 버전을 지우기 전에만 쓴다. 제거 관리자에는 넣지 않는다.
!ifndef BUILD_UNINSTALLER
  Var /GLOBAL ssgkimchiLegacyHwp
  Var /GLOBAL ssgkimchiLegacyHwpx
  Var /GLOBAL ssgkimchiLegacyPdf
  Var /GLOBAL ssgkimchiLegacyDocx
  Var /GLOBAL ssgkimchiLegacyXlsx
  Var /GLOBAL ssgkimchiLegacyPptx
!endif

; $R0 의 명령 끝이 이 앱 실행 파일을 여는 모양인지 본다. 결과는 $R9("1" 또는 "0").
; 공개 0.2.2 는 실행 파일 경로를 따옴표로 감싸지 않았고, 이후 수동 등록은 감쌌을 수 있어 둘 다 본다.
!macro SSGKIMCHI_COMMAND_POINTS_TO_APP
  StrCpy $R9 "0"

  ; …\싹싹김치 한글뷰어.exe "%1"
  StrCpy $R1 "\${APP_EXECUTABLE_FILENAME} $\"%1$\""
  StrLen $R2 $R0
  StrLen $R3 $R1
  IntOp $R4 $R2 - $R3
  ${If} $R4 >= 0
    StrCpy $R5 $R0 $R3 $R4
    ${If} $R5 == $R1
      StrCpy $R9 "1"
    ${EndIf}
  ${EndIf}

  ; …\싹싹김치 한글뷰어.exe" "%1"  (실행 파일 경로 전체가 따옴표 안에 있는 경우의 끝)
  StrCpy $R1 "\${APP_EXECUTABLE_FILENAME}$\" $\"%1$\""
  StrLen $R3 $R1
  IntOp $R4 $R2 - $R3
  ${If} $R4 >= 0
    StrCpy $R5 $R0 $R3 $R4
    ${If} $R5 == $R1
      StrCpy $R9 "1"
    ${EndIf}
  ${EndIf}
!macroend

; 이전 설치를 지우기 전에 generic ProgID 가 우리 앱을 가리키는지 표시한다.
; 실제 정리는 설치가 끝난 customInstall 에서 한다.
; 표시에는 그때의 설치 방식(나만/모든 사용자)을 적는다. 이 뒤에 방식을 바꾸면 SHELL_CONTEXT 가
; 다른 레지스트리(HKCU/HKLM)를 가리키므로, 방식이 같을 때만 정리해야 남의 키를 지우지 않는다.
!macro SSGKIMCHI_MARK_LEGACY_PROGID LEGACYPROGID FLAG
  ReadRegStr $R0 SHELL_CONTEXT "Software\Classes\${LEGACYPROGID}\shell\open\command" ""
  !insertmacro SSGKIMCHI_COMMAND_POINTS_TO_APP
  ${If} $R9 == "1"
    StrCpy ${FLAG} $installMode
  ${EndIf}
!macroend

; 표시된 generic ProgID만 정리한다. 다른 프로그램의 같은 이름 키는 건드리지 않는다.
; 확장자 기본값이 이 generic ProgID 를 가리키면 매달린 연결을 막기 위해 그 값만 지운다.
; Windows 의 UserChoice 키는 사용자가 고른 기본 앱 정보이므로 절대 건드리지 않는다.
!macro SSGKIMCHI_CLEAN_MARKED_LEGACY_PROGID EXT LEGACYPROGID FLAG
  ; 지우기 직전에 명령을 다시 읽는다. 이전 제거 관리자가 이미 지웠으면 비어 있다.
  ${If} ${FLAG} == $installMode
    ReadRegStr $R0 SHELL_CONTEXT "Software\Classes\${LEGACYPROGID}\shell\open\command" ""
    !insertmacro SSGKIMCHI_COMMAND_POINTS_TO_APP
    ${If} $R0 == ""
    ${OrIf} $R9 == "1"
      ReadRegStr $R6 SHELL_CONTEXT "Software\Classes\.${EXT}" ""
      ${If} $R6 == "${LEGACYPROGID}"
        DeleteRegValue SHELL_CONTEXT "Software\Classes\.${EXT}" ""
      ${EndIf}
      DeleteRegValue SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "${LEGACYPROGID}"
    ${EndIf}
    ${If} $R9 == "1"
      DeleteRegKey SHELL_CONTEXT "Software\Classes\${LEGACYPROGID}"
    ${EndIf}
  ${EndIf}
!macroend

; 확장자 기본값은 쓰지 않는다. 사용자가 "연결 프로그램"에서 고를 수 있게만 한다.
!macro SSGKIMCHI_REGISTER_OPEN_WITH EXT PROGID DESCRIPTION
  WriteRegNone SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "${PROGID}"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${PROGID}" "" `${DESCRIPTION}`
  WriteRegStr SHELL_CONTEXT "Software\Classes\${PROGID}" "FriendlyAppName" "싹싹뷰어"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${PROGID}\DefaultIcon" "" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${PROGID}\shell" "" "open"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${PROGID}\shell\open" "" "싹싹뷰어로 열기"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${PROGID}\shell\open\command" "" "$\"$appExe$\" $\"%1$\""
!macroend

; .lnk 파일의 대상 경로를 IShellLinkW + IPersistFile 로 읽어 $R0 에 담는다.
; 읽지 못하거나 대상 파일이 없으면 빈 문자열을 돌려주어(fail-closed) 남의 바로가기를 건드리지 않는다.
!macro SSGKIMCHI_DELETE_OUR_SHORTCUT LNKPATH
  ${If} ${FileExists} `${LNKPATH}`
    Push $0
    Push $1
    Push $2
    Push $R0
    StrCpy $R0 ""
    System::Call 'ole32::CoCreateInstance(g "{00021401-0000-0000-C000-000000000046}", p 0, i 1, g "{000214F9-0000-0000-C000-000000000046}", *p .r1) i .r0'
    ${If} $0 == 0
    ${AndIf} $1 != 0
      ; IShellLinkW::QueryInterface(IID_IPersistFile, &ppf)
      System::Call '$1->0(g "{0000010B-0000-0000-C000-000000000046}", *p .r2) i .r0'
      ${If} $0 == 0
      ${AndIf} $2 != 0
        ; IPersistFile::Load(LNKPATH, STGM_READ=0)
        System::Call '$2->5(w `${LNKPATH}`, i 0) i .r0'
        ${If} $0 == 0
          ; IShellLinkW::GetPath(buf, NSIS_MAX_STRLEN, NULL, 0) — S_OK(0) 일 때만 경로 채택
          System::Call '$1->3(w .R0, i ${NSIS_MAX_STRLEN}, p 0, i 0) i .r0'
          ${If} $0 != 0
            StrCpy $R0 ""
          ${EndIf}
        ${EndIf}
        System::Call '$2->2()'
      ${EndIf}
      System::Call '$1->2()'
    ${EndIf}
    ; 대상 경로가 우리 실행 파일로 확인될 때만 지운다. 확인할 수 없거나 다른 프로그램이면 남긴다.
    ${If} $R0 != ""
    ${AndIf} $R0 == "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      WinShell::UninstShortcut `${LNKPATH}`
      Delete `${LNKPATH}`
    ${EndIf}
    Pop $R0
    Pop $2
    Pop $1
    Pop $0
  ${EndIf}
!macroend

; 옛 표시 이름("싹싹김치 한글뷰어")으로 남은 바탕화면·시작 메뉴 바로가기가 우리 실행 파일을 가리킬 때만 정리한다.
!macro SSGKIMCHI_CLEAN_LEGACY_SHORTCUTS
  !insertmacro SSGKIMCHI_DELETE_OUR_SHORTCUT "$DESKTOP\싹싹김치 한글뷰어.lnk"
  !insertmacro SSGKIMCHI_DELETE_OUR_SHORTCUT "$SMPROGRAMS\싹싹김치 한글뷰어.lnk"
!macroend

!macro SSGKIMCHI_UNREGISTER_OPEN_WITH EXT PROGID
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "${PROGID}"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\${PROGID}"
!macroend

!macro customInit
  StrCpy $ssgkimchiLegacyHwp "0"
  StrCpy $ssgkimchiLegacyHwpx "0"
  StrCpy $ssgkimchiLegacyPdf "0"
  StrCpy $ssgkimchiLegacyDocx "0"
  StrCpy $ssgkimchiLegacyXlsx "0"
  StrCpy $ssgkimchiLegacyPptx "0"

  !insertmacro SSGKIMCHI_MARK_LEGACY_PROGID "한글 문서" $ssgkimchiLegacyHwp
  !insertmacro SSGKIMCHI_MARK_LEGACY_PROGID "한글 문서(HWPX)" $ssgkimchiLegacyHwpx
  !insertmacro SSGKIMCHI_MARK_LEGACY_PROGID "PDF 문서" $ssgkimchiLegacyPdf
  !insertmacro SSGKIMCHI_MARK_LEGACY_PROGID "Word 문서" $ssgkimchiLegacyDocx
  !insertmacro SSGKIMCHI_MARK_LEGACY_PROGID "Excel 문서" $ssgkimchiLegacyXlsx
  !insertmacro SSGKIMCHI_MARK_LEGACY_PROGID "PowerPoint 문서" $ssgkimchiLegacyPptx
!macroend

!macro customInstall
  !insertmacro SSGKIMCHI_CLEAN_MARKED_LEGACY_PROGID "hwp" "한글 문서" $ssgkimchiLegacyHwp
  !insertmacro SSGKIMCHI_CLEAN_MARKED_LEGACY_PROGID "hwpx" "한글 문서(HWPX)" $ssgkimchiLegacyHwpx
  !insertmacro SSGKIMCHI_CLEAN_MARKED_LEGACY_PROGID "pdf" "PDF 문서" $ssgkimchiLegacyPdf
  !insertmacro SSGKIMCHI_CLEAN_MARKED_LEGACY_PROGID "docx" "Word 문서" $ssgkimchiLegacyDocx
  !insertmacro SSGKIMCHI_CLEAN_MARKED_LEGACY_PROGID "xlsx" "Excel 문서" $ssgkimchiLegacyXlsx
  !insertmacro SSGKIMCHI_CLEAN_MARKED_LEGACY_PROGID "pptx" "PowerPoint 문서" $ssgkimchiLegacyPptx

  !insertmacro SSGKIMCHI_REGISTER_OPEN_WITH "hwp" "Ssgkimchi.HangeulViewer.hwp" "한글 문서"
  !insertmacro SSGKIMCHI_REGISTER_OPEN_WITH "hwpx" "Ssgkimchi.HangeulViewer.hwpx" "한글 문서(HWPX)"
  !insertmacro SSGKIMCHI_REGISTER_OPEN_WITH "pdf" "Ssgkimchi.HangeulViewer.pdf" "PDF 문서"
  !insertmacro SSGKIMCHI_REGISTER_OPEN_WITH "docx" "Ssgkimchi.HangeulViewer.docx" "Word 문서"
  !insertmacro SSGKIMCHI_REGISTER_OPEN_WITH "xlsx" "Ssgkimchi.HangeulViewer.xlsx" "Excel 문서"
  !insertmacro SSGKIMCHI_REGISTER_OPEN_WITH "pptx" "Ssgkimchi.HangeulViewer.pptx" "PowerPoint 문서"

  !insertmacro SSGKIMCHI_CLEAN_LEGACY_SHORTCUTS

  System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'
!macroend

!macro customUnInstall
  !insertmacro SSGKIMCHI_UNREGISTER_OPEN_WITH "hwp" "Ssgkimchi.HangeulViewer.hwp"
  !insertmacro SSGKIMCHI_UNREGISTER_OPEN_WITH "hwpx" "Ssgkimchi.HangeulViewer.hwpx"
  !insertmacro SSGKIMCHI_UNREGISTER_OPEN_WITH "pdf" "Ssgkimchi.HangeulViewer.pdf"
  !insertmacro SSGKIMCHI_UNREGISTER_OPEN_WITH "docx" "Ssgkimchi.HangeulViewer.docx"
  !insertmacro SSGKIMCHI_UNREGISTER_OPEN_WITH "xlsx" "Ssgkimchi.HangeulViewer.xlsx"
  !insertmacro SSGKIMCHI_UNREGISTER_OPEN_WITH "pptx" "Ssgkimchi.HangeulViewer.pptx"
  !insertmacro SSGKIMCHI_CLEAN_LEGACY_SHORTCUTS
!macroend
