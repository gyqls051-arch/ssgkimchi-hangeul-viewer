; 싹싹 패밀리 electron-builder NSIS 공용 설치 조각.
; 1) 제거와 덮어쓰기 설치 때 우리가 설치한 파일만 지운다(빌드 때 만든 설치 파일 목록 사용).
;    설치 파일 목록이 없는 옛 제거기(폴더 통째 삭제)를 부르기 전에 사용자 파일·링크/정션이 있는지 보고,
;    있으면 아무것도 지우지 않고 옮길 폴더를 알려 준다. 정션·기호 링크 안쪽은 따라가 지우지 않는다.
; 2) 관리자(모든 사용자) 설치에서는 일반 사용자가 바꿀 수 있는 HKCU 제거기를 실행하지 않는다.
;    HKCU 에 이전 개인 설치가 있으면 아무것도 지우지 않고 개인 설치본을 먼저 제거하라고 안내한다.
;
; 앱 이름과 ID 는 electron-builder 가 넘기는 PRODUCT_NAME·PRODUCT_FILENAME·APP_GUID·UNINSTALL_APP_KEY 를 쓴다.
; 필요하면 include 전에 아래 값을 !define 으로 바꿀 수 있다.
;   SSAK_GUARD_APP_NAME                안내에 쓰는 앱 이름 (기본 ${PRODUCT_NAME})
;   SSAK_GUARD_INSTALL_REGISTRY_KEY    설치 정보 레지스트리 키 (기본 Software\${APP_GUID})
;   SSAK_GUARD_UNINSTALL_REGISTRY_KEY  앱 목록 레지스트리 키 (기본 ...\Uninstall\${UNINSTALL_APP_KEY})
;   SSAK_GUARD_MANIFEST_RELATIVE_PATH  설치 파일 목록 상대 경로 (기본 resources\installed-files.txt)
;   SSAK_GUARD_EXTRA_LEGACY_FILES      옛 설치가 설치한 파일 중 기본 목록에 없는 것 (| 로 구분)
;
; 붙이는 법: buildResources 의 installer.nsh 맨 위에 !include "ssak-install-guard.nsh" 를 넣고,
;   customInit 첫 줄에 !insertmacro SSAK_GUARD_CHECK_BEFORE_UNINSTALL,
;   customInstall 첫 줄에 !insertmacro SSAK_GUARD_MARK_SELECTIVE_UNINSTALL 를 넣는다.
;   electron-builder.yml 에 afterPack: ./scripts/after-pack.cjs 를 두고 scripts/installed-files.mjs 를 함께 복사한다.

!include LogicLib.nsh

!ifndef SSAK_GUARD_APP_NAME
  !define SSAK_GUARD_APP_NAME "${PRODUCT_NAME}"
!endif
!ifndef SSAK_GUARD_INSTALL_REGISTRY_KEY
  !define SSAK_GUARD_INSTALL_REGISTRY_KEY "Software\${APP_GUID}"
!endif
!ifndef SSAK_GUARD_UNINSTALL_REGISTRY_KEY
  !define SSAK_GUARD_UNINSTALL_REGISTRY_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}"
!endif
!ifndef SSAK_GUARD_MANIFEST_RELATIVE_PATH
  !define SSAK_GUARD_MANIFEST_RELATIVE_PATH "resources\installed-files.txt"
!endif
; 설치 파일 목록이 없는 옛 설치 폴더에서 우리 파일로 인정할 기본 목록(전자 42·45 실행 파일 구성과 기본 자원).
!ifdef SSAK_GUARD_EXTRA_LEGACY_FILES
  !define SSAK_GUARD_LEGACY_FILES "chrome_100_percent.pak|chrome_200_percent.pak|d3dcompiler_47.dll|dxcompiler.dll|electron_wer.dll|ffmpeg.dll|icudtl.dat|libEGL.dll|libGLESv2.dll|LICENSE.electron.txt|LICENSES.chromium.html|resources.pak|snapshot_blob.bin|v8_context_snapshot.bin|vk_swiftshader.dll|vk_swiftshader_icd.json|vulkan-1.dll|${PRODUCT_FILENAME}.exe|Uninstall ${PRODUCT_FILENAME}.exe|uninstallerIcon.ico|locales\ko.pak|locales\en-US.pak|resources\app.asar|resources\app-update.yml|resources\elevate.exe|${SSAK_GUARD_EXTRA_LEGACY_FILES}"
