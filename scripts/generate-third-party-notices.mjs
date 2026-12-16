#!/usr/bin/env node
import {
  FONT_LICENSE_PATH,
  NOTICE_PATH,
  generateFontLicense,
  generateThirdPartyNotices,
  parseCheckMode,
  writeOrCheckGeneratedFile
} from './compliance-lib.mjs'

try {
  const check = parseCheckMode(process.argv.slice(2))
  for (const [path, content] of [
    [NOTICE_PATH, generateThirdPartyNotices()],
    [FONT_LICENSE_PATH, generateFontLicense()]
  ]) {
    const result = writeOrCheckGeneratedFile(path, content, check)
    console.log(`[compliance] ${result.mode} ${result.path} (${result.bytes} bytes)`)
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
