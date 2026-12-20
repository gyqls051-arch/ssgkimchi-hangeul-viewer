; 싹싹뷰어 파일 연결, 이전 이름 정리, 설치 범위 고정.
; electron-builder 의 fileAssociations 는 확장자 기본값을 덮어쓰므로 쓰지 않는다.
; 여기서는 앱 전용 ProgID만 만들고 각 확장자의 OpenWithProgids 에만 단다.

!include LogicLib.nsh

; 0.2.5 까지의 실행 파일과 제거 관리자. 지금 이름은 electron-builder 가 넣는 APP_EXECUTABLE_FILENAME 이다.
!define SSGKIMCHI_LEGACY_EXECUTABLE_FILENAME "싹싹김치 한글뷰어.exe"
!define SSGKIMCHI_LEGACY_UNINSTALL_FILENAME "Uninstall 싹싹김치 한글뷰어.exe"

; 예전에 "모든 사용자"로 설치한 싹싹뷰어(HKLM 제거 정보)가 있으면 설치하지 않고 이 코드로 끝낸다.
!define SSGKIMCHI_EXIT_PER_MACHINE 5

; 설치·제거 모두 현재 사용자로만 한다. 모든 사용자 선택 화면은 나오지 않는다(allowElevation: false).
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; customInit 에서 기억해 두는 이전 설치 폴더(HKCU InstallLocation). 새 설치가 이 값을 덮어쓴다.
; 제거기 빌드에서는 쓰지 않으므로 선언하지 않는다(미사용 변수 경고가 오류가 된다).
!ifndef BUILD_UNINSTALLER
Var ssakPrevInstallDir
!endif

; $R0 의 명령이 주어진 설치 폴더 안의 실행 파일을 여는 모양이면 $R9 를 "1" 로 둔다.
; 공개 0.2.2 는 실행 파일 경로를 따옴표로 감싸지 않았고, 이후 수동 등록은 감쌌을 수 있어 둘 다 본다.
!macro SSGKIMCHI_COMMAND_MATCHES_EXE EXEFILENAME FOLDER
  ${If} "${FOLDER}" != ""
    StrCpy $R1 `"${FOLDER}\${EXEFILENAME}" "%1"`
    ${If} $R0 == $R1
      StrCpy $R9 "1"
    ${EndIf}
    StrCpy $R1 `${FOLDER}\${EXEFILENAME} "%1"`
    ${If} $R0 == $R1
      StrCpy $R9 "1"
    ${EndIf}
  ${EndIf}
!macroend

; $R0 의 명령 전체가 지금($INSTDIR) 또는 이전 뷰어 설치 폴더(HKCU·HKLM InstallLocation) 안의
; 우리 실행 파일(현재 이름 또는 0.2.5 까지의 이름)을 여는 모양일 때만 $R9("1" 또는 "0").
; 같은 이름의 exe 가 다른 폴더에 있거나 별도 명령이면 건드리지 않는다.
!macro SSGKIMCHI_COMMAND_POINTS_TO_APP
  StrCpy $R9 "0"
  ReadRegStr $R2 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
  !insertmacro SSGKIMCHI_COMMAND_MATCHES_EXE "${APP_EXECUTABLE_FILENAME}" "$INSTDIR"
  !insertmacro SSGKIMCHI_COMMAND_MATCHES_EXE "${SSGKIMCHI_LEGACY_EXECUTABLE_FILENAME}" "$INSTDIR"
  !insertmacro SSGKIMCHI_COMMAND_MATCHES_EXE "${APP_EXECUTABLE_FILENAME}" "$ssakPrevInstallDir"
  !insertmacro SSGKIMCHI_COMMAND_MATCHES_EXE "${SSGKIMCHI_LEGACY_EXECUTABLE_FILENAME}" "$ssakPrevInstallDir"
  !insertmacro SSGKIMCHI_COMMAND_MATCHES_EXE "${APP_EXECUTABLE_FILENAME}" "$R2"
  !insertmacro SSGKIMCHI_COMMAND_MATCHES_EXE "${SSGKIMCHI_LEGACY_EXECUTABLE_FILENAME}" "$R2"
