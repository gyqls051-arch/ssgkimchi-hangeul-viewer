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

  it('공개 0.2.2의 generic ProgID는 우리 실행 파일을 가리킬 때만 정리한다', () => {
    for (const name of legacy) expect(nsis).toContain(name)
    expect(nsis).toContain('!insertmacro SSGKIMCHI_COMMAND_ENDS_WITH_APP_EXE "${APP_EXECUTABLE_FILENAME}"')
    expect(nsis).toContain('!insertmacro SSGKIMCHI_COMMAND_ENDS_WITH_APP_EXE "${SSGKIMCHI_LEGACY_EXECUTABLE_FILENAME}"')
    expect(nsis).toContain('SSGKIMCHI_MARK_LEGACY_PROGID')
    expect(nsis).toContain('SSGKIMCHI_CLEAN_MARKED_LEGACY_PROGID')
    // 설치 방식(나만/모든 사용자)을 바꾸면 다른 레지스트리를 보게 되므로 표시한 방식과 같을 때만 정리한다.
    expect(nsis).toContain('StrCpy ${FLAG} $installMode')
    expect(nsis).toContain('${If} ${FLAG} == $installMode')
    // 설치 시작 때 명령이 우리 실행 파일인지 확인한 표시가 있을 때만 지운다.
    expect(nsis.indexOf('SSGKIMCHI_MARK_LEGACY_PROGID')).toBeLessThan(nsis.indexOf('SSGKIMCHI_CLEAN_MARKED_LEGACY_PROGID'))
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
    expect(nsis).toContain('Name "싹싹뷰어"')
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

  it('실행 파일 이름이 바뀐 덮어쓰기 설치에서 옛 대상만 안전하게 정리·교체한다', () => {
    expect(nsis).toContain('!define SSGKIMCHI_LEGACY_EXECUTABLE_FILENAME "싹싹김치 한글뷰어.exe"')
    expect(nsis).toContain('SSGKIMCHI_DELETE_OUR_SHORTCUT "$DESKTOP\\싹싹김치 한글뷰어.lnk"')
    expect(nsis).toContain('SSGKIMCHI_DELETE_OUR_SHORTCUT "$SMPROGRAMS\\싹싹김치 한글뷰어.lnk"')
    expect(nsis).toContain('ole32::CoCreateInstance')
    expect(nsis).toContain('${If} $R8 == "$INSTDIR\\${APP_EXECUTABLE_FILENAME}"')
    expect(nsis).toContain('${OrIf} $R8 == "$INSTDIR\\${SSGKIMCHI_LEGACY_EXECUTABLE_FILENAME}"')
    expect(nsis).toContain('SSGKIMCHI_REFRESH_RENAMED_SHORTCUT $newDesktopLink')
    expect(nsis).toContain('SSGKIMCHI_REFRESH_RENAMED_SHORTCUT $newStartMenuLink')
    expect(nsis).toContain('Delete "$INSTDIR\\${SSGKIMCHI_LEGACY_EXECUTABLE_FILENAME}"')
    expect(nsis).not.toContain('Delete "$DESKTOP\\싹싹김치 한글뷰어.lnk"')
    expect(nsis).not.toContain('Delete "$SMPROGRAMS\\싹싹김치 한글뷰어.lnk"')
  })
})
