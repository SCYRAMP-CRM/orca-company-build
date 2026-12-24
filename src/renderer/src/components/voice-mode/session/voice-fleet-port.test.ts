import { afterEach, expect, it, vi } from 'vitest'
import type { Bot } from '../../../../../shared/bot-types'
import { publishBots, readBots } from '@/lib/bot-catalog-snapshot'
import { leadFleetBot, realVoiceFleet } from './voice-fleet-port'

function bot(id: string, name: string): Bot {
  return {
    id,
    name,
    hostId: 'local',
    folder: id,
    folderWorkspaceId: `fw-${id}`,
    agent: 'codex',
    avatar: null,
    paused: false,
    notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
    members: [],
    slack: null,
    linear: null,
    github: null,
    chatSessionId: `chat-${id}`,
    createdAt: 1,
    updatedAt: 1
  }
}

afterEach(() => {
  publishBots([])
  vi.unstubAllGlobals()
})

it('discovers a late Lead Bot and keeps its stable ID after a rename', () => {
  const saved = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => {
      saved.set(key, value)
    }
  })
  const orca = bot('orca', 'Orca Bot')
  const lead = bot('late-lead', 'Lead Bot')
  publishBots([orca])
  expect(leadFleetBot(readBots())).toBeNull()
  publishBots([orca, lead])
  expect(realVoiceFleet.lead()).toMatchObject({ id: 'late-lead' })
  expect([...saved.values()].join(' ')).toContain('late-lead')
  publishBots([orca, { ...lead, name: 'Captain' }])
  expect(leadFleetBot(readBots())).toMatchObject({ id: 'late-lead', name: 'Captain' })
})
