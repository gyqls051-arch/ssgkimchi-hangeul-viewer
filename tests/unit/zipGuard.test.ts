import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { describeOpenFailure } from '../../src/shared/openFailure'
import { checkZipDocument } from '../../src/shared/zipGuard'

/** 항목 하나짜리 ZIP. declared 는 헤더에 적는 압축 해제 크기 */
function zipOf(data: Buffer, declared: number): ArrayBuffer {
  const name = Buffer.from('word/document.xml')
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(8, 8)
  local.writeUInt32LE(data.length, 18)
  local.writeUInt32LE(declared, 22)
  local.writeUInt16LE(name.length, 26)
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE(8, 10)
  central.writeUInt32LE(data.length, 20)
  central.writeUInt32LE(declared, 24)
  central.writeUInt16LE(name.length, 28)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(1, 8)
  end.writeUInt16LE(1, 10)
  end.writeUInt32LE(central.length + name.length, 12)
  end.writeUInt32LE(local.length + name.length + data.length, 16)
  return new Uint8Array(Buffer.concat([local, name, data, central, name, end])).buffer
}

describe('ZIP 문서의 실제 압축 해제 크기', () => {
  const content = Buffer.alloc(1024 * 1024, 'a')
  // 압축률 한도(1,000배)에 걸리지 않게 압축이 덜 되는 내용
  const text = Buffer.from(Array.from({ length: 20_000 }, (_, index) => `${index * 7919}`).join(','))

  it('크기를 작게 속여 적은 압축 폭탄을 안전 한도 초과로 거부한다', async () => {
    const failure = await checkZipDocument(zipOf(deflateRawSync(content), 1_000)).then(
      () => null,
      describeOpenFailure
    )
    expect(failure?.code).toBe('unsafe')
  })

  it('적힌 크기가 맞으면 통과한다', async () => {
    await checkZipDocument(zipOf(deflateRawSync(text), text.length))
  })

  it('압축 자료만 깨진 항목은 여기서 거부하지 않는다', async () => {
    const broken = Buffer.from(deflateRawSync(text)).fill(0xff, 200, 400)
    await checkZipDocument(zipOf(broken, text.length))
  })

  it.each(['sample.docx', 'sample.xlsx', 'sample.pptx', 'sample.hwpx', 'korean-full.pptx'])(
    '정상 문서 %s 를 통과시킨다',
    async (name) => {
      const bytes = await readFile(join(__dirname, '../fixtures', name))
      await checkZipDocument(new Uint8Array(bytes).buffer)
    }
  )
})
