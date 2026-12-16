'use strict'

/**
 * electron-builder 가 GitHub 에 직접 올리지 못하게 막는다(electron-builder.yml 의 extends).
 * 직접 올리면 글꼴 소스 묶음·체크섬·출처 검사를 모두 건너뛴다. 게시는 release.yml 만 한다.
 * publish 설정은 앱 안의 app-update.yml 과 latest.yml 을 만드는 데 필요해서 지울 수 없다.
 *
 * 설정을 읽을 때마다 실행되므로 `--publish never` 를 분명히 적은 포장만 통과시킨다.
 * 적지 않으면 CI·태그·npm release 에서 electron-builder 가 스스로 게시를 켤 수 있다.
 */
const args = process.argv.slice(2)
const policies = args.flatMap((argument, index) => {
  const match = /^(?:--publish|-p)(?:=(.*))?$/u.exec(argument)
  return match ? [match[1] ?? args[index + 1]] : []
})
const packagingOnly =
  !args.includes('publish') &&
  !args.some((argument) => /^-p[^=]/u.test(argument)) &&
  policies.length > 0 &&
  policies.every((policy) => policy === 'never')

if (!packagingOnly) {
  throw new Error(
    'electron-builder 로 직접 게시할 수 없습니다. 글꼴 소스와 체크섬 검사를 거치는 .github/workflows/release.yml 로만 게시합니다. ' +
      '설치 파일만 만들려면 npm run package:win 을 쓰세요(--publish never 필요).'
  )
}

module.exports = {}