!else
  !define SSAK_GUARD_LEGACY_FILES "chrome_100_percent.pak|chrome_200_percent.pak|d3dcompiler_47.dll|dxcompiler.dll|electron_wer.dll|ffmpeg.dll|icudtl.dat|libEGL.dll|libGLESv2.dll|LICENSE.electron.txt|LICENSES.chromium.html|resources.pak|snapshot_blob.bin|v8_context_snapshot.bin|vk_swiftshader.dll|vk_swiftshader_icd.json|vulkan-1.dll|${PRODUCT_FILENAME}.exe|Uninstall ${PRODUCT_FILENAME}.exe|uninstallerIcon.ico|locales\ko.pak|locales\en-US.pak|resources\app.asar|resources\app-update.yml|resources\elevate.exe"
!endif

; ── 설치 관리자: 옛 제거기를 부르기 전에 확인 ─────────────────────────────────
!ifndef BUILD_UNINSTALLER
  Var /GLOBAL ssakGuardCheckedMode
  Var /GLOBAL ssakGuardAdminInstall
  Var /GLOBAL ssakGuardOldDir
  Var /GLOBAL ssakGuardPathIn
  Var /GLOBAL ssakGuardOut
  Var /GLOBAL ssakGuardRelPath
  Var /GLOBAL ssakGuardScanResult
  Var /GLOBAL ssakGuardScanDetail
  Var /GLOBAL ssakGuardRegA

  ; $ssakGuardPathIn 경로가 정션/기호 링크(재분석 지점)면 $ssakGuardOut 을 "1" 로 둔다.
  Function ssakGuardIsReparsePoint
    Push $0
    Push $1
    StrCpy $0 "$ssakGuardPathIn"
    StrCpy $ssakGuardOut "0"
    System::Call 'kernel32::GetFileAttributesW(w r0) i .r1'
    ${If} $1 <> -1
      ${If} $1 & 0x400
        StrCpy $ssakGuardOut "1"
      ${EndIf}
    ${EndIf}
    Pop $1
    Pop $0
  FunctionEnd

  ; $ssakGuardRelPath 가 옛 설치가 설치한 파일 목록에 있으면 $ssakGuardOut 을 "1" 로 둔다.
  Function ssakGuardIsLegacyFile
    Push $R0
    Push $R1
    Push $R2
    Push $R3
    Push $R4
    StrCpy $ssakGuardOut "0"
    StrCpy $R0 "|${SSAK_GUARD_LEGACY_FILES}|"
    StrCpy $R1 "|$ssakGuardRelPath|"
    StrLen $R2 $R1
    StrLen $R3 $R0
    ${If} $R2 > 0
      IntOp $R3 $R3 - $R2
      ${Do}
        ${If} $R3 < 0
          ${Break}
        ${EndIf}
        StrCpy $R4 $R0 $R2 $R3
        ${If} $R4 == $R1
          StrCpy $ssakGuardOut "1"
          ${Break}
        ${EndIf}
        IntOp $R3 $R3 - 1
      ${Loop}
    ${EndIf}
    Pop $R4
    Pop $R3
    Pop $R2
    Pop $R1
    Pop $R0
  FunctionEnd

  ; $ssakGuardOldDir 안에 우리 파일이 아닌 항목이나 링크/정션이 있으면
  ; $ssakGuardScanResult 를 "1" 로, 처음 찾은 상대 경로를 $ssakGuardScanDetail 에 담는다.
  ; 앱 폴더(locales, resources)는 한 단계만 들어가며 재귀하지 않는다.
  Function ssakGuardScanOldInstall
    Push $R0
    Push $R1
    Push $R2
    Push $R3
    StrCpy $ssakGuardScanResult "0"
    StrCpy $ssakGuardScanDetail ""

    StrCpy $ssakGuardPathIn "$ssakGuardOldDir"
    Call ssakGuardIsReparsePoint
    ${If} $ssakGuardOut == "1"
      StrCpy $ssakGuardScanDetail "(설치 폴더 자체가 링크 또는 정션)"
      Goto ssakGuardScanFound
    ${EndIf}

    FindFirst $R0 $R1 "$ssakGuardOldDir\*.*"
    ${Do}
      ${If} $R1 == ""
        ${Break}
      ${EndIf}
      ${If} $R1 == "."
      ${OrIf} $R1 == ".."
        FindNext $R0 $R1
        ${Continue}
      ${EndIf}
      IfFileExists "$ssakGuardOldDir\$R1\*.*" ssakGuardScanRootDir ssakGuardScanRootFile
    ssakGuardScanRootDir:
      StrCpy $ssakGuardPathIn "$ssakGuardOldDir\$R1"
      Call ssakGuardIsReparsePoint
      ${If} $ssakGuardOut == "1"
        StrCpy $ssakGuardScanDetail "$R1"
        FindClose $R0
        Goto ssakGuardScanFound
      ${EndIf}
      ${If} $R1 != "locales"
      ${AndIf} $R1 != "resources"
        StrCpy $ssakGuardScanDetail "$R1\"
        FindClose $R0
        Goto ssakGuardScanFound
      ${EndIf}
      Goto ssakGuardScanRootNext
    ssakGuardScanRootFile:
      StrCpy $ssakGuardPathIn "$ssakGuardOldDir\$R1"
      Call ssakGuardIsReparsePoint
      ${If} $ssakGuardOut == "1"
        StrCpy $ssakGuardScanDetail "$R1"
        FindClose $R0
        Goto ssakGuardScanFound
      ${EndIf}
      StrCpy $ssakGuardRelPath "$R1"
      Call ssakGuardIsLegacyFile
      ${If} $ssakGuardOut != "1"
        StrCpy $ssakGuardScanDetail "$R1"
        FindClose $R0
        Goto ssakGuardScanFound
      ${EndIf}
    ssakGuardScanRootNext:
      FindNext $R0 $R1
    ${Loop}
    FindClose $R0

    StrCpy $R2 "locales"
    StrCpy $R3 "locales\"
    Call ssakGuardScanAppDir
    ${If} $ssakGuardScanResult == "1"
      Goto ssakGuardScanFound
    ${EndIf}
    StrCpy $R2 "resources"
    StrCpy $R3 "resources\"
    Call ssakGuardScanAppDir
    ${If} $ssakGuardScanResult == "1"
      Goto ssakGuardScanFound
    ${EndIf}
    Goto ssakGuardScanDone

  ssakGuardScanFound:
    StrCpy $ssakGuardScanResult "1"
  ssakGuardScanDone:
    Pop $R3
    Pop $R2
    Pop $R1
    Pop $R0
  FunctionEnd

  ; $R2 폴더(이름), $R3 접두어("이름\") 안을 검사한다. 하위 폴더나 링크, 모르는 파일이 있으면 결과를 남긴다.
  Function ssakGuardScanAppDir
    Push $R0
    Push $R1
    IfFileExists "$ssakGuardOldDir\$R2\*.*" ssakGuardAppDirExists ssakGuardAppDirDone
  ssakGuardAppDirExists:
    FindFirst $R0 $R1 "$ssakGuardOldDir\$R2\*.*"
    ${Do}
      ${If} $R1 == ""
        ${Break}
      ${EndIf}
      ${If} $R1 == "."
      ${OrIf} $R1 == ".."
        FindNext $R0 $R1
        ${Continue}
      ${EndIf}
      IfFileExists "$ssakGuardOldDir\$R2\$R1\*.*" ssakGuardAppDirBad ssakGuardAppDirFile
    ssakGuardAppDirFile:
      StrCpy $ssakGuardPathIn "$ssakGuardOldDir\$R2\$R1"
      Call ssakGuardIsReparsePoint
      ${If} $ssakGuardOut == "1"
        Goto ssakGuardAppDirBad
      ${EndIf}
      StrCpy $ssakGuardRelPath "$R3$R1"
      Call ssakGuardIsLegacyFile
      ${If} $ssakGuardOut != "1"
        Goto ssakGuardAppDirBad
      ${EndIf}
      FindNext $R0 $R1
      ${Continue}
    ssakGuardAppDirBad:
      StrCpy $ssakGuardScanDetail "$R3$R1"
      StrCpy $ssakGuardScanResult "1"
      FindClose $R0
      Goto ssakGuardAppDirDone
    ${Loop}
    FindClose $R0
  ssakGuardAppDirDone:
    Pop $R1
    Pop $R0
  FunctionEnd

  ; 관리자(모든 사용자) 설치에서 HKCU 제거기는 일반 사용자가 바꿀 수 있으므로 실행하지 않는다.
  !macro SSAK_GUARD_ADMIN_MODE
    ReadRegStr $ssakGuardRegA HKCU "${SSAK_GUARD_INSTALL_REGISTRY_KEY}" InstallLocation
    ReadRegStr $ssakGuardOldDir HKCU "${SSAK_GUARD_UNINSTALL_REGISTRY_KEY}" UninstallString
    ${If} $ssakGuardRegA != ""
    ${OrIf} $ssakGuardOldDir != ""
      MessageBox MB_OK|MB_ICONSTOP|MB_SETFOREGROUND "이 컴퓨터에 개인(현재 사용자)용 ${SSAK_GUARD_APP_NAME} 설치본이 있습니다.$\r$\n모든 사용자용으로 설치하려면 먼저 개인 설치본을 제거해 주세요.$\r$\n(Windows 설정 > 앱 > 설치된 앱에서 ${SSAK_GUARD_APP_NAME} 제거)$\r$\n$\r$\n아무것도 지우지 않았습니다." /SD IDOK
      SetErrorLevel 3
      Quit
    ${EndIf}
    !insertmacro SSAK_GUARD_CHECK_OLD_INSTALL_FILES HKLM
  !macroend

  !macro SSAK_GUARD_CURRENT_MODE
    !insertmacro SSAK_GUARD_CHECK_OLD_INSTALL_FILES HKCU
  !macroend

  ; ${ROOT} 의 이전 설치 폴더에 새 제거기(선택 삭제 표시)가 아니면 사용자 파일이 있는지 본다.
  ; 옛 제거기는 폴더를 통째로 지우므로, 사용자 파일이 있으면 옛 제거기를 부르기 전에 멈춘다.
  !macro SSAK_GUARD_CHECK_OLD_INSTALL_FILES ROOT
    ReadRegStr $ssakGuardOldDir ${ROOT} "${SSAK_GUARD_INSTALL_REGISTRY_KEY}" InstallLocation
    ${If} $ssakGuardOldDir == ""
      ReadRegStr $ssakGuardRegA ${ROOT} "${SSAK_GUARD_UNINSTALL_REGISTRY_KEY}" UninstallString
      ${If} $ssakGuardRegA != ""
        !insertmacro GetInQuotes $ssakGuardRegA "$ssakGuardRegA"
        ${If} $ssakGuardRegA != ""
          Push $ssakGuardRegA
          Call GetFileParent
          Pop $ssakGuardOldDir
        ${EndIf}
      ${EndIf}
    ${EndIf}
    ${If} $ssakGuardOldDir != ""
    ${AndIf} ${FileExists} "$ssakGuardOldDir\*.*"
      ReadRegDWORD $ssakGuardRegA ${ROOT} "${SSAK_GUARD_INSTALL_REGISTRY_KEY}" SsakSelectiveUninstall
      ${If} $ssakGuardRegA != "1"
        Call ssakGuardScanOldInstall
        ${If} $ssakGuardScanResult == "1"
          MessageBox MB_OK|MB_ICONSTOP|MB_SETFOREGROUND "설치 폴더에 ${SSAK_GUARD_APP_NAME}가 설치하지 않은 파일이 있어 덮어쓰기 설치를 멈췄습니다.$\r$\n아무것도 지우지 않았습니다.$\r$\n$\r$\n다음 폴더의 파일을 다른 곳으로 옮긴 뒤 다시 설치해 주세요:$\r$\n$ssakGuardOldDir$\r$\n(예: $ssakGuardScanDetail)" /SD IDOK
          SetErrorLevel 4
          Quit
        ${EndIf}
      ${EndIf}
    ${EndIf}
  !macroend

  ; 옛 제거 관리자를 부르기 전에 한 번 검사한다. 설치 방식(나만/모든 사용자)이 바뀌면 다시 검사한다.
  !macro SSAK_GUARD_CHECK_BEFORE_UNINSTALL
    StrCpy $ssakGuardAdminInstall "0"
    ${If} $installMode == "all"
      StrCpy $ssakGuardAdminInstall "1"
    ${ElseIf} ${UAC_IsInnerInstance}
      ${If} ${UAC_IsAdmin}
        StrCpy $ssakGuardAdminInstall "1"
      ${EndIf}
    ${EndIf}
    ${If} $ssakGuardAdminInstall == "1"
      ${If} $ssakGuardCheckedMode != "admin"
        StrCpy $ssakGuardCheckedMode "admin"
        !insertmacro SSAK_GUARD_ADMIN_MODE
      ${EndIf}
    ${Else}
      ${If} $ssakGuardCheckedMode != "current"
        StrCpy $ssakGuardCheckedMode "current"
        !insertmacro SSAK_GUARD_CURRENT_MODE
      ${EndIf}
    ${EndIf}
  !macroend

  ; 설치가 끝나면 이 설치본의 제거기가 선택 삭제를 할 수 있다고 표시한다(옛 제거기와 구분).
  !macro SSAK_GUARD_MARK_SELECTIVE_UNINSTALL
    WriteRegDWORD SHELL_CONTEXT "${SSAK_GUARD_INSTALL_REGISTRY_KEY}" SsakSelectiveUninstall 1
  !macroend

  ; 설치 페이지를 다 고른 뒤(설치 직전) 한 번 더 검사한다. 페이지는 항상 건너뛴다.
  ; 설치 방식(관리자/개인)이 페이지에서 바뀌는 경우에도 옛 제거기를 부르기 직전에 확인하기 위해서다.
  !ifdef allowToChangeInstallationDirectory
    Function ssakGuardPagePre
      !insertmacro SSAK_GUARD_CHECK_BEFORE_UNINSTALL
      Abort
    FunctionEnd
  !endif
!endif

!ifdef allowToChangeInstallationDirectory
  !macro customPageAfterChangeDir
    !ifndef BUILD_UNINSTALLER
      PageEx custom
        PageCallbacks ssakGuardPagePre
      PageExEnd
    !endif
  !macroend
!endif

; ── 제거 관리자: 설치할 때 만든 파일 목록에 있는 파일만 지운다 ─────────────────
!ifdef BUILD_UNINSTALLER
  Var /GLOBAL ssakGuardUnPathIn
  Var /GLOBAL ssakGuardUnOut
  Var /GLOBAL ssakGuardUnRelPath
  Var /GLOBAL ssakGuardUnManifest
  Var /GLOBAL ssakGuardUnResourcesSafe
  Var /GLOBAL ssakGuardUnLocalesSafe
  Var /GLOBAL ssakGuardUnRead

  Function un.ssakGuardIsReparsePoint
    Push $0
    Push $1
    StrCpy $0 "$ssakGuardUnPathIn"
    StrCpy $ssakGuardUnOut "0"
    System::Call 'kernel32::GetFileAttributesW(w r0) i .r1'
    ${If} $1 <> -1
      ${If} $1 & 0x400
        StrCpy $ssakGuardUnOut "1"
      ${EndIf}
    ${EndIf}
    Pop $1
    Pop $0
  FunctionEnd

  ; $ssakGuardUnRelPath 가 설치 폴더 기준의 안전한 상대 경로인지 본다.
  ; "..", 드라이브/ADS(:), 와일드카드, 앞의 \, /, . 를 막고 하위 폴더는 한 단계만 허용한다.
  Function un.ssakGuardIsSafeRelativePath
    Push $R0
    Push $R1
    Push $R2
    Push $R3
    Push $R4
    StrCpy $R0 "$ssakGuardUnRelPath"
    StrCpy $ssakGuardUnOut "1"
    StrLen $R1 $R0
    ${If} $R1 < 1
    ${OrIf} $R1 > 200
      StrCpy $ssakGuardUnOut "0"
      Goto ssakGuardSafeDone
    ${EndIf}
    StrCpy $R2 $R0 1
    ${If} $R2 == "\"
    ${OrIf} $R2 == "/"
    ${OrIf} $R2 == "."
    ${OrIf} $R2 == " "
      StrCpy $ssakGuardUnOut "0"
      Goto ssakGuardSafeDone
    ${EndIf}
    StrCpy $R2 0
    StrCpy $R3 0
    ${Do}
      ${If} $R2 >= $R1
        ${Break}
      ${EndIf}
      StrCpy $R4 $R0 1 $R2
      ${If} $R4 == ":"
      ${OrIf} $R4 == "*"
      ${OrIf} $R4 == "?"
      ${OrIf} $R4 == '"'
      ${OrIf} $R4 == "<"
      ${OrIf} $R4 == ">"
      ${OrIf} $R4 == "|"
      ${OrIf} $R4 == "/"
        StrCpy $ssakGuardUnOut "0"
        Goto ssakGuardSafeDone
      ${EndIf}
      ${If} $R4 == "\"
        IntOp $R3 $R3 + 1
      ${EndIf}
      ${If} $R4 == "."
        IntOp $R2 $R2 + 1
        StrCpy $R4 $R0 1 $R2
        ${If} $R4 == "."
          StrCpy $ssakGuardUnOut "0"
          Goto ssakGuardSafeDone
        ${EndIf}
        IntOp $R2 $R2 - 1
      ${EndIf}
      IntOp $R2 $R2 + 1
    ${Loop}
    ${If} $R3 > 1
      StrCpy $ssakGuardUnOut "0"
    ${EndIf}
  ssakGuardSafeDone:
    Pop $R4
    Pop $R3
    Pop $R2
    Pop $R1
    Pop $R0
  FunctionEnd

  ; 설치 파일 목록 한 줄 끝의 \r\n 을 뺀다.
  Function un.ssakGuardStripEol
    Exch $R0
    Push $R1
    ${Do}
      StrLen $R1 $R0
      ${If} $R1 < 1
        ${Break}
      ${EndIf}
      StrCpy $R1 $R0 1 -1
      ${If} $R1 == "$\r"
      ${OrIf} $R1 == "$\n"
        StrCpy $R0 $R0 -1
      ${Else}
        ${Break}
      ${EndIf}
    ${Loop}
    Pop $R1
    Exch $R0
  FunctionEnd

  ; 설치 파일 목록이 없을 때(아주 오래된 설치) 지울 수 있는 우리 파일 목록.
  !macro SSAK_GUARD_DELETE_KNOWN_FILES
    Delete "$INSTDIR\chrome_100_percent.pak"
    Delete "$INSTDIR\chrome_200_percent.pak"
    Delete "$INSTDIR\d3dcompiler_47.dll"
    Delete "$INSTDIR\dxcompiler.dll"
    Delete "$INSTDIR\electron_wer.dll"
    Delete "$INSTDIR\ffmpeg.dll"
    Delete "$INSTDIR\icudtl.dat"
    Delete "$INSTDIR\libEGL.dll"
    Delete "$INSTDIR\libGLESv2.dll"
    Delete "$INSTDIR\LICENSE.electron.txt"
    Delete "$INSTDIR\LICENSES.chromium.html"
    Delete "$INSTDIR\resources.pak"
    Delete "$INSTDIR\snapshot_blob.bin"
    Delete "$INSTDIR\v8_context_snapshot.bin"
    Delete "$INSTDIR\vk_swiftshader.dll"
    Delete "$INSTDIR\vk_swiftshader_icd.json"
    Delete "$INSTDIR\vulkan-1.dll"
    ${If} $ssakGuardUnLocalesSafe == "1"
      Delete "$INSTDIR\locales\ko.pak"
      Delete "$INSTDIR\locales\en-US.pak"
    ${EndIf}
    ${If} $ssakGuardUnResourcesSafe == "1"
      Delete "$INSTDIR\resources\app.asar"
      Delete "$INSTDIR\resources\app-update.yml"
      Delete "$INSTDIR\resources\elevate.exe"
    ${EndIf}
  !macroend

  Function un.ssakGuardRemoveInstalledFiles
    ; 설치 폴더 자체가 링크/정션이면 안쪽 파일을 지우지 않는다.
    StrCpy $ssakGuardUnPathIn "$INSTDIR"
    Call un.ssakGuardIsReparsePoint
    ${If} $ssakGuardUnOut == "1"
      DetailPrint "설치 폴더가 링크 또는 정션이어서 설치 파일을 지우지 않습니다."
      Return
    ${EndIf}

    ; 우리 실행 파일·제거 관리자·아이콘은 목록과 상관없이 지운다.
    Delete "$INSTDIR\${PRODUCT_FILENAME}.exe"
    Delete "$INSTDIR\Uninstall ${PRODUCT_FILENAME}.exe"
    Delete "$INSTDIR\uninstallerIcon.ico"

    ; 앱 폴더가 링크/정션이면 그 안의 파일을 지우지 않는다.
    StrCpy $ssakGuardUnResourcesSafe "1"
    StrCpy $ssakGuardUnPathIn "$INSTDIR\resources"
    Call un.ssakGuardIsReparsePoint
    ${If} $ssakGuardUnOut == "1"
      StrCpy $ssakGuardUnResourcesSafe "0"
    ${EndIf}
    StrCpy $ssakGuardUnLocalesSafe "1"
    StrCpy $ssakGuardUnPathIn "$INSTDIR\locales"
    Call un.ssakGuardIsReparsePoint
    ${If} $ssakGuardUnOut == "1"
      StrCpy $ssakGuardUnLocalesSafe "0"
    ${EndIf}

    ; 빌드할 때 만든 설치 파일 목록에 있는 파일만 지운다. 사용자가 넣은 파일은 남긴다.
    StrCpy $ssakGuardUnRead "0"
    StrCpy $ssakGuardUnManifest "$INSTDIR\${SSAK_GUARD_MANIFEST_RELATIVE_PATH}"
    ${If} ${FileExists} "$ssakGuardUnManifest"
      FileOpen $0 "$ssakGuardUnManifest" r
      ${If} $0 != ""
        StrCpy $ssakGuardUnRead "1"
        ${Do}
          FileReadUTF16LE $0 $1
          ${If} $1 == ""
            ${Break}
          ${EndIf}
          Push $1
          Call un.ssakGuardStripEol
          Pop $1
          ${If} $1 == ""
            ${Continue}
          ${EndIf}
          StrCpy $2 $1 1
          ${If} $2 == "#"
            ${Continue}
          ${EndIf}
          StrCpy $ssakGuardUnRelPath "$1"
          Call un.ssakGuardIsSafeRelativePath
          ${If} $ssakGuardUnOut != "1"
            ${Continue}
          ${EndIf}
          StrCpy $3 $1 10
          ${If} $3 == "resources\"
            ${If} $ssakGuardUnResourcesSafe != "1"
              ${Continue}
            ${EndIf}
          ${Else}
            StrCpy $3 $1 8
            ${If} $3 == "locales\"
              ${If} $ssakGuardUnLocalesSafe != "1"
                ${Continue}
              ${EndIf}
            ${EndIf}
          ${EndIf}
          Delete "$INSTDIR\$1"
        ${Loop}
        FileClose $0
      ${EndIf}
    ${EndIf}
    ${If} $ssakGuardUnRead != "1"
      !insertmacro SSAK_GUARD_DELETE_KNOWN_FILES
    ${EndIf}

    Delete "$ssakGuardUnManifest"

    ; 비어 있을 때만 폴더를 지운다. 사용자 파일이 남으면 폴더도 남는다.
    ${If} $ssakGuardUnLocalesSafe == "1"
      RMDir "$INSTDIR\locales"
    ${EndIf}
    ${If} $ssakGuardUnResourcesSafe == "1"
      RMDir "$INSTDIR\resources"
    ${EndIf}
    RMDir "$INSTDIR"
  FunctionEnd

  !macro customRemoveFiles
    Call un.ssakGuardRemoveInstalledFiles
  !macroend
!endif

; 앱 실행 중 확인 앞에 검사를 끼워 넣는다. 설치 관리자에서는 옛 제거기를 부르기 직전에도 한 번 더 본다.
!macro customCheckAppRunning
  !insertmacro IS_POWERSHELL_AVAILABLE
  !ifndef BUILD_UNINSTALLER
    !insertmacro SSAK_GUARD_CHECK_BEFORE_UNINSTALL
  !endif
  !insertmacro _CHECK_APP_RUNNING
!macroend
