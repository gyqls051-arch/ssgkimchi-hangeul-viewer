import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { lstat } from 'node:fs/promises'
import { basename, extname, parse, resolve } from 'node:path'
import { readDoc } from './fileService'
import {
  addRecent,
  clearRecent,
  getRecentView,
  listRecentItems,
  removeRecent,
  resolveRecentId,
  saveRecentView
} from './store'
import { isTrustedIpcEvent, parseExternalHttpsUrl } from './rendererTrust'
import { normalizeDocView } from '../shared/docView'
import { describeOpenFailure, PREVIEW_OFF_EXT } from '../shared/openFailure'
import { readLegalDocument, revealChromiumNotices } from './legal'
import type { OpenedDocumentMessage, OpenFailure } from '../preload/api'

const FILTERS: Electron.FileFilter[] = [
  { name: '지원 문서', extensions: ['hwp', 'hwpx', 'pdf', 'docx', 'xlsx', 'pptx'] },
  { name: '한글 문서', extensions: ['hwp', 'hwpx'] },
  { name: 'PDF', extensions: ['pdf'] },
  { name: 'Microsoft Office', extensions: ['docx', 'xlsx', 'pptx'] }
]

/** 배너가 여는 곳은 이 주소 하나뿐이다. */
export const PROMO_URL = 'https://www.offcut.dev/'
/** 기본 프로그램으로 넘긴 직후 같은 파일이 이 앱으로 되돌아오면 기본 프로그램이 이 앱인 것으로 본다. */
const SELF_DEFAULT_WINDOW_MS = 15_000
const MAX_VIEW_PATHS = 8

interface ActiveOpen {
  generation: number
  controller: AbortController
}

type OpenSource = 'system' | 'dialog' | 'drop' | 'recent'

let openGeneration = 0
let activeOpen: ActiveOpen | null = null
let dialogOpen = false
let lastExternalOpenAt = 0
/** 지금 화면(renderer)이 마지막으로 보낸 취소 번호. 시작 알림에 실어 취소보다 앞선 시작을 가려낸다. */
let rendererCancels = 0
/** 다시 시도용. 지금 화면에 있는 결과(성공·실패)의 경로. renderer 로는 번호만 보낸다. */
let lastOpen: { seq: number; path: string; source: OpenSource } | null = null

/** 연 문서의 번호 → 실제 경로. 새 문서가 열린 뒤 도착하는 이전 문서의 마지막 위치도 제자리에 저장한다. */
const viewPaths = new Map<number, string>()
let lastHandoff: { path: string; at: number } | null = null

function rememberViewPath(seq: number, path: string): void {
  viewPaths.set(seq, path)
  for (const old of viewPaths.keys()) {
    if (viewPaths.size <= MAX_VIEW_PATHS) break
    viewPaths.delete(old)
  }
}

/** 파일이 없는 것과 드라이브·공유 폴더째 보이지 않는 것을 구분한다. */
async function openFailureOf(
  path: string,
  source: OpenSource,
  error: unknown
): Promise<Pick<OpenFailure, 'code' | 'detail'>> {
  const failure = describeOpenFailure(error)
  if (failure.code === 'missing') {
    const connected = await lstat(parse(resolve(path)).root).then(
      () => true,
      () => false
    )
    if (!connected) return { ...failure, code: 'unreachable' }
  }
  if (
    failure.code === 'preview-off' &&
    source === 'system' &&
    lastHandoff?.path === resolve(path) &&
    Date.now() - lastHandoff.at < SELF_DEFAULT_WINDOW_MS
  ) {
    return { ...failure, code: 'preview-off-self' }
  }
  return failure
}

