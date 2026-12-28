import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { normalizeDocView } from '../shared/docView'
import { DEFAULT_UPDATE_PREFS, normalizeUpdatePrefs } from '../shared/updatePrefs'
import type { DocView, RecentItem, UpdatePrefs } from '../preload/api'

/** userData 아래 JSON 파일 경로 */
const filePath = (name: string): string => join(app.getPath('userData'), name)

async function readJsonUnknown(name: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(filePath(name), 'utf8')) as unknown
  } catch {
    return undefined
  }
}

/** 임의 이름·0600 권한 임시파일에 쓴 뒤 rename한다. */
async function writeJsonAtomic(name: string, data: unknown): Promise<void> {
  const target = filePath(name)
  await mkdir(dirname(target), { recursive: true, mode: 0o700 })
  const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, JSON.stringify(data, null, 2), {
      encoding: 'utf8',
      flag: 'wx',
      mode: 0o600
    })
    await rename(temporary, target)
  } catch (error) {
    await unlink(temporary).catch(() => undefined)
    throw error
  }
}

function writeJsonSync(name: string, data: unknown): void {
  const target = filePath(name)
  mkdirSync(dirname(target), { recursive: true, mode: 0o700 })
  writeFileSync(target, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 })
}

/* ── 최근 파일 ───────────────────────────── */
export interface RecentEntry {
  /** renderer에는 노출해도 경로를 유추할 수 없는 무작위 capability id */
  id: string
  /** main 프로세스에서만 보관하는 canonical absolute path */
  path: string
  name: string
  ext: string
  openedAt: number
  /** 이 문서를 마지막으로 보던 위치 (한글·PDF) */
  view?: DocView
}

export interface NewRecentEntry {
  path: string
  name: string
  ext: string
  openedAt: number
}

const RECENT_FILE = 'recent-files.json'
const RECENT_MAX = 12
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function safeString(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLength && !value.includes('\0')
}

function normalizeRecentList(value: unknown): { entries: RecentEntry[]; changed: boolean } {
  if (!Array.isArray(value)) return { entries: [], changed: value !== undefined }

  const entries: RecentEntry[] = []
  const paths = new Set<string>()
  let changed = false

  for (const candidate of value) {
    if (!candidate || typeof candidate !== 'object') {
      changed = true
      continue
    }
    const item = candidate as Record<string, unknown>
    if (
      !safeString(item.path, 32_768) ||
      !isAbsolute(item.path) ||
      !safeString(item.name, 1_024) ||
      !safeString(item.ext, 32) ||
      typeof item.openedAt !== 'number' ||
      !Number.isFinite(item.openedAt) ||
      item.openedAt < 0
    ) {
      changed = true
      continue
    }

    const canonicalPath = resolve(item.path)
    if (paths.has(canonicalPath)) {
      changed = true
      continue
    }
    paths.add(canonicalPath)

    const id = typeof item.id === 'string' && UUID_PATTERN.test(item.id) ? item.id : randomUUID()
    if (id !== item.id || canonicalPath !== item.path) changed = true
    const view = normalizeDocView(item.view)
    if (!view && item.view !== undefined) changed = true
    entries.push({
      id,
      path: canonicalPath,
      name: item.name,
      ext: item.ext.toLowerCase(),
      openedAt: item.openedAt,
      ...(view ? { view } : {})
    })
    if (entries.length === RECENT_MAX) {
      if (value.length > entries.length) changed = true
      break
    }
  }

  return { entries, changed }
}

async function loadRecent(): Promise<{ entries: RecentEntry[]; changed: boolean }> {
  return normalizeRecentList(await readJsonUnknown(RECENT_FILE))
}

// read/migrate/mutate를 하나의 회복 가능한 큐로 직렬화한다. 각 호출자는 자신의 실패를 받지만,
// tail은 실패를 삼켜 다음 최근 파일 작업이 영구적으로 막히지 않는다.
let recentTail: Promise<void> = Promise.resolve()
function enqueueRecent<T>(operation: () => Promise<T>): Promise<T> {
  const result = recentTail.then(operation)
  recentTail = result.then(
    () => undefined,
    (error: unknown) => {
      console.error('[store] recent-files 작업 실패:', error)
    }
  )
  return result
}

