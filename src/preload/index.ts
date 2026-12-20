import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type {
  DocView,
  DocumentZoomCommand,
  LegalDocumentId,
  OpenedDocumentMessage,
  OpenFailure,
  RecentItem,
  UpdateSnapshot,
  ViewerApi
} from './api'
import type { AppMenuId } from '../shared/appMenu'

const api: ViewerApi = {
  openFileDialog: () => ipcRenderer.invoke('dialog:open'),

  onOpenIntent: (cb: (seq: number, cancels: number) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, seq: number, cancels: number): void => cb(seq, cancels)
    ipcRenderer.on('open-file-start', listener)
    return () => ipcRenderer.removeListener('open-file-start', listener)
  },

  onOpenCancelled: (cb: (seq: number) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, seq: number): void => cb(seq)
    ipcRenderer.on('open-file-cancelled', listener)
    return () => ipcRenderer.removeListener('open-file-cancelled', listener)
  },

  onOpenFile: (cb: (file: OpenedDocumentMessage) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, file: OpenedDocumentMessage): void => cb(file)
    ipcRenderer.on('open-file', listener)
    return () => ipcRenderer.removeListener('open-file', listener)
  },

  onOpenFailed: (cb: (failure: OpenFailure) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, failure: OpenFailure): void => cb(failure)
    ipcRenderer.on('open-file-failed', listener)
    return () => ipcRenderer.removeListener('open-file-failed', listener)
  },
  retryOpen: (seq: number): Promise<boolean> => ipcRenderer.invoke('open:retry', seq),
  openInDefaultApp: (seq: number): Promise<boolean> => ipcRenderer.invoke('open:default-app', seq),
  saveView: (seq: number, view: DocView): void => ipcRenderer.send('view:save', seq, view),

  cancelPendingOpen: (cancels: number): void => ipcRenderer.send('open:cancel', cancels),

  onPrint: (cb: () => void): (() => void) => {
    const listener = (): void => cb()
    ipcRenderer.on('menu:print', listener)
    return () => ipcRenderer.removeListener('menu:print', listener)
  },

  onDocumentZoom: (cb: (command: DocumentZoomCommand) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, command: DocumentZoomCommand): void => cb(command)
    ipcRenderer.on('menu:document-zoom', listener)
    return () => ipcRenderer.removeListener('menu:document-zoom', listener)
  },

  notifyReady: (): void => ipcRenderer.send('renderer-ready'),

  openDroppedFile: (file: File): boolean => {
    // webUtils 는 OS 가 실제로 드래그해 넣은 File 에만 경로를 준다.
    // renderer가 합성한 File은 빈 경로이므로 임의 경로 입력 통로가 되지 않는다.
    let path = ''
    try {
      path = webUtils.getPathForFile(file)
    } catch {
      /* 경로 없는 File — renderer 직접 읽기 fallback으로 처리 */
    }
    if (!path) return false
    ipcRenderer.send('drop:open', path)
    return true
  },

  openExternal: (url: string): Promise<boolean> => ipcRenderer.invoke('open-external', url),

  listRecent: (): Promise<RecentItem[]> => ipcRenderer.invoke('recent:list'),
  openRecent: (id: string): Promise<boolean> => ipcRenderer.invoke('recent:open', id),
  removeRecent: (id: string): Promise<void> => ipcRenderer.invoke('recent:remove', id),
  clearRecent: (): Promise<void> => ipcRenderer.invoke('recent:clear'),

  runMenuItem: (id: AppMenuId): void => ipcRenderer.send('menu:run', id),

  onShowExitDialog: (cb: () => void): (() => void) => {
    const listener = (): void => cb()
    ipcRenderer.on('show-exit-dialog', listener)
    return () => ipcRenderer.removeListener('show-exit-dialog', listener)
  },
  cancelExit: (): void => ipcRenderer.send('exit:cancel'),
  confirmExit: (): void => ipcRenderer.send('exit:confirm'),

  openPromo: (): Promise<boolean> => ipcRenderer.invoke('promo:open'),
  readLegalDocument: (id: LegalDocumentId): Promise<string | null> =>
    ipcRenderer.invoke('legal:read', id),
  revealChromiumNotices: (): Promise<boolean> => ipcRenderer.invoke('legal:reveal-chromium'),
  onShowInfoDialog: (cb: () => void): (() => void) => {
    const listener = (): void => cb()
    ipcRenderer.on('show-info-dialog', listener)
    return () => ipcRenderer.removeListener('show-info-dialog', listener)
  },

  getUpdateState: (): Promise<UpdateSnapshot | null> => ipcRenderer.invoke('update:get-state'),
  checkForUpdates: (): Promise<UpdateSnapshot | null> => ipcRenderer.invoke('update:check'),
  setUpdateAutoCheck: (enabled: boolean): Promise<UpdateSnapshot | null> =>
    ipcRenderer.invoke('update:set-auto-check', enabled),
  snoozeUpdate: (): Promise<UpdateSnapshot | null> => ipcRenderer.invoke('update:snooze'),
  skipUpdate: (): Promise<UpdateSnapshot | null> => ipcRenderer.invoke('update:skip'),
  resumeUpdateAlerts: (): Promise<UpdateSnapshot | null> => ipcRenderer.invoke('update:resume-alerts'),
  downloadUpdate: (): Promise<UpdateSnapshot | null> => ipcRenderer.invoke('update:download'),
  cancelUpdateDownload: (): Promise<UpdateSnapshot | null> => ipcRenderer.invoke('update:cancel'),
  installUpdate: (): Promise<UpdateSnapshot | null> => ipcRenderer.invoke('update:install'),
  reinstallUpdate: (): Promise<UpdateSnapshot | null> => ipcRenderer.invoke('update:reinstall'),
  onUpdateState: (cb: (snapshot: UpdateSnapshot) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, snapshot: UpdateSnapshot): void => cb(snapshot)
    ipcRenderer.on('update:state', listener)
    return () => ipcRenderer.removeListener('update:state', listener)
  },
  onShowUpdateDialog: (cb: () => void): (() => void) => {
    const listener = (): void => cb()
    ipcRenderer.on('show-update-dialog', listener)
    return () => ipcRenderer.removeListener('show-update-dialog', listener)
  },

  platform: process.platform
}

// 비격리 renderer에는 어떠한 privileged API도 노출하지 않는다.
if (!process.contextIsolated) {
  throw new Error('contextIsolation이 비활성화되어 preload API 노출을 거부합니다.')
}

try {
  contextBridge.exposeInMainWorld('api', api)
} catch (error) {
  console.error('[preload] exposeInMainWorld 실패:', error)
}