/** 미리보기가 없는 구형 PPT 를 Windows 에 연결된 프로그램으로 넘긴다. 다른 형식은 넘기지 않는다. */
async function openInDefaultApp(path: string): Promise<boolean> {
  const target = resolve(path)
  // 드라이브 글자 뒤의 ':' 는 파일 속 다른 스트림을 가리키므로 넘기지 않는다.
  if (extname(target).toLowerCase() !== PREVIEW_OFF_EXT || target.slice(2).includes(':')) return false
  if (!(await lstat(target)).isFile()) return false
  lastHandoff = { path: target, at: Date.now() }
  const problem = await shell.openPath(target)
  if (problem) console.error('[ipc] 기본 프로그램으로 열기 실패')
  return problem === ''
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

function reportAsyncFailure(scope: string, error: unknown): void {
  console.error(`[ipc] ${scope}:`, error)
}

/** navigation/crash/shutdown 또는 더 최신 renderer fallback 시 진행 중인 read를 무효화한다. */
export function cancelActiveOpen(): void {
  openGeneration += 1
  activeOpen?.controller.abort()
  activeOpen = null
}

/** 화면을 새로 불러오면 renderer 의 취소 번호도 0부터 다시 센다. */
export function resetRendererCancels(): void {
  rendererCancels = 0
}

/**
 * 모든 main 기반 열기 경로의 latest-request-wins 조정자.
 * 경로를 찾아야 하는 열기(최근 파일)도 찾기 전에 번호를 받고 시작을 알려, 닫기·새 열기가 바로 무효화한다.
 * descriptor read가 끝난 뒤에도 generation/window 상태를 재검사하며 canonicalPath는 IPC로 보내지 않는다.
 */
async function emitOpenFile(
  win: BrowserWindow,
  target: string | (() => Promise<string | null>),
  source: OpenSource
): Promise<boolean> {
  if (win.isDestroyed() || win.webContents.isDestroyed()) return false

  const generation = ++openGeneration
  activeOpen?.controller.abort()
  const controller = new AbortController()
  activeOpen = { generation, controller }

  // renderer가 진행 중인 pathless File read를 즉시 stale 처리할 수 있게 결과보다 먼저 알린다.
  win.webContents.send('open-file-start', generation, rendererCancels)

  // 시작을 알린 요청은 결과·실패·취소 중 하나로 반드시 끝을 알린다(화면이 읽는 중에 멈추지 않게).
  const cancelled = (): false => {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send('open-file-cancelled', generation)
    }
    return false
  }

  const stale = (): boolean =>
    controller.signal.aborted ||
    generation !== openGeneration ||
    win.isDestroyed() ||
    win.webContents.isDestroyed()

  let path = typeof target === 'string' ? target : null
  try {
    if (typeof target !== 'string') path = await target()
    // 찾는 동안 닫았거나 다른 문서를 열었으면 읽지 않는다. 목록에서 이미 빠진 항목도 여기서 끝낸다.
    if (path === null || stale()) return cancelled()

    const document = await readDoc(path, controller.signal)
    if (stale()) return cancelled()

    // 위치를 읽지 못해도 문서는 처음부터 보여 준다.
    const view = await getRecentView(document.canonicalPath).catch((error: unknown) => {
      reportAsyncFailure('보던 위치 조회 실패', error)
      return undefined
    })
    if (stale()) return cancelled()

    // main-only canonicalPath를 구조분해로 명시적으로 제거한다.
    const payload: OpenedDocumentMessage = {
      seq: generation,
      name: document.name,
      ext: document.ext,
      bytes: document.bytes,
      ...(view ? { view } : {})
    }
    rememberViewPath(generation, document.canonicalPath)
    lastOpen = { seq: generation, path, source }
    win.webContents.send('open-file', payload)

    void addRecent({
      path: document.canonicalPath,
      name: document.name,
      ext: document.ext,
      openedAt: Date.now()
    }).catch((error: unknown) => reportAsyncFailure('최근 파일 저장 실패', error))
    return true
  } catch (error: unknown) {
    if (isAbort(error) || controller.signal.aborted || generation !== openGeneration) {
      return cancelled()
    }
    if (path === null) {
      reportAsyncFailure('최근 파일 위치 조회 실패', error)
      return cancelled()
    }

    // 잠깐 끊긴 드라이브나 잠긴 파일일 수 있으므로 최근 목록은 건드리지 않는다. 지우는 것은 사용자가 한다.
    const failure = await openFailureOf(path, source, error)
    if (stale()) return cancelled()
    // 검증에 실패한 원본 바이트는 어떤 parser 에도 넘기지 않고 원인만 알린다.
    lastOpen = { seq: generation, path, source }
    win.webContents.send('open-file-failed', {
      seq: generation,
      name: basename(path),
      ...failure
    } satisfies OpenFailure)
    console.warn(`[ipc] 문서 열기 거부(${source}): ${failure.code}`)
    return false
  } finally {
    if (activeOpen?.generation === generation) activeOpen = null
  }
}

