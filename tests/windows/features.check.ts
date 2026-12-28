import { test } from '@playwright/test'
import { readFileSync } from 'node:fs'

test('엔진 목록', () => {
  const types = readFileSync('node_modules/@rhwp/core/rhwp.d.ts', 'utf8')
  console.log((types.match(/^ {4}\w+\(.*$/gmu) ?? []).filter((line) => /create|insert|export|getText|Text\(|cell|Cell/u.test(line)).join('\n'))
})
