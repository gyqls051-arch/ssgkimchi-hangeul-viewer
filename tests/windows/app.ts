import { _electron as electron, expect, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bare, folder } from './documents'

export const exe = process.env.CHECK_EXE ?? ''
const scripts = __dirname

export interface Launch {
  /** null 이면 사용자가 쓰는 기본 프로필 */
  profile?: string | null
  args?: string[]
  cwd?: string
}

/** 설치된 앱을 파일과 함께 켠다(탐색기가 넘기는 것과 같은 인자). */
export async function launch(file?: string, { profile = folder(), args = [], cwd }: Launch = {}): Promise<{ app: ElectronApplication; win: Page }> {
  const env = { ...process.env, SSGKIMCHI_SKIP_EXIT_CONFIRM: '1' } as Record<string, string>
  delete env.ELECTRON_RUN_AS_NODE
  const app = await electron.launch({
    executablePath: exe,
    args: [...(profile ? [`--user-data-dir=${profile}`] : []), ...args, ...(file ? [file] : [])],
    env,
    ...(cwd ? { cwd } : {})
  })
  return { app, win: await app.firstWindow() }
}

export async function withApp(file: string | undefined, run: (win: Page, app: ElectronApplication) => Promise<void>, options?: Launch): Promise<void> {
  const { app, win } = await launch(file, options)
  try {
    await run(win, app)
  } finally {
    await app.close()
  }
}

/** 이미 켜진 앱에 다른 파일을 두 번째 실행으로 넘긴다. */
export function runSecondCopy(args: string[], cwd?: string): void {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  execFileSync(exe, args, { env, timeout: 30_000, stdio: 'ignore', ...(cwd ? { cwd } : {}) })
}

const listFile = (files: string[]): string => {
  const path = join(folder(), 'files.txt')
  writeFileSync(path, files.join('\r\n'))
  return path
}
const script = (shell: string, name: string, args: string[]): string =>
  execFileSync(shell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(scripts, name), ...args], { encoding: 'utf8', timeout: 90_000 }).trim()

export const openWith = (file: string, progId: string): string =>
  script('powershell.exe', 'open-with.ps1', ['-List', listFile([file]), '-ProgId', progId])

/** 다른 프로그램 창에서 파일을 마우스로 끌어다 앱 창 가운데에 놓는다. */
export async function dragFiles(app: ElectronApplication, files: string[]): Promise<string> {
  const point = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.setBounds({ x: 180, y: 20, width: 800, height: 600 })
    win.moveTop()
    const area = win.getContentBounds()
    return { x: area.x + area.width / 2, y: area.y + area.height / 2 }
  })
  return script('powershell.exe', 'drag.ps1', ['-List', listFile(files), '-X', String(Math.round(point.x)), '-Y', String(Math.round(point.y))])
}

export const pressDialog = (pid: number, title: string, button: string): string =>
  script('pwsh.exe', 'dialog.ps1', ['-ProcessId', String(pid), '-Title', title, '-Button', button])

