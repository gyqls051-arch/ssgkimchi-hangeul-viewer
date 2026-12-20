import type { OpenFailure, OpenFailureCode } from '../../../preload/api'
import type { DocProblem } from './DocStatus'

const MESSAGES: Record<OpenFailureCode, [cause: string, fix: string]> = {
  missing: [
    '파일이 옮겨졌거나 이름이 바뀌었거나 삭제되었습니다.',
    '파일 위치를 확인한 뒤 다시 열어 주세요. USB나 네트워크 폴더라면 연결 상태도 확인해 주세요.'
  ],
  unreachable: [
    '파일이 있던 드라이브나 네트워크 폴더에 연결할 수 없습니다.',
    'USB·외장 디스크나 네트워크 연결을 확인한 뒤 다시 시도해 주세요. 최근 목록에는 그대로 남아 있습니다.'
  ],
  denied: [
    '이 파일을 읽을 권한이 없거나 다른 프로그램이 파일을 잠그고 있습니다.',
    '파일을 쓰고 있는 프로그램을 닫거나, 문서를 바탕 화면에 복사한 뒤 다시 열어 주세요.'
  ],
  'too-large': [
    '한 번에 열 수 있는 크기(128MB)를 넘었습니다.',
    '문서 안의 그림을 줄여 다시 저장하거나 여러 파일로 나눠 주세요.'
  ],
  unsafe: [
    '압축을 풀면 지나치게 커지는 구조라 안전을 위해 열지 않았습니다.',
    '믿을 수 있는 문서라면 만든 프로그램에서 다시 저장한 파일을 열어 주세요.'
  ],
  encrypted: [
    '암호가 걸린 문서입니다. 이 뷰어는 암호 입력을 지원하지 않습니다.',
    '문서를 만든 프로그램에서 암호를 해제해 저장한 파일을 열어 주세요.'
  ],
  damaged: [
    '파일이 손상되었거나, 암호가 걸렸거나, 확장자와 실제 형식이 다릅니다.',
    '파일을 다시 내려받거나, 문서를 만든 프로그램에서 열어 새로 저장해 주세요.'
  ],
  empty: ['내용이 없는 0바이트 파일입니다.', '파일을 다시 내려받거나 원본을 다시 받아 주세요.'],
  changed: [
    '파일을 읽는 동안 내용이 바뀌었습니다.',
    '저장이나 동기화가 끝난 뒤 다시 시도해 주세요.'
  ],
  'not-regular': [
    '바로가기 성격의 링크이거나 일반 파일이 아닙니다.',
    '원본 문서 파일을 직접 선택해 주세요.'
  ],
  unsupported: [
    '지원하지 않는 형식입니다.',
    '한글(HWP·HWPX), PDF, Word(DOCX), Excel(XLSX), PowerPoint(PPTX) 파일을 열어 주세요.'
  ],
  'preview-off': [
    '최신 PPTX 형식은 이 뷰어에서 바로 열 수 있습니다.',
    'PowerPoint처럼 이 컴퓨터에 연결된 프로그램으로 열거나, PPTX로 다시 저장해 열어 주세요.'
  ],
  'preview-off-self': [
    '이 컴퓨터에서 PPT의 기본 프로그램이 싹싹뷰어로 되어 있어 파일을 열면 같은 화면으로 돌아옵니다.',
    '탐색기에서 파일을 마우스 오른쪽 단추로 누르고 연결 프로그램 > 다른 앱 선택에서 PowerPoint 등을 골라 주세요.'
  ],
  unknown: [
    '파일을 읽는 중 예상하지 못한 문제가 생겼습니다.',
    '다시 시도해도 같으면 파일을 다른 폴더로 복사한 뒤 열어 주세요.'
  ]
}

const NO_PATH_FIX = '파일을 먼저 폴더에 저장한 뒤, 탐색기에서 PowerPoint 같은 프로그램으로 열어 주세요.'

export function openFailureProblem({ code, detail, seq }: OpenFailure): DocProblem {
  const [cause, fix] = MESSAGES[code]
  if (code === 'preview-off' || code === 'preview-off-self') {
    return {
      title: '구형 PowerPoint(PPT) 미리보기는 지원하지 않습니다',
      cause,
      // 압축 파일·메일에서 바로 끌어온 파일은 넘겨줄 위치가 없다.
      fix: seq === undefined ? NO_PATH_FIX : fix,
      previewOff: code === 'preview-off' && seq !== undefined ? 'default-app' : 'guide-only'
    }
  }
  return {
    title: '파일을 열지 못했습니다',
    cause,
    fix,
    detail,
    // 지원하지 않는 형식은 같은 파일을 다시 읽어도 결과가 같으므로 다시 시도 단추를 주지 않는다.
    retry: code !== 'unsupported'
  }
}
