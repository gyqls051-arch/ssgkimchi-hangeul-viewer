'use strict'

/**
 * electron-builder afterPack: 패키징된 앱 폴더에 설치 파일 목록(resources/installed-files.txt)을 만든다.
 * 제거 관리자(ssak-install-guard.nsh)가 이 목록으로 우리가 설치한 파일만 지운다.
 * 다른 싹싹 패밀리 앱도 이 파일과 installed-files.mjs 를 복사하고 electron-builder.yml 에
 * `afterPack: ./scripts/after-pack.cjs` 를 두면 된다.
 */
module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return
  const { writeInstalledFilesManifest } = await import('./installed-files.mjs')
  await writeInstalledFilesManifest(context.appOutDir, {
    productFilename: context.packager.appInfo.productFilename
  })
}