!macroend

; 공개 0.2.2 의 generic ProgID 가 아직 우리 실행 파일을 가리킬 때만 정리한다.
; 다른 프로그램의 같은 이름 키는 건드리지 않는다. 확장자 기본값이 이 generic ProgID 를 가리키면
; 매달린 연결을 막기 위해 그 값만 지운다. Windows 의 UserChoice 키는 사용자가 고른 기본 앱
; 정보이므로 절대 건드리지 않는다.
!macro SSGKIMCHI_CLEAN_LEGACY_PROGID EXT LEGACYPROGID
  ReadRegStr $R0 SHELL_CONTEXT "Software\Classes\${LEGACYPROGID}\shell\open\command" ""
  !insertmacro SSGKIMCHI_COMMAND_POINTS_TO_APP
  ${If} $R9 == "1"
    ReadRegStr $R6 SHELL_CONTEXT "Software\Classes\.${EXT}" ""
    ${If} $R6 == "${LEGACYPROGID}"
      DeleteRegValue SHELL_CONTEXT "Software\Classes\.${EXT}" ""
    ${EndIf}
    DeleteRegValue SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "${LEGACYPROGID}"
    DeleteRegKey SHELL_CONTEXT "Software\Classes\${LEGACYPROGID}"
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

; .lnk 파일의 대상 경로를 IShellLinkW + IPersistFile 로 읽어 $R8 에 담는다.
; 읽지 못하면 빈 문자열을 돌려주어(fail-closed) 남의 바로가기를 건드리지 않는다.
!macro SSGKIMCHI_READ_SHORTCUT_TARGET LNKPATH
  Push $0
  Push $1
  Push $2
  Push $R0
  StrCpy $R8 ""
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
        ${If} $0 == 0
          StrCpy $R8 $R0
        ${EndIf}
      ${EndIf}
      System::Call '$2->2()'
    ${EndIf}
    System::Call '$1->2()'
  ${EndIf}
  Pop $R0
  Pop $2
  Pop $1
  Pop $0
!macroend

; 대상 경로가 현재/이전 우리 실행 파일로 확인될 때만 지운다. 확인할 수 없거나 다른 프로그램이면 남긴다.
!macro SSGKIMCHI_DELETE_OUR_SHORTCUT LNKPATH
  ${If} ${FileExists} `${LNKPATH}`
    !insertmacro SSGKIMCHI_READ_SHORTCUT_TARGET `${LNKPATH}`
    ${If} $R8 == "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    ${OrIf} $R8 == "$INSTDIR\${SSGKIMCHI_LEGACY_EXECUTABLE_FILENAME}"
      WinShell::UninstShortcut `${LNKPATH}`
      Delete `${LNKPATH}`
    ${EndIf}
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

