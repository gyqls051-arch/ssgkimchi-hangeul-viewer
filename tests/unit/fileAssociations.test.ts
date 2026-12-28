import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..', '..')
const builder = readFileSync(join(root, 'electron-builder.yml'), 'utf8')
const nsis = readFileSync(join(root, 'resources', 'installer.nsh'), 'utf8')
const policy = JSON.parse(readFileSync(join(root, 'release-policy.json'), 'utf8'))
const validateRelease = readFileSync(join(root, 'scripts', 'validate-release.mjs'), 'utf8')
const legalReview = readFileSync(join(root, 'LEGAL_REVIEW.md'), 'utf8')
const mainIndex = readFileSync(join(root, 'src', 'main', 'index.ts'), 'utf8')

const associations = [
  ['hwp', 'Ssgkimchi.HangeulViewer.hwp'],
  ['hwpx', 'Ssgkimchi.HangeulViewer.hwpx'],
  ['pdf', 'Ssgkimchi.HangeulViewer.pdf'],
  ['docx', 'Ssgkimchi.HangeulViewer.docx'],
  ['xlsx', 'Ssgkimchi.HangeulViewer.xlsx'],
  ['pptx', 'Ssgkimchi.HangeulViewer.pptx']
] as const

const legacy = ['한글 문서', '한글 문서(HWPX)', 'PDF 문서', 'Word 문서', 'Excel 문서', 'PowerPoint 문서']

