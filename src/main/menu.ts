import { app, Menu, type BrowserWindow, type MenuItemConstructorOptions } from 'electron'
import { confirmAndOpenExternal, openViaDialog } from './ipc'
import { RELEASES_URL, type DocumentZoomCommand } from '../preload/api'
import { APP_MENU, type AppMenuId } from '../shared/appMenu'
import type { UpdateManager } from './updateManager'

/**
 * 애플리케이션 메뉴 구성. 메뉴 막대는 화면에 그리지 않고 단축키와 동작만 맡으며,
 * 보이는 메뉴는 제목줄의 메뉴 단추가 같은 목록(APP_MENU)으로 그린다.
 */
export function buildMenu(
  getWindow: () => BrowserWindow | null,
  updateManager: UpdateManager
): void {
  const isDev = !app.isPackaged
  const showUpdateDialog = (): void => {
    const win = getWindow()
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send('show-update-dialog')
    }
  }

  const sendDocumentZoom = (command: DocumentZoomCommand): void => {
    const win = getWindow()
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return
    // 이전 버전의 Chromium 창 배율이 남아 있어도 문서 배율과 섞이지 않게 한다.
    win.webContents.setZoomFactor(1)
    win.webContents.send('menu:document-zoom', command)
  }

  const actions: Record<AppMenuId, MenuItemConstructorOptions> = {
    open: {
      accelerator: 'CmdOrCtrl+O',
      click: () => {
        const win = getWindow()
        if (win) {
          void openViaDialog(win).catch((error: unknown) => {
            console.error('[menu] 열기 대화상자 실패:', error)
          })
        }
      }
    },
    print: {
      accelerator: 'CmdOrCtrl+P',
      click: () => getWindow()?.webContents.send('menu:print')
    },
    quit: {
      // role: 'quit' 은 창의 close 보다 before-quit 을 먼저 보내 종료 확인을 건너뛴다.
      click: () => {
        const win = getWindow()
        if (win && !win.isDestroyed()) win.close()
        else app.quit()
      }
    },
    resetZoom: { accelerator: 'CmdOrCtrl+0', click: () => sendDocumentZoom('reset') },
    zoomIn: { accelerator: 'CmdOrCtrl+Plus', click: () => sendDocumentZoom('in') },
    zoomOut: { accelerator: 'CmdOrCtrl+-', click: () => sendDocumentZoom('out') },
    fullscreen: { role: 'togglefullscreen' },
    checkUpdate: {
      click: () => {
        showUpdateDialog()
        void updateManager.checkForUpdates().catch((error: unknown) => {
          console.error('[menu] 업데이트 확인 실패:', error)
        })
      }
    },
    updateSettings: { click: showUpdateDialog },
    releasePage: {
      click: () => {
        const win = getWindow()
        if (win) {
          void confirmAndOpenExternal(win, RELEASES_URL).catch((error: unknown) => {
            console.error('[menu] 배포 페이지 열기 실패:', error)
          })
        }
      }
    },
    info: { click: () => getWindow()?.webContents.send('show-info-dialog') }
  }

  const template: MenuItemConstructorOptions[] = APP_MENU.map(({ label, sections }) => ({
    label,
    submenu: sections.flatMap((section, index): MenuItemConstructorOptions[] => [
      ...(index > 0 ? [{ type: 'separator' as const }] : []),
      ...section.map(({ id, label: itemLabel }) => ({ id, label: itemLabel, ...actions[id] }))
    ])
  }))
  if (isDev) {
    template.push({
      label: '개발',
      submenu: [{ role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }]
    })
  }

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

/** 화면의 메뉴 단추가 고른 항목을 실행한다. 목록에 있는 이름만 받는다. */
export function runMenuItem(win: BrowserWindow, id: unknown): void {
  const known = APP_MENU.some(({ sections }) => sections.flat().some((item) => item.id === id))
  if (!known) return
  Menu.getApplicationMenu()
    ?.getMenuItemById(id as AppMenuId)
    ?.click(undefined, win, win.webContents)
}
