import { beforeEach, describe, expect, it } from 'vitest'
import { noteWslBridgeFloorOpened, useWslBridgeOpenedDistros } from './wsl-bridge-opened-distros'

describe('noteWslBridgeProjectOpened', () => {
  beforeEach(() => useWslBridgeOpenedDistros.setState({ opened: new Set(), openedAt: 0 }))

  it('marks the distro of a bridge project, but not of a Windows-drive path inside it', () => {
    noteWslBridgeFloorOpened('\\\\wsl.localhost\\Debian\\mnt\\c\\src\\app')
    noteWslBridgeFloorOpened('C:\\src\\app')
    expect(useWslBridgeOpenedDistros.getState().opened).toEqual(new Set())
    noteWslBridgeFloorOpened('\\\\wsl.localhost\\Ubuntu\\home\\u\\app')
    expect(useWslBridgeOpenedDistros.getState().opened).toEqual(new Set(['ubuntu']))
  })
})
