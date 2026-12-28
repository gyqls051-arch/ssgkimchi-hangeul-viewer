import { defineConfig } from '@playwright/test'

// 설치된 앱을 실제로 켜서 확인한다. Windows 확인 작업에서만 돌고 보통 시험에는 들어가지 않는다.
export default defineConfig({
  testDir: '.',
  testMatch: '*.check.ts',
  timeout: 120_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']]
})
