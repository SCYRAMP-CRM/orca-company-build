import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { setAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { changeBotToolEntries } from '../../bots/bot-tools-file'
import { terminalServers } from './terminal-mcp-servers'

const dirs: string[] = []
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'orca-control-name-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('keeps a saved custom collision while launching built-in Control and unrelated servers', async () => {
  const root = tempDir()
  const folder = tempDir()
  const launcher = join(root, 'orca.exe')
  const entry = join(root, 'out', 'cli', 'index.js')
  mkdirSync(dirname(entry), { recursive: true })
  writeFileSync(launcher, '')
  writeFileSync(entry, '')
  setAppEnvironment({
    getPath: () => root,
    getAppPath: () => root,
    getVersion: () => 'test',
    isPackaged: () => true,
    getCliLauncherPath: () => launcher,
    onWillQuit: () => {},
    exit: () => {},
    getAppMetrics: () => []
  })
  const custom = { name: 'orca-control', command: 'custom-control', args: [] }
  const other = { name: 'docs', command: 'docs-mcp', args: [] }
  const list = async () => terminalServers('claude', 'repo-1::/work', null, { hostFolder: folder })
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    await changeBotToolEntries(folder, () => [
      { server: custom, extras: { id: 'custom-control' } },
      { server: other, extras: { id: 'docs' } }
    ])
    const enabled = await list()
    expect(enabled.servers.map((server) => server.name)).toEqual(['docs', 'orca-control'])
    expect(enabled.servers.at(-1)).toMatchObject({ command: process.execPath })
    expect(enabled.sharedProcesses.has('orca-control')).toBe(false)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('reserved first-party name'))

    warn.mockClear()
    await changeBotToolEntries(folder, () => [
      { server: custom, extras: { id: 'custom-control', agentsOff: ['claude'] } },
      { server: other, extras: { id: 'docs' } }
    ])
    const disabled = await list()
    expect(disabled.servers.map((server) => server.name)).toEqual(['docs', 'orca-control'])
    expect(warn).not.toHaveBeenCalled()
  } finally {
    warn.mockRestore()
  }
})
