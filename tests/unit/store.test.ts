import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const state = vi.hoisted(() => ({ userData: '' }))
vi.mock('electron', () => ({ app: { getPath: () => state.userData } }))
const store = await import('../../src/main/store')
const { DEFAULT_UPDATE_PREFS } = await import('../../src/shared/updatePrefs')

const root = await mkdtemp(join(tmpdir(), 'ssgkimchi-store-'))
afterAll(() => rm(root, { recursive: true, force: true }))
const settings = (): string => join(state.userData, 'settings.json')

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  state.userData = await mkdtemp(join(root, 'run-'))
  await store.clearRecent()
  await rm(join(state.userData, 'recent-files.json'))
})

describe('새 버전 알림 설정 파일', () => {
  it('설정 파일이 없는 첫 실행은 켜짐', async () => {
    expect(await store.getUpdatePrefs()).toEqual(DEFAULT_UPDATE_PREFS)
  })

  it.each(['{', '', 'null', '[]', '{"autoCheck":false}'])('저장된 내용이 %j 이면 꺼짐', async (content) => {
    await writeFile(settings(), content)
    expect((await store.getUpdatePrefs()).autoCheck).toBe(false)
  })

  it('파일이 있는데 읽지 못하면 꺼짐', async () => {
    await mkdir(settings()) // 폴더를 읽으면 ENOENT 가 아닌 오류가 난다
    expect((await store.getUpdatePrefs()).autoCheck).toBe(false)
  })

  it('빠르게 연속으로 바꿔도 마지막 선택이 남는다', async () => {
    const saves = Array.from({ length: 21 }, (_, index) =>
      store.saveUpdatePrefs({ ...DEFAULT_UPDATE_PREFS, autoCheck: index % 2 === 1 })
    )
    await store.flushStore()
    expect(JSON.parse(await readFile(settings(), 'utf8'))).toMatchObject({ autoCheck: false })
    await Promise.all(saves)
  })

  it('저장 실패는 호출한 쪽에 알리고 다음 저장을 막지 않는다', async () => {
    const off = { ...DEFAULT_UPDATE_PREFS, autoCheck: false }
    await mkdir(settings())
    await expect(store.saveUpdatePrefs(off)).rejects.toThrow()
    await rm(settings(), { recursive: true })
    await store.saveUpdatePrefs(off)
    expect(await store.getUpdatePrefs()).toEqual(off)
  })
})

describe('최근 목록과 보던 위치', () => {
  const path = join(root, '문서.pdf')
  const entry = { path, name: '문서.pdf', ext: '.pdf', openedAt: 1 }
  const view = { page: 7, offset: 0.25, scale: 1.5, fitWidth: false }

  it('다시 열어도 식별자와 위치가 남고, 목록에는 위치·경로가 나가지 않는다', async () => {
    await store.addRecent(entry)
    await store.saveRecentView(path, view)
    const [before] = await store.getRecent()
    await store.addRecent({ ...entry, openedAt: 2 })
    expect(await store.getRecent()).toEqual([{ ...before, openedAt: 2, view }])
    expect(await store.getRecentView(path)).toEqual(view)
    expect(Object.keys((await store.listRecentItems())[0]).sort()).toEqual(['ext', 'id', 'name', 'openedAt'])
  })

  it('목록에 없는 문서의 위치는 저장하지 않는다', async () => {
    await store.saveRecentView(path, view)
    expect(await store.getRecent()).toEqual([])
  })

  it('저장이 끝나기 전에도 마지막 위치를 주고, 목록을 비우면 함께 잊는다', async () => {
    await store.addRecent(entry)
    const saving = store.saveRecentView(path, view)
    expect(await store.getRecentView(path)).toEqual(view)
    await saving
    await store.clearRecent()
    expect(await store.getRecentView(path)).toBeUndefined()
  })

  it('이상한 위치는 버리고 항목은 남긴다', async () => {
    await writeFile(
      join(state.userData, 'recent-files.json'),
      JSON.stringify([{ ...entry, id: 'x', view: { page: -1 } }])
    )
    const [item] = await store.getRecent()
    expect(item.path).toBe(path)
    expect(item.view).toBeUndefined()
  })

  it('고른 항목만 지운다', async () => {
    await store.addRecent(entry)
    await store.addRecent({ ...entry, path: join(root, '둘.pdf'), name: '둘.pdf' })
    const [first] = await store.getRecent()
    await store.removeRecent(first.id)
    expect((await store.getRecent()).map(({ name }) => name)).toEqual(['문서.pdf'])
  })
})
