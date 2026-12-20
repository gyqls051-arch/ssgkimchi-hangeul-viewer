!define SSAK_SAFE_FILE_SCRIPT "${__FILEDIR__}\safe-installed-files.ps1"

!macro SSAK_RUN_FILE_GUARD MODE
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File /oname=ssak-safe-installed-files.ps1 "${SSAK_SAFE_FILE_SCRIPT}"
  File /oname=ssak-owned-files.json "$%SSAK_NSIS_OWNED_FILES%"
  StrCpy $9 "$INSTDIR"
  System::Call 'kernel32::SetEnvironmentVariableW(w "SSAK_INSTALL_GUARD_ROOT", w r9) i.r8'
  ${If} $8 != 0
    nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -File "$PLUGINSDIR\ssak-safe-installed-files.ps1" -Mode ${MODE} -Manifest "$PLUGINSDIR\ssak-owned-files.json"'
    Pop $8
    Pop $9
    System::Call 'kernel32::SetEnvironmentVariableW(w "SSAK_INSTALL_GUARD_ROOT", p 0)'
  ${Else}
    StrCpy $8 1
  ${EndIf}
!macroend

!macro SSAK_CHECK_INSTALL_DESTINATION
  ReadRegStr $0 HKCU "${UNINSTALL_REGISTRY_KEY}" UninstallString
  ${If} $0 != ""
    StrCpy $8 1
  ${Else}
    !ifdef UNINSTALL_REGISTRY_KEY_2
      ReadRegStr $0 HKCU "${UNINSTALL_REGISTRY_KEY_2}" UninstallString
    !endif
    ${If} $0 != ""
      StrCpy $8 1
    ${Else}
      !insertmacro SSAK_RUN_FILE_GUARD CheckInstall
    ${EndIf}
  ${EndIf}
  ${If} $8 != 0
    ${IfNot} ${Silent}
      MessageBox MB_OK|MB_ICONSTOP "기존 설치나 설치 폴더의 파일을 안전하게 보존할 수 있는지 확인하지 못했습니다. 설치 폴더의 파일을 먼저 다른 위치에 복사하고 지원 안내를 확인해 주세요." /SD IDOK
    ${EndIf}
    SetErrorLevel 87
    Quit
  ${EndIf}
!macroend

!macro customRemoveFiles
  !insertmacro SSAK_RUN_FILE_GUARD RemoveOwned
  ${If} $8 != 0
    SetErrorLevel 87
    Abort "설치 파일의 소유 관계를 확인할 수 없습니다. 파일은 그대로 두었습니다."
  ${EndIf}
!macroend
