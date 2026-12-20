import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: 'out/main',
      // 세 앱이 같은 바이트로 쓰는 업데이트 공용 파일(CommonJS)을 main 묶음에 넣는다.
      commonjsOptions: { include: [/publisher-update\.js$/, /node_modules/] }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: { outDir: 'out/preload' }
  },
  renderer: {
    root: 'src/renderer',
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src')
      }
    },
    optimizeDeps: {
      // Vite 7 dev optimizer가 @silurus/ooxml 의 new URL('...wasm', import.meta.url) 경로를 깨뜨리지 않게 제외
      exclude: ['@silurus/ooxml']
    },
    worker: {
      format: 'es'
    },
    plugins: [react()],
    build: {
      outDir: 'out/renderer',
      rollupOptions: {
        input: { index: resolve('src/renderer/index.html') }
      }
    }
  }
})
