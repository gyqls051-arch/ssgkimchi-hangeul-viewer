import { expect, it } from 'vitest'
import { normalizeDocView } from '../../src/shared/docView'

const view = { page: 3, offset: 0.5, scale: 1.2, fitWidth: false }

it('올바른 위치는 아는 항목만 남긴다', () => {
  expect(normalizeDocView({ ...view, path: 'C:\\a' })).toEqual(view)
})

it.each([
  null,
  [],
  {},
  { ...view, page: 0 },
  { ...view, page: 1.5 },
  { ...view, offset: 1.1 },
  { ...view, offset: Number.NaN },
  { ...view, scale: 0.1 },
  { ...view, scale: 6 },
  { ...view, fitWidth: 'true' }
])('이상한 값 %j 는 버린다', (value) => expect(normalizeDocView(value)).toBeNull())
