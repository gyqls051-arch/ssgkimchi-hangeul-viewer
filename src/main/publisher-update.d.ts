/** publisher-update.js 의 타입. 세 앱이 같은 .js 를 쓰고, 이 선언은 앱마다 있다. */
import type { Readable } from 'node:stream'
import type { ChildProcess } from 'node:child_process'

export interface ProductConfig {
  product: string
  repository: string
  assetName: string
  installMarker: string
  setupArgs: string[]
  publicKey: string
}
export interface VerifiedRelease {
  version: string
  size: number
  sha256: string
  raw: Buffer
  issued: number
  name: string
  url: string
}
export interface UpdaterDeps {
  get?: (url: string, options: { timeoutMs: number; userAgent: string }) => Promise<Readable & { statusCode?: number; headers: Record<string, string | string[] | undefined> }>
  freeSpace?: (folder: string) => number
  /** 설치 폴더(없으면 실행 파일이 있는 폴더)·임시 폴더·설치된 크기·드라이브 구분 — 저장 공간 검사용 */
  installDir?: string
  tempDir?: string
  installedBytes?: (folder: string) => number
  volumeOf?: (folder: string) => string
  spawn?: (file: string, args: string[], options: object) => ChildProcess
  now?: () => number
  timeoutMs?: number
  confirmMs?: number
}
export const FRIENDLY: Record<string, string>
export class UpdateError extends Error {
  code: string
  detail: string
  /** 저장 공간이 모자랄 때만: 드라이브 이름과 더 필요한 바이트 */
  short: { drive: string; bytes: number } | null
  get friendly(): string
}
export class PublisherUpdater {
  constructor(config: ProductConfig, current: string, root: string, deps?: UpdaterDeps)
  enabled(): boolean
  state(): { highest?: string; installing?: string }
  check(expected?: string): Promise<VerifiedRelease>
  probe(expected?: string): Promise<string>
  download(
    release: VerifiedRelease,
    options?: { isCancelled?: () => boolean; onProgress?: (done: number, total: number) => void }
  ): Promise<string>
  pendingSetup(version: string): { setup: string; release: VerifiedRelease } | null
  launchInstaller(setup: string, release: VerifiedRelease, options?: { resume?: boolean; extraArgs?: string[] }): Promise<ChildProcess>
  pruneCache(): void
  ensureSpace(release: VerifiedRelease, downloaded?: boolean): void
}
export const MAX_SIZE: number
export const SPACE_MARGIN: number
export function formatBytes(count: number): string
export function installedSize(folder: string): number
export function canonical(value: unknown): Buffer
export function signManifest(body: object, privateKey: import('node:crypto').KeyObject): Buffer
export function verifyManifest(
  raw: Buffer,
  config: ProductConfig,
  opts?: { current?: string; minimum?: string; now?: number; publicKey?: string }
): VerifiedRelease
export function compareVersions(a: string, b: string): number
export function isOfficialUrl(url: string): boolean
export function installedVersion(appDir: string, config: ProductConfig): string | null
export function updateOutcome(state: { installing?: string }, current: string, marker: string | null): 'none' | 'done' | 'superseded' | 'unfinished'
export function dropOldDownloads(root: string): void
export function atomicJson(file: string, value: unknown): void