describe('Windows 파일 연결 설치 동작', () => {
  it('electron-builder 의 fileAssociations(확장자 기본값 덮어쓰기)는 쓰지 않는다', () => {
    expect(builder).not.toMatch(/^\s*fileAssociations:/mu)
  })

  it('확장자 기본값은 쓰지 않고 앱 전용 ProgID를 OpenWithProgids에만 등록한다', () => {
    expect(nsis).toContain('WriteRegNone SHELL_CONTEXT "Software\\Classes\\.${EXT}\\OpenWithProgids" "${PROGID}"')
    expect(nsis).not.toContain('WriteRegStr SHELL_CONTEXT "Software\\Classes\\.${EXT}" ""')
    expect(nsis).toContain('WriteRegStr SHELL_CONTEXT "Software\\Classes\\${PROGID}\\shell\\open\\command"')
    for (const [ext, progid] of associations) {
      expect(nsis).toContain(`SSGKIMCHI_REGISTER_OPEN_WITH "${ext}" "${progid}"`)
      expect(nsis).toContain(`SSGKIMCHI_UNREGISTER_OPEN_WITH "${ext}" "${progid}"`)
    }
  })

  it('제거는 앱 전용 ProgID와 그 OpenWithProgids 값만 지운다', () => {
    expect(nsis).toContain('DeleteRegValue SHELL_CONTEXT "Software\\Classes\\.${EXT}\\OpenWithProgids" "${PROGID}"')
    expect(nsis).toContain('DeleteRegKey SHELL_CONTEXT "Software\\Classes\\${PROGID}"')
    expect(nsis).not.toContain('DeleteRegKey SHELL_CONTEXT "Software\\Classes\\.${EXT}"')
  })

  it('공개 0.2.2의 generic ProgID는 전체 경로가 우리 설치 폴더 안일 때만 정리한다', () => {
    for (const name of legacy) expect(nsis).toContain(name)
    expect(nsis).toContain('SSGKIMCHI_CLEAN_LEGACY_PROGID')
    expect(nsis).toContain('SSGKIMCHI_COMMAND_MATCHES_EXE')
    expect(nsis).toContain('ReadRegStr $ssakPrevInstallDir HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation')
    expect(nsis).toContain('ReadRegStr $R2 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation')
    for (const exe of ['${APP_EXECUTABLE_FILENAME}', '${SSGKIMCHI_LEGACY_EXECUTABLE_FILENAME}']) {
      expect(nsis).toContain(`!insertmacro SSGKIMCHI_COMMAND_MATCHES_EXE "${exe}" "$INSTDIR"`)
      expect(nsis).toContain(`!insertmacro SSGKIMCHI_COMMAND_MATCHES_EXE "${exe}" "$ssakPrevInstallDir"`)
      expect(nsis).toContain(`!insertmacro SSGKIMCHI_COMMAND_MATCHES_EXE "${exe}" "$R2"`)
    }
    expect(nsis).toContain('StrCpy $R1 `"${FOLDER}\\${EXEFILENAME}" "%1"`')
    expect(nsis).toContain('StrCpy $R1 `${FOLDER}\\${EXEFILENAME} "%1"`')
    expect(nsis).not.toContain('SSGKIMCHI_COMMAND_ENDS_WITH_APP_EXE')
    expect(nsis).not.toContain('SSGKIMCHI_MARK_LEGACY_PROGID')
    expect(nsis.indexOf('SSGKIMCHI_CLEAN_LEGACY_PROGID "hwp"')).toBeLessThan(nsis.indexOf('SSGKIMCHI_REGISTER_OPEN_WITH "hwp"'))
  })

  it('보이는 이름·실행 파일·바로가기는 싹싹뷰어이고 appId·설치파일명은 유지한다', () => {
    expect(builder).toContain('appId: com.ssgkimchi.hangeulviewer')
    expect(builder).toContain('productName: 싹싹뷰어')
    expect(builder).not.toContain('productName: 싹싹김치 한글뷰어')
    expect(builder).toContain('artifactName: ssgkimchi-hangeul-viewer-${version}-setup.exe')
    expect(builder).toContain('shortcutName: 싹싹뷰어')
    expect(builder).toMatch(/^ {2}uninstallDisplayName: 싹싹뷰어$/mu)
    expect(builder).not.toContain('uninstallDisplayName: 싹싹뷰어 ${version}')
    expect(policy.windows.displayName).toBe('싹싹뷰어')
    expect(policy.windows.productExecutable).toBe('싹싹뷰어.exe')
    expect(validateRelease).toContain('windows.productExecutable === `${displayName}.exe`')
    expect(validateRelease).toContain("requireYamlScalar(builder, 'productName', policyState.windows.displayName)")
    expect(validateRelease).toContain("requireYamlScalar(builder, 'shortcutName', policyState.windows.displayName)")
    expect(validateRelease).toContain("requireYamlScalar(builder, 'uninstallDisplayName', policyState.windows.displayName)")
    expect(nsis).toContain('"FriendlyAppName" "싹싹뷰어"')
    expect(legalReview).toContain('`productName`·실행 파일은 **싹싹뷰어**로 맞추고')
    expect(legalReview).not.toContain('`productName`·`appId`·설정 폴더·업데이트 주소는 기존 값을 유지합니다')
  })

  it('설치 파일이 기본이고 시작 메뉴·바탕화면 바로가기를 만들며 설정 폴더 이름은 유지한다', () => {
    expect(builder).toMatch(/^ {2}oneClick: false$/mu)
    expect(builder).toMatch(/^ {2}perMachine: false$/mu)
    expect(builder).toMatch(/^ {2}createDesktopShortcut: true$/mu)
    expect(builder).toMatch(/^ {2}createStartMenuShortcut: true$/mu)
    expect(mainIndex).toContain("app.setName('싹싹김치 한글뷰어')")
    expect(mainIndex.indexOf('.whenReady()')).toBeGreaterThan(-1)
    expect(mainIndex.indexOf("app.setName('싹싹김치 한글뷰어')")).toBeLessThan(mainIndex.indexOf('.whenReady()'))
  })

  it('현재 사용자 한 가지로만 설치하고 설치 폴더를 고르지 않는다', () => {
    expect(builder).toMatch(/^ {2}allowElevation: false$/mu)
    expect(builder).toMatch(/^ {2}packElevateHelper: false$/mu)
    expect(builder).toMatch(/^ {2}allowToChangeInstallationDirectory: false$/mu)
    // NSIS 매크로 이름은 대소문자를 가리지 않아 multiUserUi.nsh 의 !ifmacrodef customInstallmode 와
    // !insertmacro customInstallMode 가 모두 이 매크로를 찾는다(둘 다 정의하면 already exists 컴파일 오류).
    expect(nsis).toContain('!macro customInstallMode\n  StrCpy $isForceCurrentInstall "1"\n!macroend')
    expect(nsis.match(/^!macro customInstallmode$/imu)).toHaveLength(1)
  })

  it('예전 모든 사용자용 설치나 /allusers 요청을 옛 제거기를 부르기 전에 멈춘다', () => {
    expect(nsis).toContain('!define SSGKIMCHI_EXIT_PER_MACHINE 5')
    const from = nsis.indexOf('!macro customInit')
    const init = nsis.slice(from, nsis.indexOf('!macro customInstall\n', from))
    expect(init).toContain('ReadRegStr $0 HKLM "${UNINSTALL_REGISTRY_KEY}" UninstallString')
    expect(init).toContain(
      '예전에 모든 사용자용으로 설치한 싹싹뷰어가 있어요. 설치 폴더의 파일을 먼저 다른 위치에 복사하고 지원 안내를 확인해 주세요.'
    )
    expect(init).toContain('이 앱은 지금 사용자용으로만 설치할 수 있어요.')
    expect(init).toContain('${If} ${isForAllUsers}')
    expect(init).toContain('${IfNot} ${Silent}')
    expect(init.match(/SetErrorLevel \$\{SSGKIMCHI_EXIT_PER_MACHINE\}/gu)).toHaveLength(2)
    expect(init.indexOf('ReadRegStr $0 HKLM')).toBeLessThan(init.indexOf('SetErrorLevel ${SSGKIMCHI_EXIT_PER_MACHINE}'))
  })

  it('UAC 로 올라간 실행만 옛 제거기를 부르기 전에 막는다(토큰 TokenElevationType 2, 못 읽으면 관리자일 때만)', () => {
    const elev = nsis.match(/!macro SSAK_BLOCK_UAC_ELEVATED EXIT_CODE[\s\S]*?!macroend/u)![0]
    expect(elev).toContain('OpenProcessToken(p r2, i 8, *p .r3)')
    expect(elev).toContain('GetTokenInformation(p r3, i 18, *i .r5, i 4,')
    expect(elev).toContain('CloseHandle(p r3)')
    expect(elev).toMatch(/\$5 == "0"\s+\$\{AndIf\} \$\{UAC_IsAdmin\}\s+StrCpy \$5 "2"/u)
    expect(elev).toContain('관리자 권한 없이 설치해 주세요. 설치 파일을 그냥 두 번 누르면 돼요.')
    expect(elev).toMatch(/\$\{If\} \$5 == "2"[\s\S]*SetErrorLevel \$\{EXIT_CODE\}[\s\S]*Quit/u)
    expect(nsis.replace(elev, '')).not.toContain('UAC_IsAdmin')
    expect(nsis).toMatch(/!macro customInit\n\s+!insertmacro SSAK_BLOCK_UAC_ELEVATED \$\{SSGKIMCHI_EXIT_PER_MACHINE\}\n/u)
  })

  it('UAC 를 끈 PC·기본 Administrator 계정(토큰 값 1)은 막지 않는다', () => {
    expect(nsis).not.toMatch(/\$5 == "1"/u)
  })

  it('HKLM에 설치 위치만 남고 제거 정보가 없으면 막지 않고 현재 사용자 모드로 돌린다', () => {
    const from = nsis.indexOf('!macro customInit')
    const init = nsis.slice(from, nsis.indexOf('!macro customInstall\n', from))
    expect(init).not.toContain('HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation')
    const lastErrorLevel = init.lastIndexOf('SetErrorLevel ${SSGKIMCHI_EXIT_PER_MACHINE}')
    expect(lastErrorLevel).toBeLessThan(init.indexOf('${If} $installMode == "all"'))
    expect(init).toContain('StrCpy $hasPerMachineInstallation "0"')
    expect(init).toContain('StrCpy $hasPerUserInstallation "1"')
    expect(init).toContain('!insertmacro setInstallModePerUser')
  })

  it('등록된 제거기를 실행하기 전에 멈추고 포장 목록을 쓰는 제거기를 구성한다', () => {
    const guard = readFileSync(join(root, 'resources', 'safe-install-guard.nsh'), 'utf8')
    expect(builder).toContain('afterSign: scripts/installed-file-manifest.cjs')
    expect(nsis).toContain('!include "safe-install-guard.nsh"')
    const customInit = nsis.match(/!macro customInit[\s\S]*?!macroend/)?.[0] ?? ''
    expect(customInit).not.toContain('SSAK_PREPARE_INSTALL')
    expect(guard).toMatch(/!macro customCheckAppRunning\s+!insertmacro IS_POWERSHELL_AVAILABLE\s+!insertmacro _CHECK_APP_RUNNING\s+!ifndef BUILD_UNINSTALLER\s+!insertmacro SSAK_PREPARE_INSTALL/)
    expect(nsis).toContain('!include "legacy-viewer-guard.nsh"')
    expect(nsis).toContain('!insertmacro SSGKIMCHI_DELETE_LEGACY_IF_OURS "$INSTDIR\\${SSGKIMCHI_LEGACY_EXECUTABLE_FILENAME}"')
    expect(nsis).toContain('!insertmacro SSGKIMCHI_DELETE_LEGACY_IF_OURS "$INSTDIR\\${SSGKIMCHI_LEGACY_UNINSTALL_FILENAME}"')
    const legacy = readFileSync(join(root, 'resources', 'legacy-viewer-guard.nsh'), 'utf8')
    expect(legacy).toMatch(/!macro SSAK_PRE_INSTALL_EXTRA_CHECK[\s\S]*SSGKIMCHI_CHECK_LEGACY_FILE/)
    expect(legacy).toContain('$R9 == "싹싹뷰어"')
    expect(legacy).toContain('$R9 == "싹싹김치 한글뷰어"')
    expect(legacy).toMatch(/SetErrorLevel 87\s+Quit/)
    expect(guard).toContain('ReadRegStr $0 HKCU "${UNINSTALL_REGISTRY_KEY}" UninstallString')
    expect(guard).toMatch(/SetErrorLevel 87\s+Quit/)
    expect(guard).toMatch(/!macro customRemoveFiles\s+!insertmacro SSAK_RUN_FILE_GUARD RemoveOwned/)
    expect(guard).toContain('-ExecutionPolicy Bypass')
    expect(guard).toContain('${StdUtils.HashFile} $R8 "SHA2-256" "$EXEPATH"')
    expect(guard).toContain('${StdUtils.HashFile} $R7 "SHA2-256" "$R9"')
    expect(guard).toMatch(/\$\{If\} \$R8 != ""\s+\$\{AndIf\} \$R8 == \$R7\s+ClearErrors\s+Delete "\$R9"/)
    expect(guard).toMatch(/!macro customRemoveFiles[\s\S]*!insertmacro SSAK_DELETE_OWN_UNINSTALLER/)
    const filesScript = readFileSync(join(root, 'resources', 'safe-installed-files.ps1'), 'utf8')
    expect(filesScript).toContain('[System.IO.Directory]::Delete($directory, $false)')
    const manifestScript = readFileSync(join(root, 'scripts', 'installed-file-manifest.cjs'), 'utf8')
    expect(manifestScript).toContain("files.push({ path: 'uninstallerIcon.ico'")
    expect(nsis).not.toContain('customCheckAppRunning')
    expect(nsis).not.toContain('RMDir /r')
  })

  it('앱이 가리키는 예전 바로가기를 확인하고 이름만으로 실행 파일을 지우지 않는다', () => {
    expect(nsis).toContain('!define SSGKIMCHI_LEGACY_EXECUTABLE_FILENAME "싹싹김치 한글뷰어.exe"')
    expect(nsis).toContain('!define SSGKIMCHI_LEGACY_UNINSTALL_FILENAME "Uninstall 싹싹김치 한글뷰어.exe"')
    expect(nsis).toContain('SSGKIMCHI_DELETE_OUR_SHORTCUT "$DESKTOP\\싹싹김치 한글뷰어.lnk"')
    expect(nsis).toContain('SSGKIMCHI_DELETE_OUR_SHORTCUT "$SMPROGRAMS\\싹싹김치 한글뷰어.lnk"')
    expect(nsis).toContain('ole32::CoCreateInstance')
    expect(nsis).toContain('${If} $R8 == "$INSTDIR\\${APP_EXECUTABLE_FILENAME}"')
    expect(nsis).toContain('${OrIf} $R8 == "$INSTDIR\\${SSGKIMCHI_LEGACY_EXECUTABLE_FILENAME}"')
    expect(nsis).not.toContain('Delete "$INSTDIR\\${SSGKIMCHI_LEGACY_EXECUTABLE_FILENAME}"')
    expect(nsis).not.toContain('Delete "$INSTDIR\\${SSGKIMCHI_LEGACY_UNINSTALL_FILENAME}"')
    expect(nsis).not.toContain('Delete "$DESKTOP\\싹싹김치 한글뷰어.lnk"')
    expect(nsis).not.toContain('Delete "$SMPROGRAMS\\싹싹김치 한글뷰어.lnk"')
  })
})