export const closeWindow = (pid: number): string =>
  execFileSync('pwsh.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${pid}).CloseMainWindow()`], { encoding: 'utf8' }).trim()

type Kind = 'pdf' | 'hwp' | 'pptx'

export async function goTo(win: Page, kind: Kind, page: number): Promise<void> {
  const input = win.locator(`.${kind}-pageinput`)
  await input.fill(String(page))
  await input.press('Enter')
  await expect(input).toHaveValue(String(page))
}

/** 화면에 그려진 한글 문서 한 쪽의 글자와 자리 */
export interface Glyph {
  text: string
  x: number
  y: number
}
export async function hwpPage(win: Page, page: number): Promise<{ glyphs: Glyph[]; images: number }> {
  await goTo(win, 'hwp', page)
  await win.waitForFunction((n) => (document.querySelector(`.hwp-page[data-page="${n}"] svg`)?.childNodes.length ?? 0) > 0, page)
  return win.evaluate((n) => {
    const svg = document.querySelector(`.hwp-page[data-page="${n}"] svg`)!
    return {
      // 엔진은 가운뎃점(·)을 글자가 아니라 작은 원으로 그린다.
      glyphs: [...svg.querySelectorAll('text, circle')].map((node) => {
        const { left, top } = node.getBoundingClientRect()
        return { text: node.localName === 'circle' ? '·' : (node.textContent ?? ''), x: Math.round(left), y: Math.round(top) }
      }),
      images: svg.querySelectorAll('image').length
    }
  }, page)
}
export const glyphText = (glyphs: Glyph[]): string => bare(glyphs.map(({ text }) => text).join(''))
/** 글자가 시작하는 자리 */
export function placeOf(glyphs: Glyph[], text: string): Glyph | undefined {
  let joined = ''
  const owner: Glyph[] = []
  for (const glyph of glyphs) {
    for (const letter of bare(glyph.text)) {
      joined += letter
      owner.push(glyph)
    }
  }
  const at = [...joined].join('').indexOf(bare(text))
  return at < 0 ? undefined : owner[at]
}

/** 화면 사진에서 빨강·파랑 그림 자리를 찾는다. */
export async function colorBoxes(win: Page, picture: Buffer): Promise<Record<'red' | 'blue', { x: number; y: number; w: number; h: number; count: number }>> {
  return win.evaluate(async (data) => {
    const image = new Image()
    image.src = `data:image/png;base64,${data}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const { data: pixels } = context.getImageData(0, 0, image.width, image.height)
    const find = (r: number, g: number, b: number): { x: number; y: number; w: number; h: number; count: number } => {
      // 앱 화면의 다른 자리에 같은 색 점이 조금 있어도 섞이지 않게, 많이 모인 줄과 칸만 센다.
      const rows = new Uint32Array(image.height)
      const columns = new Uint32Array(image.width)
      let count = 0
      for (let i = 0; i < pixels.length; i += 4) {
        if (Math.abs(pixels[i] - r) + Math.abs(pixels[i + 1] - g) + Math.abs(pixels[i + 2] - b) > 30) continue
        rows[Math.floor(i / 4 / image.width)] += 1
        columns[(i / 4) % image.width] += 1
        count += 1
      }
      const span = (counts: Uint32Array): [number, number] => {
        const full = [...counts.keys()].filter((at) => counts[at] > 25)
        return full.length ? [full[0], full.at(-1)! - full[0] + 1] : [-1, 0]
      }
      const [x, w] = span(columns)
      const [y, h] = span(rows)
      return { x, y, w, h, count }
    }
    return { red: find(220, 30, 30), blue: find(20, 60, 210) }
  }, picture.toString('base64'))
}

/** 캔버스의 한 자리에 그려진 글자가 후보 가운데 무엇과 가장 닮았는지 본다. */
export function readLabel(
  win: Page,
  selector: string,
  area: { x: number; y: number; w: number; h: number },
  base: number,
  candidates: string[]
): Promise<{ best: string; score: number; second: number }> {
  return win.evaluate(
    ({ selector, area, base, candidates }) => {
      const [W, H] = [240, 40]
      const shape = (canvas: HTMLCanvasElement, x: number, y: number, w: number, h: number): { grid: Float64Array; ratio: number } | null => {
        const pixels = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(x, y, w, h).data
        const ink = (px: number, py: number): number => {
          const i = (py * w + px) * 4
          return pixels[i + 3] === 0 ? 0 : 1 - (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 765
        }
        let [left, top, right, bottom] = [w, h, -1, -1]
        for (let py = 0; py < h; py += 1)
          for (let px = 0; px < w; px += 1)
            if (ink(px, py) > 0.5) {
              left = Math.min(left, px)
              right = Math.max(right, px)
              top = Math.min(top, py)
              bottom = Math.max(bottom, py)
            }
        if (right < 0) return null
        const [bw, bh] = [right - left + 1, bottom - top + 1]
        const grid = new Float64Array(W * H)
        const seen = new Float64Array(W * H)
        for (let py = 0; py < bh; py += 1)
          for (let px = 0; px < bw; px += 1) {
            const cell = Math.floor((py * H) / bh) * W + Math.floor((px * W) / bw)
            grid[cell] += ink(left + px, top + py)
            seen[cell] += 1
          }
        return { grid: grid.map((value, i) => (seen[i] ? value / seen[i] : 0)), ratio: bw / bh }
      }
      const canvas = document.querySelector<HTMLCanvasElement>(selector)!
      const k = canvas.width / base
      const target = shape(canvas, Math.round(area.x * k), Math.round(area.y * k), Math.round(area.w * k), Math.round(area.h * k))
      if (!target) return { best: '(빈 자리)', score: 0, second: 0 }
      const alike = (a: Float64Array, b: Float64Array): number => {
        const mean = (v: Float64Array): number => v.reduce((sum, x) => sum + x, 0) / v.length
        const [ma, mb] = [mean(a), mean(b)]
        let [ab, aa, bb] = [0, 0, 0]
        for (let i = 0; i < a.length; i += 1) {
          ab += (a[i] - ma) * (b[i] - mb)
          aa += (a[i] - ma) ** 2
          bb += (b[i] - mb) ** 2
        }
        return ab / Math.sqrt(aa * bb)
      }
      const scores = candidates.map((text) => ({
        text,
        score: Math.max(
          ...['맑은 고딕', 'Malgun Gothic', 'Noto Sans KR', 'Pretendard', 'Gulim', 'sans-serif'].map((font) => {
            const sample = document.createElement('canvas')
            sample.width = 1800
            sample.height = 160
            const context = sample.getContext('2d', { willReadFrequently: true })!
            context.fillStyle = '#fff'
            context.fillRect(0, 0, 1800, 160)
            context.fillStyle = '#000'
            context.font = `80px "${font}"`
            context.fillText(text, 20, 110)
            const drawn = shape(sample, 0, 0, 1800, 160)
            if (!drawn) return 0
            return alike(target.grid, drawn.grid) * Math.min(target.ratio / drawn.ratio, drawn.ratio / target.ratio)
          })
        )
      }))
      scores.sort((a, b) => b.score - a.score)
      return { best: scores[0].text, score: scores[0].score, second: scores[1]?.score ?? 0 }
    },
    { selector, area, base, candidates }
  )
}

/** 캔버스가 흰 종이만은 아닌지: 어두운 점의 비율 */
export const inkRatio = (win: Page, selector: string): Promise<number> =>
  win.evaluate((target) => {
    const canvas = document.querySelector<HTMLCanvasElement>(target)
    if (!canvas || !canvas.width || !canvas.height) return -1
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    let dark = 0
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 0 && data[i] + data[i + 1] + data[i + 2] < 384) dark += 1
    return dark / (data.length / 4)
  }, selector)

/** 확인한 값을 기록에 남긴다. */
export const note = (name: string, value: unknown): void => console.log(`NOTE ${name}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