; UAC 로 권한을 올려 실행한 설치 파일은 막는다(일반 권한에서 쓸 수 있는 HKCU 의 옛 제거기를 올라간 권한으로 돌리게 되므로).
; 현재 토큰의 TokenElevationType(정보 종류 18): 1=UAC 꺼짐·기본 Administrator, 2=UAC 로 올라감, 3=일반 실행.
; 2 일 때만 안내하고 EXIT_CODE 로 끝낸다. 값을 못 읽으면 관리자일 때만 막는다. 옛 제거기를 부르기 전(customInit)에 쓴다.
!macro SSAK_BLOCK_UAC_ELEVATED EXIT_CODE
  Push $2
  Push $3
  Push $4
  Push $5
  StrCpy $5 "0"
  System::Call 'kernel32::GetCurrentProcess() p .r2'
  System::Call 'advapi32::OpenProcessToken(p r2, i 8, *p .r3) i .r4'
  ${If} $4 <> 0
    System::Call 'advapi32::GetTokenInformation(p r3, i 18, *i .r5, i 4, *i .r4) i .r2'
    ${If} $2 == 0
      StrCpy $5 "0"
    ${EndIf}
    System::Call 'kernel32::CloseHandle(p r3)'
  ${EndIf}
  ${If} $5 == "0"
  ${AndIf} ${UAC_IsAdmin}
    StrCpy $5 "2"
  ${EndIf}
  !ifdef SSAK_ELEV_DEBUG_LOG
    FileOpen $2 "$TEMP\ssak-elev-log.txt" a
    FileWrite $2 "elevationType=$5$\r$\n"
    FileClose $2
  !endif
  ${If} $5 == "2"
    ${IfNot} ${Silent}
      MessageBox MB_OK|MB_ICONINFORMATION|MB_SETFOREGROUND "관리자 권한 없이 설치해 주세요. 설치 파일을 그냥 두 번 누르면 돼요." /SD IDOK
    ${EndIf}
    SetErrorLevel ${EXIT_CODE}
    Quit
  ${EndIf}
  Pop $5
  Pop $4
  Pop $3
  Pop $2
!macroend
!macro customInit
  !insertmacro SSAK_BLOCK_UAC_ELEVATED ${SSGKIMCHI_EXIT_PER_MACHINE}
  ; 이전 설치 폴더(HKCU)를 기억해 둔다. 곧 registryAddInstallInfo 가 새 경로로 덮어쓴다.
  ReadRegStr $ssakPrevInstallDir HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation

  ; 싹싹뷰어는 현재 사용자용으로만 설치한다. 예전 모든 사용자용 설치(HKLM 제거 정보의 UninstallString)가
  ; 있거나 /allusers 를 요청하면 옛 제거기를 부르기 전에 안내하고 멈춘다. 설정은 사용자 데이터 폴더
  ; (%APPDATA%\싹싹김치 한글뷰어)에 있어 남는다. 관리자 권한 실행은 막지 않는다(UAC 를 끈 PC·기본
  ; Administrator 계정에서도 현재 사용자용으로 설치할 수 있게). HKLM 에 InstallLocation 만 남고
  ; 앱 목록 항목(UninstallString)이 없으면 막지 않고 현재 사용자 모드로 돌린다.
  ReadRegStr $0 HKLM "${UNINSTALL_REGISTRY_KEY}" UninstallString
  ${If} $0 != ""
    ${IfNot} ${Silent}
      MessageBox MB_OK|MB_ICONINFORMATION|MB_SETFOREGROUND "예전에 모든 사용자용으로 설치한 싹싹뷰어가 있어요. 설정 > 앱에서 먼저 제거한 뒤 다시 실행해 주세요. 설정은 그대로 남아요." /SD IDOK
    ${EndIf}
    SetErrorLevel ${SSGKIMCHI_EXIT_PER_MACHINE}
    Quit
  ${EndIf}
  ${If} ${isForAllUsers}
    ${IfNot} ${Silent}
      MessageBox MB_OK|MB_ICONINFORMATION|MB_SETFOREGROUND "이 앱은 지금 사용자용으로만 설치할 수 있어요." /SD IDOK
    ${EndIf}
    SetErrorLevel ${SSGKIMCHI_EXIT_PER_MACHINE}
    Quit
  ${EndIf}
  ${If} $installMode == "all"
    StrCpy $hasPerMachineInstallation "0"
    StrCpy $hasPerUserInstallation "1"
    !insertmacro setInstallModePerUser
  ${EndIf}
!macroend

