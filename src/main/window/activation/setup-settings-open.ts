import type { BrowserWindow, IpcMain } from 'electron'
import type { SetupSettingsTarget } from '../../../shared/rpc-contract/client-ui/setup-settings-params'

let openSettings: ((target: SetupSettingsTarget) => boolean) | undefined

export function registerSetupSettingsUi(ipc: IpcMain, window: () => BrowserWindow | null): void {
  let pending: { webContentsId: number; target: SetupSettingsTarget } | undefined
  ipc.handle('ui:consumePendingSetupSettings', (event) => {
    if (pending?.webContentsId !== event.sender.id) {
      return null
    }
    const { target } = pending
    pending = undefined
    return target
  })
  openSettings = (target) => {
    const win = window()
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) {
      return false
    }
    pending = { webContentsId: win.webContents.id, target }
    if (!win.webContents.isLoadingMainFrame()) {
      win.webContents.send('ui:openSetupSettings')
    }
    return true
  }
}

export function requestSetupSettingsOpen(target: SetupSettingsTarget): boolean {
  return openSettings?.(target) ?? false
}
