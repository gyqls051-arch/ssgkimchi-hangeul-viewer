import { afterAll, describe, expect, it, vi } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const state = vi.hoisted(() => ({ locked: false, userData: '' }))
vi.mock('electron', () => ({ app: { getPath: () => state.userData } }))
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...actual,
    // 백신·백업 프로그램이 잠근 파일을 읽을 때의 오류
    readFile: (...args: Parameters<typeof actual.readFile>) =>
      state.locked
        ? Promise.reject(Object.assign(new Error('EBUSY'), { code: 'EBUSY' }))
        : actual.readFile(...args)
  }
})
const store = await import('../../src/main/store')

state.userData = mkdtempSync(join(tmpdir(), 'ssgkimchi-locked-'))
afterAll(() => rm(state.userData, { recursive: true, force: true }))

describe('잠긴 최근 목록 파일', () => {
  const entry = (name: string) => ({ path: join(state.userData, name), name, ext: '.pdf', openedAt: 1 })

  it('읽지 못한 목록을 새 항목 하나로 덮어쓰지 않는다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await store.addRecent(entry('하나.pdf'))
    await store.addRecent(entry('둘.pdf'))

    state.locked = true
    await expect(store.addRecent(entry('셋.pdf'))).rejects.toThrow('EBUSY')
    state.locked = false

    expect((await store.listRecentItems()).map(({ name }) => name)).toEqual(['둘.pdf', '하나.pdf'])
    await store.addRecent(entry('셋.pdf'))
    expect(await store.listRecentItems()).toHaveLength(3)
  })
})
