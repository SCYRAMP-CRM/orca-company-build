import { describe, expect, it } from 'vitest'
import type { FloorExecutionRuntimeRepair } from './project-execution-runtime'
import {
  findMissingWslDistroTerminalRefusal,
  terminalSpawnRepairRefusal
} from './project-runtime-terminal-refusal'
import { resolveLocalWindowsTerminalRuntimeOptions } from '../shell/launch/local-windows-terminal-runtime'

const PREFIX = 'Project runtime requires repair before terminal spawn: '

function repair(
  reason: FloorExecutionRuntimeRepair['reason'],
  distro: string | null,
  source: FloorExecutionRuntimeRepair['source'] = 'project-override'
): FloorExecutionRuntimeRepair {
  return {
    projectId: 'p1',
    preferredRuntime: { kind: 'wsl', distro },
    reason,
    source,
    cacheKey: `p1:repair:${reason}`
  }
}

describe('terminal spawn repair refusal', () => {
  it('names the missing distro and where the runtime came from', () => {
    expect(() =>
      resolveLocalWindowsTerminalRuntimeOptions({
        requestedShellOverride: undefined,
        settings: undefined,
        projectRuntime: {
          status: 'repair-required',
          repair: repair('wsl-distro-missing', 'Ubuntu', 'global-default')
        }
      })
    ).toThrow(`${PREFIX}wsl-distro-missing "Ubuntu" global-default`)
  })

  it('keeps the exact old text for the other reasons', () => {
    expect(terminalSpawnRepairRefusal(repair('wsl-unavailable', 'Ubuntu'))).toBe(
      `${PREFIX}wsl-unavailable`
    )
    expect(terminalSpawnRepairRefusal(repair('wsl-distro-required', null))).toBe(
      `${PREFIX}wsl-distro-required`
    )
  })

  it('reads the bare, named and named-with-source forms', () => {
    expect(findMissingWslDistroTerminalRefusal(`${PREFIX}wsl-distro-missing`)).toEqual({
      distro: null,
      source: null
    })
    expect(findMissingWslDistroTerminalRefusal(`${PREFIX}wsl-distro-missing "Debian"`)).toEqual({
      distro: 'Debian',
      source: null
    })
    expect(
      findMissingWslDistroTerminalRefusal(
        `Error invoking remote method 'pty:spawn': Error: ${PREFIX}wsl-distro-missing "Ubuntu-24.04" project-override`
      )
    ).toEqual({ distro: 'Ubuntu-24.04', source: 'project-override' })
  })

  it('ignores a longer code and the other reasons', () => {
    expect(findMissingWslDistroTerminalRefusal(`${PREFIX}wsl-distro-missing-v2`)).toBeNull()
    expect(findMissingWslDistroTerminalRefusal(`${PREFIX}wsl-distro-missingness`)).toBeNull()
    expect(findMissingWslDistroTerminalRefusal(`${PREFIX}wsl-unavailable`)).toBeNull()
  })
})

describe('refusals from hosts that name Floors', () => {
  it('reads the Project spelling of the prefix the same as the Project one', () => {
    const floorText = `${PREFIX.replace('Project', 'Project')}wsl-distro-missing "Ubuntu" global-default`
    expect(findMissingWslDistroTerminalRefusal(floorText)).toEqual({
      distro: 'Ubuntu',
      source: 'global-default'
    })
    expect(findMissingWslDistroTerminalRefusal(floorText.replace('Project', 'Project'))).toEqual(
      findMissingWslDistroTerminalRefusal(floorText)
    )
  })
})
