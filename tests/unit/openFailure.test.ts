import { afterAll, describe, expect, it } from 'vitest'
import { mkdtemp, open, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MAX_BYTES, readDoc } from '../../src/main/fileService'
import { describeOpenFailure } from '../../src/shared/openFailure'

const dir = await mkdtemp(join(tmpdir(), 'ssgkimchi-failure-'))
afterAll(() => rm(dir, { recursive: true, force: true }))

/** 문구가 아니라 실제 읽기 실패를 분류하는지 본다. fileService 문구가 바뀌면 여기서 걸린다. */
async function failureOf(name: string, content?: Uint8Array): Promise<{ code: string; detail: string }> {
  const path = join(dir, name)
  if (content) await writeFile(path, content)
  return readDoc(path).then(
    () => {
      throw new Error('열리면 안 되는 파일이 열렸습니다')
    },
    describeOpenFailure
  )
}

describe('열기 실패 원인 분류', () => {
  it('없는 파일', async () => {
    const failure = await failureOf('없음.pdf')
    expect(failure.code).toBe('missing')
    expect(failure.detail).not.toContain(dir)
  })

  it('빈 파일', async () => {
    expect((await failureOf('빈.pdf', new Uint8Array())).code).toBe('empty')
  })

  it('지원하지 않는 확장자', async () => {
    expect((await failureOf('메모.txt', new Uint8Array([1]))).code).toBe('unsupported')
  })

  it('구형 PPT 는 내용과 상관없이 미리보기 없음으로 알리고, 없는 파일은 없다고 한다', async () => {
    expect(await failureOf('발표.PPT', new Uint8Array([1]))).toEqual({ code: 'preview-off', detail: '' })
    expect((await failureOf('없음.ppt')).code).toBe('missing')
  })

  it.each(['ENETUNREACH', 'EIO', 'UNKNOWN', 'ENODEV'])('끊긴 드라이브 오류 %s', (code) => {
    expect(describeOpenFailure(Object.assign(new Error('x'), { code })).code).toBe('unreachable')
  })

  it('용량 초과', async () => {
    const handle = await open(join(dir, '큰.pdf'), 'w')
    await handle.truncate(MAX_BYTES + 1)
    await handle.close()
    expect((await failureOf('큰.pdf')).code).toBe('too-large')
  })

  it('깨진 ZIP 문서 (DOCX·PPTX)', async () => {
    const bytes = new Uint8Array(64)
    bytes.set([0x50, 0x4b, 3, 4])
    expect((await failureOf('깨짐.docx', bytes)).code).toBe('damaged')
    expect((await failureOf('깨짐.pptx', bytes)).code).toBe('damaged')
  })

  it('권한 오류는 경로를 드러내지 않는다', () => {
    const error = Object.assign(new Error('EPERM: C:\\Users\\someone\\a.pdf'), { code: 'EPERM' })
    expect(describeOpenFailure(error)).toEqual({ code: 'denied', detail: 'EPERM' })
  })
})
