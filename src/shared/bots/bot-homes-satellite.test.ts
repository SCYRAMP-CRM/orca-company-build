import { afterEach, describe, expect, it } from 'vitest'
import {
  botOfHomeWorkspace,
  botSatelliteWorkspaces,
  registerBotSatelliteWorkspace,
  setBotSatelliteLoader
} from './bot-homes'

const alpha = { id: 'bot-a', folderWorkspaceId: 'home-a' }
const beta = { id: 'bot-b', folderWorkspaceId: 'home-b' }

afterEach(() => setBotSatelliteLoader(null))

describe("a bot's own Floor-scoped workspaces", () => {
  it('belong to the bot, beside its Home; nothing else changes', () => {
    setBotSatelliteLoader(() => [['bot-a', 'folder:floor-1']])
    expect(botOfHomeWorkspace([alpha, beta], 'folder:home-a')).toBe(alpha)
    expect(botOfHomeWorkspace([alpha, beta], 'folder:floor-1')).toBe(alpha)
    expect(botSatelliteWorkspaces('bot-a')).toContain('folder:floor-1')
    expect(botSatelliteWorkspaces('bot-b')).not.toContain('folder:floor-1')
    expect(botOfHomeWorkspace([alpha, beta], 'folder:other')).toBeNull()
    expect(botOfHomeWorkspace([beta], 'folder:floor-1')).toBeNull() // its owner is not in this list
    expect(botOfHomeWorkspace([alpha], null)).toBeNull()
  })

  it('are registered when made and read once from the store when the host first asks', () => {
    let reads = 0
    setBotSatelliteLoader(() => {
      reads += 1
      return [['bot-b', 'folder:floor-9']]
    })
    registerBotSatelliteWorkspace('bot-a', 'folder:floor-2')
    expect(botOfHomeWorkspace([alpha, beta], 'folder:floor-2')).toBe(alpha)
    expect(botOfHomeWorkspace([alpha, beta], 'folder:floor-9')).toBe(beta)
    expect(botOfHomeWorkspace([alpha, beta], 'folder:floor-9')).toBe(beta)
    expect(reads).toBe(1)
  })

  it('a store that cannot be read lists no satellite and the Home chats keep working', () => {
    setBotSatelliteLoader(() => {
      throw new Error('read-only')
    })
    expect(botOfHomeWorkspace([alpha], 'folder:home-a')).toBe(alpha)
    expect(botOfHomeWorkspace([alpha], 'folder:floor-x')).toBeNull()
  })
})