/** 파일 연결(더블클릭)·명령행 인자로 들어온 경로 열기 */
export function openPath(win: BrowserWindow, path: string): Promise<boolean> {
  return emitOpenFile(win, path, 'system')
}

/** 열기 다이얼로그 → 선택 시 단일 조정자를 통해 전송 */
export async function openViaDialog(win: BrowserWindow): Promise<void> {
  if (dialogOpen || win.isDestroyed()) return
  dialogOpen = true
  try {
    const result = await dialog.showOpenDialog(win, {
      title: '문서 열기',
      properties: ['openFile'],
      filters: FILTERS
    })
    if (result.canceled || result.filePaths.length === 0 || win.isDestroyed()) return
    await emitOpenFile(win, result.filePaths[0], 'dialog')
  } finally {
    dialogOpen = false
  }
}

/** 사용자 확인을 받은 공개 HTTPS 주소만 기본 브라우저로 연다. */
export async function confirmAndOpenExternal(win: BrowserWindow, value: unknown): Promise<boolean> {
  const url = parseExternalHttpsUrl(value)
  if (!url) return false

  const now = Date.now()
  if (now - lastExternalOpenAt < 2_000) return false

  const result = await dialog.showMessageBox(win, {
    type: 'question',
    title: '외부 링크 열기',
    message: `${url.hostname} 사이트를 기본 브라우저에서 여시겠습니까?`,
    detail: url.href,
    buttons: ['브라우저에서 열기', '열지 않기'],
    defaultId: 1,
    cancelId: 1,
    noLink: true
  })
  if (result.response !== 0 || win.isDestroyed()) return false

  return launchExternal(win, url.href)
}

/** 기본 브라우저를 띄우고, 띄우지 못하면 주소를 보여 준다. 검증된 주소만 넘긴다. */
async function launchExternal(win: BrowserWindow, href: string): Promise<boolean> {
  lastExternalOpenAt = Date.now()
  try {
    await shell.openExternal(href, { activate: true })
    return true
  } catch (error: unknown) {
    reportAsyncFailure('외부 링크 열기 실패', error)
    if (!win.isDestroyed()) {
      await dialog.showMessageBox(win, {
        type: 'error',
        title: '브라우저를 열지 못했습니다',
        message: '기본 브라우저를 실행하지 못했습니다.',
        detail: `Windows 설정에서 기본 브라우저를 확인하거나, 아래 주소를 브라우저에 직접 입력해 주세요.\n\n${href}`,
        buttons: ['닫기'],
        noLink: true
      })
    }
    return false
  }
}