/** 고쳐 쓸 목록. 다른 프로그램이 잠가 읽지 못한 파일을 빈 목록으로 보고 덮어쓰지 않게, 없는 파일만 비었다고 본다. */
async function loadRecentForUpdate(): Promise<RecentEntry[]> {
  let text: string
  try {
    text = await readFile(filePath(RECENT_FILE), 'utf8')
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  try {
    return normalizeRecentList(JSON.parse(text)).entries
  } catch {
    return []
  }
}

function mutateRecent(mutate: (list: RecentEntry[]) => RecentEntry[]): Promise<void> {
  return enqueueRecent(async () => {
    const entries = await loadRecentForUpdate()
    await writeJsonAtomic(RECENT_FILE, mutate(entries).slice(0, RECENT_MAX))
  })
}

export function getRecent(): Promise<RecentEntry[]> {
  return enqueueRecent(async () => {
    const result = await loadRecent()
    if (result.changed) await writeJsonAtomic(RECENT_FILE, result.entries)
    return result.entries
  })
}

/** renderer에 허용된 최소 메타데이터만 반환한다. */
export async function listRecentItems(): Promise<RecentItem[]> {
  const list = await getRecent()
  return list.map(({ id, name, ext, openedAt }) => ({ id, name, ext, openedAt }))
}

export function addRecent(entry: NewRecentEntry): Promise<void> {
  const canonicalPath = resolve(entry.path)
  return mutateRecent((list) => {
    const previous = list.find((item) => item.path === canonicalPath)
    const next: RecentEntry = {
      id: previous?.id ?? randomUUID(),
      path: canonicalPath,
      name: entry.name,
      ext: entry.ext.toLowerCase(),
      openedAt: entry.openedAt,
      ...(previous?.view ? { view: previous.view } : {})
    }
    return [next, ...list.filter((item) => item.path !== canonicalPath)]
  })
}

/** 저장을 기다리지 않고 곧바로 다시 열어도 마지막 위치로 가게 하는 이번 실행의 기억 */
const recentViews = new Map<string, DocView>()

export function removeRecent(id: string): Promise<void> {
  recentViews.clear()
  return mutateRecent((list) => list.filter((entry) => entry.id !== id))
}

/** 최근 목록에 남아 있는 문서의 보기 위치만 기억한다. 목록을 비우면 위치도 함께 지워진다. */
export function saveRecentView(path: string, view: DocView): Promise<void> {
  const canonicalPath = resolve(path)
  recentViews.set(canonicalPath, view)
  return mutateRecent((list) =>
    list.map((entry) => (entry.path === canonicalPath ? { ...entry, view } : entry))
  )
}

/** 문서 열기가 밀린 목록 저장을 기다리지 않도록 큐를 거치지 않고 읽는다. */
export async function getRecentView(path: string): Promise<DocView | undefined> {
  const canonicalPath = resolve(path)
  const remembered = recentViews.get(canonicalPath)
  if (remembered) return remembered
  const { entries } = await loadRecent()
  return entries.find((entry) => entry.path === canonicalPath)?.view
}

export function clearRecent(): Promise<void> {
  recentViews.clear()
  return enqueueRecent(() => writeJsonAtomic(RECENT_FILE, []))
}

/** opaque id를 main-only canonical path로 해석한다. */
export async function resolveRecentId(id: string): Promise<string | null> {
  if (!UUID_PATTERN.test(id)) return null
  const list = await getRecent()
  return list.find((entry) => entry.id === id)?.path ?? null
}

/* ── 창 상태 ─────────────────────────────── */
export interface WindowState {
  width: number
  height: number
  x?: number
  y?: number
  maximized?: boolean
}

const WIN_FILE = 'window-state.json'

function finiteCoordinate(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : undefined
}

export async function getWindowState(): Promise<WindowState> {
  const value = await readJsonUnknown(WIN_FILE)
  if (!value || typeof value !== 'object') return { width: 1200, height: 820 }
  const raw = value as Record<string, unknown>
  const width = finiteCoordinate(raw.width)
  const height = finiteCoordinate(raw.height)
  if (width === undefined || height === undefined || width < 200 || height < 200) {
    return { width: 1200, height: 820 }
  }
  const x = finiteCoordinate(raw.x)
  const y = finiteCoordinate(raw.y)
  return {
    width,
    height,
    ...(x === undefined ? {} : { x }),
    ...(y === undefined ? {} : { y }),
    ...(typeof raw.maximized === 'boolean' ? { maximized: raw.maximized } : {})
  }
}

/** 창 닫기 직전 동기 저장 (종료 레이스로 미저장되는 일이 없게) */
export function saveWindowStateSync(state: WindowState): void {
  try {
    writeJsonSync(WIN_FILE, state)
  } catch {
    /* 저장 실패는 치명적이지 않음 */
  }
}

/* ── 설정 ────────────────────────────────── */
const SETTINGS_FILE = 'settings.json'

/** 새 버전 알림 설정. 파일이 아직 없는 첫 실행은 기본값, 있는데 읽지 못하면 자동 확인을 끈다. */
export async function getUpdatePrefs(): Promise<UpdatePrefs> {
  let value: unknown
  try {
    value = JSON.parse(await readFile(filePath(SETTINGS_FILE), 'utf8')) as unknown
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { ...DEFAULT_UPDATE_PREFS }
    console.error('[store] 설정을 읽지 못해 시작할 때 확인을 끕니다:', error)
  }
  return normalizeUpdatePrefs(value, Date.now())
}

// 빠르게 켜고 꺼도 누른 순서대로 저장되어 마지막 선택이 남는다.
let settingsTail: Promise<void> = Promise.resolve()

export function saveUpdatePrefs(prefs: UpdatePrefs): Promise<void> {
  const result = settingsTail.then(() => writeJsonAtomic(SETTINGS_FILE, prefs))
  settingsTail = result.catch(() => undefined)
  return result
}

/** 종료 직전, 이미 요청한 저장이 모두 끝날 때까지 기다린다. */
export async function flushStore(): Promise<void> {
  await Promise.all([recentTail, settingsTail])
}
