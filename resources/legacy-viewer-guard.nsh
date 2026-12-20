; 뷰어 0.2.5(및 이전)가 남긴 옛 실행 파일·옛 제거기는 출처(파일 속성 ProductName)를
; 확인한 경우에만 새 설치 성공 뒤 분리한다. 확인할 수 없으면 지우지 않고 설치를 안전하게 멈춘다.

!macro SSGKIMCHI_READ_PRODUCT_NAME FILE
  StrCpy $R9 "none"
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  Push $6
  Push $7
  Push $8
  Push $9
  Push $R1
  Push $R2
  Push $R3
  Push $R4
  Push $R5
  Push $R6
  Push $R7
  Push $R8

  StrCpy $0 "${FILE}"
  System::Call 'version::GetFileVersionInfoSizeW(w "$0", *i .R1) i.R2'
  ${if} $R2 > 0
    System::Alloc $R2
    Pop $R4
    System::Call 'version::GetFileVersionInfoW(w "$0", i 0, i $R2, p R4) i.R5'
    ${if} $R5 != 0
      System::Call 'version::VerQueryValueW(p R4, w "\VarFileInfo\Translation", *p .R6, *i .R7) i.R8'
      ${if} $R8 != 0
        System::Call '*$R6(&i2 .R1, &i2 .R2)'
        IntFmt $R3 "%x" $R1
        StrLen $R5 $R3
        ${if} $R5 == 1
          StrCpy $R3 "000$R3"
        ${elseIf} $R5 == 2
          StrCpy $R3 "00$R3"
        ${elseIf} $R5 == 3
          StrCpy $R3 "0$R3"
        ${endif}
        IntFmt $R5 "%x" $R2
        StrLen $R6 $R5
        ${if} $R6 == 1
          StrCpy $R5 "000$R5"
        ${elseIf} $R6 == 2
          StrCpy $R5 "00$R5"
        ${elseIf} $R6 == 3
          StrCpy $R5 "0$R5"
        ${endif}
        StrCpy $0 "\StringFileInfo\$R3$R5\ProductName"
        System::Call 'version::VerQueryValueW(p R4, w "$0", *p .R6, *i .R7) i.R8'
        ${if} $R8 != 0
          System::Call 'kernel32::lstrcpynW(w .R9, p R6, i 260)'
        ${endif}
      ${endif}
    ${endif}
    ${if} $R4 != 0
      System::Free $R4
    ${endif}
  ${endif}

  Pop $R8
  Pop $R7
  Pop $R6
  Pop $R5
  Pop $R4
  Pop $R3
  Pop $R2
  Pop $R1
  Pop $9
  Pop $8
  Pop $7
  Pop $6
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
!macroend

; OUT_FLAG 에 "1" 이면 이 앱(현재 이름 또는 옛 이름)의 파일로 확인된 것.
!macro SSGKIMCHI_IS_OUR_FILE FILE OUT_FLAG
  StrCpy ${OUT_FLAG} "0"
  ${If} ${FileExists} "${FILE}"
  ${AndIfNot} ${FileExists} "${FILE}\*.*"
    Push $R9
    !insertmacro SSGKIMCHI_READ_PRODUCT_NAME "${FILE}"
    ${If} $R9 == "싹싹뷰어"
    ${OrIf} $R9 == "싹싹김치 한글뷰어"
      StrCpy ${OUT_FLAG} "1"
    ${EndIf}
    Pop $R9
  ${EndIf}
!macroend

!macro SSGKIMCHI_CHECK_LEGACY_FILE FILE
  Push $R8
  !insertmacro SSGKIMCHI_IS_OUR_FILE "${FILE}" $R8
  ${If} ${FileExists} "${FILE}"
  ${AndIf} $R8 != "1"
    Pop $R8
    ${IfNot} ${Silent}
      MessageBox MB_OK|MB_ICONSTOP|MB_SETFOREGROUND "예전 뷰어 파일의 출처를 확인하지 못해 설치를 멈췄습니다. 파일은 그대로 두었습니다. 지원 안내를 확인해 주세요." /SD IDOK
    ${EndIf}
    SetErrorLevel 87
    Quit
  ${EndIf}
  Pop $R8
!macroend

!macro SSAK_PRE_INSTALL_EXTRA_CHECK
  !insertmacro SSGKIMCHI_CHECK_LEGACY_FILE "$INSTDIR\${SSGKIMCHI_LEGACY_EXECUTABLE_FILENAME}"
  !insertmacro SSGKIMCHI_CHECK_LEGACY_FILE "$INSTDIR\${SSGKIMCHI_LEGACY_UNINSTALL_FILENAME}"
!macroend

!macro SSGKIMCHI_DELETE_LEGACY_IF_OURS FILE
  Push $R8
  !insertmacro SSGKIMCHI_IS_OUR_FILE "${FILE}" $R8
  ${If} $R8 == "1"
    ClearErrors
    SetFileAttributes "${FILE}" NORMAL
    Delete "${FILE}"
    ${If} ${FileExists} "${FILE}"
      ${IfNot} ${Silent}
        MessageBox MB_OK|MB_ICONSTOP|MB_SETFOREGROUND "예전 뷰어 제거 파일을 정리하지 못해 설치를 멈췄습니다. 백업 폴더의 restore.cmd로 되돌리거나 파일 잠금을 푼 뒤 다시 설치해 주세요." /SD IDOK
      ${EndIf}
      SetErrorLevel 87
      Quit
    ${EndIf}
  ${EndIf}
  Pop $R8
!macroend
