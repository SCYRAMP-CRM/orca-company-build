const { app, BrowserWindow, screen } = require('electron')
const { join, resolve } = require('node:path')
const { existsSync } = require('node:fs')
if (
  process.platform !== 'win32' ||
  !process.send ||
  process.env.ORCA_WINDOWS_PREVIEW_SUPERVISED !== '1'
) {
  throw new Error('Use the verified preview supervisor.')
}
app.setPath('home', require('node:os').homedir())
app.setPath('appData', process.env.APPDATA)
process.once('disconnect', () => app.quit())
if (process.argv.includes('--check-display')) {
  app
    .whenReady()
    .then(() => {
      const win = new BrowserWindow({
        show: false,
        focusable: false,
        webPreferences: {
          offscreen: true,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false
        }
      })
      const ready = screen.getAllDisplays().length > 0 && win.webContents.isOffscreen()
      win.destroy()
      app.exit(ready ? 0 : 1)
    })
    .catch(() => app.exit(1))
} else {
  const profile = process.env.ORCA_USER_DATA_PATH
  if (
    !profile ||
    !process.argv.includes('--serve') ||
    !process.argv.includes('--serve-no-pairing') ||
    !existsSync(join(profile, 'orca-data.json'))
  ) {
    throw new Error('A stopped, existing Windows profile is required.')
  }
  app.setPath('userData', profile)
  app.setAppPath(resolve(__dirname, '../..'))
  process.on('message', (message) => {
    if (message === 'stop') {
      app.quit()
    }
  })
  require('./main/index.js')
}
