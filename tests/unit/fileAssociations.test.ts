import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..', '..')
const builder = readFileSync(join(root, 'electron-builder.yml'), 'utf8')
const nsis = readFileSync(join(root, 'resources', 'installer.nsh'), 'utf8')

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
    expect(nsis).toContain('${APP_EXECUTABLE_FILENAME}')
    expect(nsis).toContain('SSGKIMCHI_MARK_LEGACY_PROGID')
    expect(nsis).toContain('SSGKIMCHI_CLEAN_MARKED_LEGACY_PROGID')
    // 설치 방식(나만/모든 사용자)을 바꾸면 다른 레지스트리를 보게 되므로 표시한 방식과 같을 때만 정리한다.
    expect(nsis).toContain('StrCpy ${FLAG} $installMode')
    expect(nsis).toContain('${If} ${FLAG} == $installMode')
    // 설치 시작 때 명령이 우리 실행 파일인지 확인한 표시가 있을 때만 지운다.
    expect(nsis.indexOf('SSGKIMCHI_MARK_LEGACY_PROGID')).toBeLessThan(nsis.indexOf('SSGKIMCHI_CLEAN_MARKED_LEGACY_PROGID'))
  })

  it('보이는 설치 이름·바로가기는 싹싹뷰어이고, productName·appId·설치파일명은 유지하며 대상이 우리 실행 파일인 옛 바로가기만 정리한다', () => {
    expect(builder).toContain('appId: com.ssgkimchi.hangeulviewer')
    expect(builder).toContain('productName: 싹싹김치 한글뷰어')
    expect(builder).toContain('artifactName: ssgkimchi-hangeul-viewer-${version}-setup.exe')
    expect(builder).toContain('shortcutName: 싹싹뷰어')
    expect(builder).toContain('uninstallDisplayName: 싹싹뷰어 ${version}')
    expect(nsis).toContain('Name "싹싹뷰어"')
    expect(nsis).toContain('"FriendlyAppName" "싹싹뷰어"')
    expect(nsis).toContain('SSGKIMCHI_DELETE_OUR_SHORTCUT "$DESKTOP\\싹싹김치 한글뷰어.lnk"')
    expect(nsis).toContain('SSGKIMCHI_DELETE_OUR_SHORTCUT "$SMPROGRAMS\\싹싹김치 한글뷰어.lnk"')
    expect(nsis).toContain('ole32::CoCreateInstance')
    expect(nsis).toContain('${AndIf} $R0 == "$INSTDIR\\${APP_EXECUTABLE_FILENAME}"')
    expect(nsis).not.toContain('Delete "$DESKTOP\\싹싹김치 한글뷰어.lnk"')
    expect(nsis).not.toContain('Delete "$SMPROGRAMS\\싹싹김치 한글뷰어.lnk"')
  })
})
