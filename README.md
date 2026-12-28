# 싹싹뷰어

한글(HWP/HWPX)·PDF·Word·Excel·PowerPoint(PPTX)을 한 창에서 보는 **Windows 데스크톱 멀티포맷 문서 뷰어**(옛 이름: 싹싹김치 한글뷰어)입니다. 편집보다 보기에 집중합니다.

문서 내용은 앱 안에서 로컬로 렌더링되며 현재 애플리케이션 코드는 문서를 서버에 업로드하지 않습니다. 텔레메트리는 구현되어 있지 않습니다. 설치본은 시작할 때 GitHub Releases에서 최신 버전 정보를 한 번 확인하며, 업데이트 창의 **시작할 때 새 버전 확인** 을 끄면 시작할 때 인터넷에 요청하지 않습니다. 화면 아래 광고 배너는 앱에 들어 있는 그림이라 인터넷을 쓰지 않습니다. 문서의 절대 HTTPS 링크는 사용자의 확인을 받은 뒤 기본 브라우저에서 열 수 있습니다. 자세한 내용은 [개인정보 및 로컬 데이터 안내](PRIVACY.md)를 확인하세요.

## 설치 (Windows 10/11 x64)

[**GitHub 최신 릴리스에서 설치 파일 다운로드**](https://github.com/gyqls051-arch/ssgkimchi-hangeul-viewer/releases/latest) 후 `ssgkimchi-hangeul-viewer-*-setup.exe`를 실행합니다. 버전 번호가 없는 `ssgkimchi-hangeul-viewer-setup.exe`는 홈페이지의 고정 주소용으로 올린 같은 파일입니다.

> **현재 배포본에는 코드 서명이 없습니다**(`release-policy.json`의 `windows.signing: false`). 그래서 Windows가 게시자를 확인할 수 없다는 경고를 보일 수 있습니다. 설치 파일은 위 공식 릴리스 페이지에서만 받고, 같은 페이지의 `SHA256SUMS`와 값이 다르면 실행하지 마세요(고정 이름 파일은 버전 번호가 있는 설치 파일의 값과 비교). PowerShell에서 `Get-FileHash .\파일이름.exe`로 값을 확인할 수 있습니다.

## 업데이트

0.2.6부터 앱 안에서 설치 파일을 받아 업데이트할 수 있습니다. 사용자가 누르기 전에는 받거나 설치하지 않습니다. 0.2.5 이하는 공식 배포 페이지의 설치 파일을 한 번 실행해 주세요.

1. 시작할 때 새 버전이 있으면 제목줄 아래에 한 줄로 알립니다. 제목줄의 **업데이트** 또는 메뉴 → **업데이트 확인…** 으로 직접 확인할 수도 있습니다.
2. 알림에서 변경 내용을 보거나, **7일 동안 안 보기**, **이 버전 건너뛰기** 를 고를 수 있습니다. 직접 확인한 결과는 이 설정과 상관없이 보여 줍니다.
3. 시작할 때의 확인은 업데이트 창(메뉴 → **새 버전 알림 설정…**)에서 끌 수 있습니다. 기본은 켜짐입니다.
4. 새 버전이 있으면 업데이트 창에서 받고 설치합니다. 받은 파일은 서명된 목록(Ed25519)의 크기·SHA256과 맞을 때만 설치합니다. 앱 안에서 받을 수 없으면 **공식 배포 페이지 열기** 로 이동해 설치 파일을 받습니다.
5. 설치 파일을 실행하면 기존 설치 위에 안전하게 전환합니다. 기존 제거 프로그램을 직접 실행하지 않으며, 덮어쓰기 전 파일과 레지스트리 값은 `%LOCALAPPDATA%\SsakKimchi\InstallBackup`에 백업합니다. 자세한 내용은 [안전한 업데이트와 복구](docs/안전한-업데이트.md)를 확인하세요.

## 지원 포맷

| 포맷 | 확장자 | 렌더 엔진 | 라이선스/검토 상태 |
|------|--------|-----------|--------------------|
| 한글 | `.hwp` `.hwpx` | [rhwp](https://github.com/edwardkim/rhwp) (Rust+WASM) | MIT; WASM에 들어간 Rust 크레이트 목록·라이선스 전문 수록 |
| PDF | `.pdf` | PDF.js | Apache-2.0; Foxit/Liberation 글꼴과 PDFium·OpenJPEG 그림 디코더 조건 별도 |
| Word | `.docx` | docx-preview | Apache-2.0 |
| Excel | `.xlsx` | SheetJS | Apache-2.0 |
| PowerPoint | `.pptx` | [@silurus/ooxml](https://github.com/yukiyokotani/office-open-xml-viewer) (Rust+WASM, Canvas) | MIT; WASM Rust 크레이트 목록·전문 및 LibreOffice 도형 프리셋(MPL-2.0) 고지 수록 |

구형 `.ppt` 파일은 직접 미리보기를 지원하지 않으며, 열면 안내와 함께 Windows에 연결된 기본 프로그램으로 여는 단추를 보여 줍니다. 구형 `.doc`, `.xls`도 지원하지 않습니다. 프로그램 생성 방식이 비표준이거나 손상된 문서는 인식하지 못하거나 원본과 다르게 보일 수 있습니다. 정확한 서드파티 조건과 알려진 범위 한계는 [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) 및 [법률 검토 상태](LEGAL_REVIEW.md)를 확인하세요.

## 주요 기능

- 드래그 앤 드롭, 파일 열기, Windows "연결 프로그램"에서 골라 열기(기본 프로그램은 바꾸지 않음); 모든 메인 프로세스 열기 경로에서 동일한 파일 검증 적용
- 페이지 연속 스크롤, 가시영역 렌더링, 줌(너비 맞춤/확대/축소/Ctrl+휠)
- PDF 문서 내 텍스트 검색·썸네일, Excel 시트 탭
- 새 버전 확인과 앱 안 다운로드·설치, 공식 배포 페이지 안내
- 최대 12개의 최근 파일 메타데이터와 창 크기·위치를 로컬에 저장. 한글·PDF·PowerPoint(PPTX)는 보던 쪽과 배율도 함께 기억해 다시 열면 그 자리로 돌아감

현재 버전은 가상화된 전체 문서의 정확한 출력을 보장하지 못하므로 인쇄를 지원하지 않습니다.

## 보안 설계

- Electron `sandbox`, `contextIsolation`, `nodeIntegration: false`와 제한적인 Content Security Policy
- 프로덕션 렌더러를 커스텀 `app://` 표준 보안 프로토콜로 제공하여 번들된 워커·CMap·글꼴·그림 디코더를 로드
- 렌더러에는 최근 파일의 절대 경로를 노출하지 않고, 메인 프로세스에서 확장자·크기·정규 파일 여부를 검증
- HWP SVG와 DOCX 렌더 결과를 DOMPurify로 정화. XLSX는 HTML을 만들지 않고 셀 값을 글자로만 표시
- DOCX는 Shadow DOM 안에 그리고, 스타일에서 외부 주소·`@import`·화면 고정 배치를 제거해 문서의 모양이 앱 화면으로 새지 않게 함
- 새 창, 임의 탐색, 다운로드와 권한 요청을 차단하고 문서의 절대 HTTPS 링크만 네이티브 확인 후 외부 브라우저로 전달
- 앱 안 업데이트는 앱에 들어 있는 공개키로 서명(Ed25519)을 확인한 목록만 믿고, 받은 설치 파일의 크기·SHA256·버전·앱 이름을 확인한 뒤 설치. Windows 코드 서명(Authenticode)과는 별개이며 현재 설치 파일에는 코드 서명이 없음

보안 문제를 포함한 지원 범위와 공개 이슈 작성 시 주의사항은 [SUPPORT.md](SUPPORT.md)를 확인하세요.

## 개발

```bash
npm install            # 의존성 및 Electron 바이너리 설치
npm run dev            # 개발 실행(HMR)
npm run typecheck      # main/renderer 타입 검사
npm run test           # Vitest 단위 테스트
npm run test:e2e       # 빌드 후 Playwright E2E
npm run build          # 프로덕션 번들
npm run build:win      # NSIS Windows 설치 파일(release/, 현재 정책은 미서명)
npm run compliance     # 고지와 SBOM 재생성
npm run compliance:check # 결정적 생성물·문서 검증
npm run check:identity   # v0.2.2 이후 커밋의 작성자·커미터 확인
npm run verify:release # 릴리스 아티팩트 prepare/verify 도구
```

> VS Code 통합 터미널처럼 `ELECTRON_RUN_AS_NODE=1`을 상속하는 환경에서도 개발 명령이 동작하도록 `scripts/electron-vite.mjs` 래퍼가 해당 변수를 제거합니다.

### 컴플라이언스 생성·검증

생성기는 Node 내장 모듈만 사용하며 네트워크 요청 없이 현재 `package-lock.json`과 `node_modules`를 읽습니다.

```bash
node scripts/generate-third-party-notices.mjs --check
node scripts/generate-sbom.mjs --check
node scripts/verify-compliance.mjs
```

`--check`는 새로 계산한 내용을 체크인된 파일과 바이트 단위로 비교합니다. [SBOM](sbom.cdx.json)은 보수적인 프로덕션 lockfile 폐쇄와 배포되는 Electron을 포함하지만, 실제 설치 파일의 바이트 단위 목록은 아닙니다. Chromium 내부 구성요소의 범위 한계는 생성물에 명시되어 있습니다.

`@rhwp/core` WASM과 `@silurus/ooxml` PPTX WASM의 Rust 크레이트 목록은 각각 `compliance/rhwp-core-crates.json`, `compliance/silurus-ooxml-crates.json`에 있습니다. 버전을 바꾸면 인터넷이 되는 환경에서 `node scripts/collect-rhwp-crates.mjs` / `node scripts/collect-silurus-crates.mjs`로 다시 모아야 하며, 버전이나 WASM·고지 해시가 다르면 생성기가 실패합니다.

### 릴리스에 올리는 글꼴 소스

설치 파일에 들어 있는 Liberation Sans 글꼴(GPL v2 + 글꼴 예외)의 소스 묶음을 v0.2.4부터 같은 릴리스에 함께 올립니다. 파일 이름, 주소, 크기, SHA-256은 `scripts/compliance-lib.mjs`의 `LIBERATION` 한 곳에 있습니다. 릴리스 작업이 그 주소에서 받아 대조하며, 없거나 다르면 게시하지 않습니다. 이 검사를 건너뛰지 못하게 `electron-builder`로 직접 게시하려 하면 `scripts/block-direct-publish.cjs`가 실행을 멈춥니다. 로컬에서 릴리스 묶음을 만들 때는 받아 둔 파일을 넘깁니다.

```bash
npm run verify:release -- prepare --tag v<버전> --sha <커밋> --font-source <소스 묶음 경로>
```

## 아키텍처

```text
src/
  main/      윈도우·메뉴·보안·IPC·파일 IO·app:// 프로토콜·로컬 상태
  preload/   contextBridge 허용 API
  renderer/  React UI
    viewers/ 포맷 레지스트리와 포맷별 뷰어
    lib/     포맷 감지·가시영역 도우미·로거
    shell/   툴바·드롭 영역·오류 경계
  shared/    main과 renderer가 함께 쓰는 ZIP 검사·열기 실패 분류
```

새 포맷은 뷰어 구현과 `viewers/registry.ts` 등록을 함께 추가합니다.

## 라이선스와 배포 검토

저장소 코드는 [싹싹김치 프리웨어 라이선스](LICENSE) 아래 제공됩니다: `Copyright (c) 2026 싹싹김치`. 무료 사용과 원본 그대로의 전달은 허용되나 유료 재판매·변조 배포·제작자 사칭은 금지됩니다. 서드파티 구성요소에는 각자의 조건이 적용됩니다.

- [서드파티 고지](THIRD_PARTY_NOTICES.txt)
- [Liberation Sans 글꼴 라이선스와 소스 안내](LIBERATION_FONTS_LICENSE.txt)
- [화면 글꼴(Pretendard) 라이선스](PRETENDARD_FONT_LICENSE.txt)
- [CycloneDX 1.6 SBOM](sbom.cdx.json)
- [개인정보 및 로컬 데이터 안내](PRIVACY.md)
- [지원 안내](SUPPORT.md)
- [배포 전 법률·권리 검토 상태](LEGAL_REVIEW.md)
- [비운영 EULA 템플릿](EULA.template.md)

`LEGAL_REVIEW.md`에 남은 항목은 기술 생성물만으로 승인되지 않습니다. 실제 권리자 확인과 법률 승인은 저장소 밖에서 별도로 완료해야 합니다.
