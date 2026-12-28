import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { basename, extname, resolve } from 'node:path'
import { MAX_DOC_BYTES, type OpenedFile } from '../preload/api'
import { PREVIEW_OFF_EXT } from '../shared/openFailure'
import { checkZipDocument, ZIP_EXT } from '../shared/zipGuard'

/** 뷰어가 다루는 확장자 화이트리스트 */
export const ALLOWED_EXT = new Set([
  '.pdf',
  '.hwp',
  '.hwpx',
  '.docx',
  '.xlsx',
  '.pptx'
])

/** 메모리 보호용 상한. 초과 시 거부. (렌더러 드롭 폴백과 공유하는 단일 상수) */
export const MAX_BYTES = MAX_DOC_BYTES

/** 경로는 renderer로 보내지 않고 main 내부 최근 파일 저장에만 사용한다. */
export interface OpenedDocument extends OpenedFile {
  canonicalPath: string
}

interface StableStat {
  dev: bigint
  ino: bigint
  mode: bigint
  size: bigint
  mtimeNs: bigint
  ctimeNs: bigint
  isFile(): boolean
  isSymbolicLink(): boolean
}

function abortError(): Error {
  const error = new Error('파일 열기가 취소되었습니다.')
  error.name = 'AbortError'
  return error
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError()
}

function sameIdentity(left: StableStat, right: StableStat): boolean {
  return left.dev === right.dev && left.ino === right.ino && left.mode === right.mode
}

function sameSnapshot(left: StableStat, right: StableStat): boolean {
  return (
    sameIdentity(left, right) &&
    left.size === right.size &&
    left.mtimeNs === right.mtimeNs &&
    left.ctimeNs === right.ctimeNs
  )
}

/**
 * 경로를 canonical absolute path로 고정하고 descriptor에서 문서를 읽는다.
 * lstat → open(O_NOFOLLOW) → fstat identity를 교차 검증해 교체/심링크 race를 막고,
 * 정확히 한 ArrayBuffer에 읽는 동안 크기·mtime·identity 변화와 추가 byte를 거부한다.
 */
export async function readDoc(path: string, signal?: AbortSignal): Promise<OpenedDocument> {
  throwIfAborted(signal)
  const absolutePath = resolve(path)
  const ext = extname(absolutePath).toLowerCase()
  if (!ALLOWED_EXT.has(ext) && ext !== PREVIEW_OFF_EXT) {
    throw new Error(`지원하지 않는 형식입니다: ${ext || '(확장자 없음)'}`)
  }

  const requestedInfo = (await lstat(absolutePath, { bigint: true })) as StableStat
  if (requestedInfo.isSymbolicLink()) throw new Error('심볼릭 링크는 열 수 없습니다.')
  if (!requestedInfo.isFile()) throw new Error('정규 파일이 아닙니다.')
  if (ext === PREVIEW_OFF_EXT) throw new Error('미리보기를 지원하지 않는 형식입니다.')

  const canonicalPath = await realpath(absolutePath)
  const canonicalInfo = (await lstat(canonicalPath, { bigint: true })) as StableStat
  if (canonicalInfo.isSymbolicLink()) throw new Error('심볼릭 링크는 열 수 없습니다.')
  if (!canonicalInfo.isFile() || !sameSnapshot(requestedInfo, canonicalInfo)) {
    throw new Error('파일 경로가 읽기 전에 변경되었습니다.')
  }

  const noFollow =
    process.platform === 'win32' || typeof constants.O_NOFOLLOW !== 'number'
      ? 0
      : constants.O_NOFOLLOW
  const handle = await open(canonicalPath, constants.O_RDONLY | noFollow)
  try {
    throwIfAborted(signal)
    const openedInfo = (await handle.stat({ bigint: true })) as StableStat
    if (!openedInfo.isFile() || !sameSnapshot(canonicalInfo, openedInfo)) {
      throw new Error('파일이 읽기 전에 변경되었습니다.')
    }
    if (openedInfo.size === 0n) throw new Error('빈 파일입니다.')
    if (openedInfo.size > BigInt(MAX_BYTES)) {
      throw new Error(`파일이 너무 큽니다 (최대 ${Math.floor(MAX_BYTES / 1024 / 1024)}MB).`)
    }

    const size = Number(openedInfo.size)
    const bytes = new ArrayBuffer(size)
    const target = new Uint8Array(bytes)
    let offset = 0

    while (offset < size) {
      throwIfAborted(signal)
      const length = Math.min(1024 * 1024, size - offset)
      const { bytesRead } = await handle.read(target, offset, length, offset)
      throwIfAborted(signal)
      if (bytesRead === 0) throw new Error('파일이 읽는 중 잘리거나 변경되었습니다.')
      offset += bytesRead
    }

    const extra = new Uint8Array(1)
    const { bytesRead: extraBytes } = await handle.read(extra, 0, 1, size)
    throwIfAborted(signal)
    if (extraBytes !== 0) throw new Error('파일 크기가 읽는 중 변경되었습니다.')

    const finalInfo = (await handle.stat({ bigint: true })) as StableStat
    if (!sameSnapshot(openedInfo, finalInfo)) {
      throw new Error('파일이 읽는 중 변경되었습니다.')
    }

    if (ZIP_EXT.has(ext)) await checkZipDocument(bytes, signal)
    throwIfAborted(signal)
    return { name: basename(canonicalPath), ext, bytes, canonicalPath }
  } finally {
    await handle.close()
  }
}
