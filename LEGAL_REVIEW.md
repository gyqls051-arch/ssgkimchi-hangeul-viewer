# 라이선스와 권리 검토 상태

이 문서는 배포 파일에 들어 있는 구성요소와 고지를 기술적으로 확인한 기록입니다. 법률 자문이나 법률 승인이 아니며, 권리자 확인과 법률 승인은 저장소 외부에서 따로 다룹니다.

마지막 확인: 2026-12-17 (v0.2.5)

| 항목 | 현재 처리 |
|------|-----------|
| 앱 코드와 표시 | `LICENSE`(싹싹김치 프리웨어 라이선스)를 적용합니다. 보이는 앱 이름과 `productName`·실행 파일은 **싹싹뷰어**로 맞추고, `appId`·설정 폴더·업데이트 주소는 기존 값을 유지합니다 |
| PPTX 미리보기 | 오너 결정(2026-12-16)으로 제거한 `pptx-preview`와 그 하위 의존성은 계속 배제합니다. 대체 렌더러로 `@silurus/ooxml@0.91.2`(MIT)를 고정 도입했으며, npm tarball의 `LICENSE`·`THIRD_PARTY_NOTICES.md`가 GitHub 원문과 바이트 단위로 일치함을 확인했습니다. 도형 프리셋 데이터(`presets.json`)의 원본인 LibreOffice `presetShapeDefinitions.xml`(MPL-2.0) 고지·원본 주소·MPL-2.0 전문과 `pptx_parser_bg.wasm`에 들어갈 수 있는 Rust 크레이트 76개 전문을 고지와 SBOM에 실었습니다. 구형 `.ppt`는 안내와 기본 프로그램으로 열기만 제공합니다 |
| `@rhwp/core` WASM | 들어갈 수 있는 Rust 크레이트 99개와 라이선스 전문을 고지와 SBOM에 실었습니다. 빌드 기록이 아니라 잠금 파일에서 구한 목록이라 실제보다 넉넉할 수 있습니다 |
| PDF.js 글꼴과 CMap | Foxit 글꼴, Liberation Sans 글꼴, Adobe CMap의 라이선스 원문을 함께 넣습니다 |
| PDF.js 그림 디코더 | 스캔 PDF의 JBIG2·CCITT 그림을 푸는 PDFium 디코더와 JPEG 2000 그림을 푸는 OpenJPEG 디코더(각각 WASM과 JS)를 넣고, 라이선스 원문을 고지와 SBOM에 실었습니다. 앱이 쓰지 않는 `quickjs`와 `qcms`는 넣지 않습니다 |
| Liberation Sans 글꼴 4개 | GPL v2와 글꼴 예외가 적용됩니다. 라이선스 전문은 `LIBERATION_FONTS_LICENSE.txt`에 있고, v0.2.4부터 소스 묶음을 설치 파일과 같은 릴리스에 올립니다. 파일 이름은 `liberation-1.7-fonts-b72da688058b451a9aef8baf0fc1d4ddc49060e5.tar.gz`이고, 원래 주소는 [liberationfonts 저장소](https://github.com/liberationfonts/liberation-1.7-fonts/tree/b72da688058b451a9aef8baf0fc1d4ddc49060e5)입니다. v0.2.2까지의 릴리스에는 이 묶음이 없습니다 |
| 앱 화면 글꼴 | Pretendard Variable 1.3.9(SIL Open Font License 1.1). 전문은 `PRETENDARD_FONT_LICENSE.txt`에 있습니다 |
| Electron과 Chromium | 실행 파일 옆에 두 고지 원문을 그대로 넣고 포장할 때 원본과 대조합니다 |
| 고지를 보는 곳 | 메뉴 → **프로그램 정보 · 라이선스…**, 또는 설치 폴더의 `resources` |
| 상표 | 한글과컴퓨터·Microsoft·Adobe와 제휴 관계가 없습니다 |
| 개인정보 | 앱이 보내는 요청과 저장하는 파일을 `PRIVACY.md`에 적었습니다 |
| 코드 서명 | 현재 배포본에는 코드 서명이 없어 Windows가 게시자를 확인할 수 없습니다 |
| EULA | `EULA.template.md`는 쓰지 않는 템플릿이며 설치 파일에 들어가지 않습니다 |

## 생성물 범위

`THIRD_PARTY_NOTICES.txt`와 `sbom.cdx.json`은 `package-lock.json`, 로컬 `node_modules`, `compliance/rhwp-core-crates.json`, `compliance/silurus-ooxml-crates.json`에서 같은 결과가 나오도록 생성합니다. 설치 파일을 바이트 단위로 분석한 목록은 아니며, 플랫폼별 선택 항목이 더 들어갈 수 있습니다. Chromium 내부 구성요소는 SBOM에 하나씩 펼치지 않고 원문 파일로 대신합니다. SBOM이나 고지가 있다는 사실이 라이선스 적합성이나 법률 승인을 증명하지는 않습니다.

## 확인 명령

```bash
node scripts/generate-third-party-notices.mjs --check
node scripts/generate-sbom.mjs --check
node scripts/verify-compliance.mjs
```
