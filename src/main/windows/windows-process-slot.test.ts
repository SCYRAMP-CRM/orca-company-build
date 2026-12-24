import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const load = vi.hoisted(() => vi.fn((_id: string): unknown => undefined))
vi.mock('../../shared/runtime/install-sibling-require', () => ({
  installSiblingRequire: () => load
}))

const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
const staged = './windows-process-tree.node'
const desktop = '@vscode/windows-process-tree'
const binary = {
  getProcessList: vi.fn(),
  getProcessCreationTime: () => 42,
  supportedProcessDataFlags: 7
}

beforeEach(() => {
  vi.resetModules()
  load.mockReset()
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
  vi.stubEnv('ORCA_ORCAD_SLOT_BUNDLE', '1')
})

afterEach(() => {
  vi.unstubAllEnvs()
  Object.defineProperty(process, 'platform', platform)
})

it('uses the staged process reader even when an older desktop package can load', async () => {
  load.mockImplementation((id) => (id === staged ? binary : { supportedProcessDataFlags: 3 }))
  const table = await import('./windows-process-table')
  expect(table.isWindowsProcessStartTimeAvailable()).toBe(true)
  expect(table.readWindowsProcessCreationTime(12)).toBe(42)
  expect(load.mock.calls).toEqual([[staged]])
})

it('does not replace a missing slot reader with a parent package', async () => {
  load.mockImplementation((id) => {
    if (id === staged) {
      throw new Error('No staged process reader')
    }
    return binary
  })
  const table = await import('./windows-process-table')
  expect(table.isWindowsProcessTableAvailable()).toBe(false)
  expect(table.isWindowsProcessStartTimeAvailable()).toBe(false)
  expect(load.mock.calls).toEqual([[staged]])
})

it('keeps the creation-time preflight closed for an incompatible staged reader', async () => {
  load.mockImplementation((id) =>
    id === staged ? { ...binary, supportedProcessDataFlags: 3 } : binary
  )
  const table = await import('./windows-process-table')
  expect(table.isWindowsProcessStartTimeAvailable()).toBe(false)
  expect(load.mock.calls).toEqual([[staged]])
})

it('still uses the desktop package outside an orcad slot', async () => {
  vi.stubEnv('ORCA_ORCAD_SLOT_BUNDLE', undefined)
  load.mockReturnValue(binary)
  const table = await import('./windows-process-table')
  expect(table.isWindowsProcessStartTimeAvailable()).toBe(true)
  expect(load.mock.calls).toEqual([[desktop]])
})