/** 렌더러가 호출할 수 있는 IPC 등록 */
export function registerIpc(getMainWindow: () => BrowserWindow | null): void {
  const trusted = (event: Parameters<typeof isTrustedIpcEvent>[0]): boolean =>
    isTrustedIpcEvent(event, getMainWindow)

  ipcMain.handle('dialog:open', async (event): Promise<void> => {
    if (!trusted(event)) return
    const win = getMainWindow()
    if (win) await openViaDialog(win)
  })

  ipcMain.handle('recent:list', async (event) => {
    if (!trusted(event)) return []
    return listRecentItems()
  })

  ipcMain.handle('recent:open', async (event, id: unknown): Promise<boolean> => {
    if (!trusted(event) || typeof id !== 'string') return false
    const win = getMainWindow()
    return win ? emitOpenFile(win, () => resolveRecentId(id), 'recent') : false
  })

  ipcMain.handle('recent:remove', async (event, id: unknown): Promise<void> => {
    if (!trusted(event) || typeof id !== 'string') return
    await removeRecent(id)
  })

  ipcMain.handle('recent:clear', async (event): Promise<void> => {
    if (!trusted(event)) return
    await clearRecent()
  })

  // pathless renderer File read가 더 최신 의도이면 기존 descriptor read를 중단한다.
  ipcMain.on('open:cancel', (event, cancels: unknown) => {
    if (!trusted(event)) return
    if (Number.isSafeInteger(cancels)) rendererCancels = cancels as number
    cancelActiveOpen()
  })

  // preload의 webUtils.getPathForFile이 실제 OS drag File에서 얻은 경로만 허용한다.
  ipcMain.on('drop:open', (event, path: unknown) => {
    if (!trusted(event) || typeof path !== 'string' || path.length === 0 || path.length > 32_768) {
      return
    }
    const win = getMainWindow()
    if (win) {
      void emitOpenFile(win, path, 'drop').catch((error: unknown) =>
        reportAsyncFailure('드롭 파일 열기 실패', error)
      )
    }
  })

  ipcMain.handle('open-external', async (event, value: unknown): Promise<boolean> => {
    if (!trusted(event)) return false
    const win = getMainWindow()
    return win ? confirmAndOpenExternal(win, value) : false
  })

  // 화면에 있는 문서(번호가 같은 것)를 디스크에서 다시 읽는다. 결과가 아니라 시작 여부를 돌려준다.
  ipcMain.handle('open:retry', (event, seq: unknown): boolean => {
    const win = getMainWindow()
    if (!trusted(event) || !win || !lastOpen || lastOpen.seq !== seq) return false
    void emitOpenFile(win, lastOpen.path, lastOpen.source).catch((error: unknown) =>
      reportAsyncFailure('다시 열기 실패', error)
    )
    return true
  })

  // 화면에 있는 안내(번호가 같은 것)의 파일만 넘긴다. renderer 가 경로를 고를 방법은 없다.
  ipcMain.handle('open:default-app', async (event, seq: unknown): Promise<boolean> => {
    if (!trusted(event) || !lastOpen || lastOpen.seq !== seq) return false
    try {
      return await openInDefaultApp(lastOpen.path)
    } catch (error: unknown) {
      reportAsyncFailure('기본 프로그램으로 열기 실패', describeOpenFailure(error).code)
      return false
    }
  })

  ipcMain.on('view:save', (event, seq: unknown, value: unknown) => {
    const path = viewPaths.get(seq as number)
    const view = normalizeDocView(value)
    if (!trusted(event) || !path || !view) return
    void saveRecentView(path, view).catch((error: unknown) =>
      reportAsyncFailure('보던 위치 저장 실패', error)
    )
  })

  ipcMain.handle('promo:open', async (event): Promise<boolean> => {
    const win = getMainWindow()
    // 두 번 눌러도 창이 여러 개 뜨지 않게 한다.
    if (!trusted(event) || !win || Date.now() - lastExternalOpenAt < 2_000) return false
    return launchExternal(win, PROMO_URL)
  })

  ipcMain.handle('legal:read', async (event, id: unknown): Promise<string | null> =>
    trusted(event) ? readLegalDocument(id) : null
  )

  ipcMain.handle('legal:reveal-chromium', (event): boolean =>
    trusted(event) ? revealChromiumNotices() : false
  )
}