!macro customInstall
  !insertmacro SSGKIMCHI_CLEAN_LEGACY_PROGID "hwp" "한글 문서"
  !insertmacro SSGKIMCHI_CLEAN_LEGACY_PROGID "hwpx" "한글 문서(HWPX)"
  !insertmacro SSGKIMCHI_CLEAN_LEGACY_PROGID "pdf" "PDF 문서"
  !insertmacro SSGKIMCHI_CLEAN_LEGACY_PROGID "docx" "Word 문서"
  !insertmacro SSGKIMCHI_CLEAN_LEGACY_PROGID "xlsx" "Excel 문서"
  !insertmacro SSGKIMCHI_CLEAN_LEGACY_PROGID "pptx" "PowerPoint 문서"

  !insertmacro SSGKIMCHI_REGISTER_OPEN_WITH "hwp" "Ssgkimchi.HangeulViewer.hwp" "한글 문서"
  !insertmacro SSGKIMCHI_REGISTER_OPEN_WITH "hwpx" "Ssgkimchi.HangeulViewer.hwpx" "한글 문서(HWPX)"
  !insertmacro SSGKIMCHI_REGISTER_OPEN_WITH "pdf" "Ssgkimchi.HangeulViewer.pdf" "PDF 문서"
  !insertmacro SSGKIMCHI_REGISTER_OPEN_WITH "docx" "Ssgkimchi.HangeulViewer.docx" "Word 문서"
  !insertmacro SSGKIMCHI_REGISTER_OPEN_WITH "xlsx" "Ssgkimchi.HangeulViewer.xlsx" "Excel 문서"
  !insertmacro SSGKIMCHI_REGISTER_OPEN_WITH "pptx" "Ssgkimchi.HangeulViewer.pptx" "PowerPoint 문서"

  ; 이전 제거 관리자가 놓친 옛 실행 파일·제거 관리자만 정확히 지운다. 설치 폴더는 이 앱 전용이다.
  Delete "$INSTDIR\${SSGKIMCHI_LEGACY_EXECUTABLE_FILENAME}"
  Delete "$INSTDIR\${SSGKIMCHI_LEGACY_UNINSTALL_FILENAME}"

  !insertmacro SSGKIMCHI_CLEAN_LEGACY_SHORTCUTS

  System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'

  ; 파일 교체가 모두 끝난 뒤, 앱을 다시 켜기(--force-run) 전에 완료 표시를 남긴다. 앱은 이 표시의 버전이 자기 버전과 같을 때만
  ; "업데이트했어요"로 보고, 아니면 "다시 설치하기"를 보여 준다. 설치가 중간에 멈추면 이 줄까지 오지 못하므로 표시가 없거나 옛 버전이다.
  Delete "$INSTDIR\install-complete.txt"
  ClearErrors
  FileOpen $R9 "$INSTDIR\install-complete.txt" w
  ${IfNot} ${Errors}
    FileWrite $R9 "${VERSION}"
    FileClose $R9
  ${EndIf}
!macroend

!macro customUnInstall
  Delete "$INSTDIR\install-complete.txt"
  Delete "$INSTDIR\${SSGKIMCHI_LEGACY_EXECUTABLE_FILENAME}"
  Delete "$INSTDIR\${SSGKIMCHI_LEGACY_UNINSTALL_FILENAME}"
  !insertmacro SSGKIMCHI_UNREGISTER_OPEN_WITH "hwp" "Ssgkimchi.HangeulViewer.hwp"
  !insertmacro SSGKIMCHI_UNREGISTER_OPEN_WITH "hwpx" "Ssgkimchi.HangeulViewer.hwpx"
  !insertmacro SSGKIMCHI_UNREGISTER_OPEN_WITH "pdf" "Ssgkimchi.HangeulViewer.pdf"
  !insertmacro SSGKIMCHI_UNREGISTER_OPEN_WITH "docx" "Ssgkimchi.HangeulViewer.docx"
  !insertmacro SSGKIMCHI_UNREGISTER_OPEN_WITH "xlsx" "Ssgkimchi.HangeulViewer.xlsx"
  !insertmacro SSGKIMCHI_UNREGISTER_OPEN_WITH "pptx" "Ssgkimchi.HangeulViewer.pptx"
  !insertmacro SSGKIMCHI_CLEAN_LEGACY_SHORTCUTS
!macroend
