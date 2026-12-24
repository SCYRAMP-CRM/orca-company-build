import { defineFixture } from '../../component-fixtures/component-fixture'
import { publishBots } from '@/lib/bot-catalog-snapshot'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import type { Bot } from '../../../../shared/bot-types'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { ConfirmationDialogProvider } from '../dismiss/confirmation/confirmation-dialog'
import { BotRow } from './BotRow'
import { VoiceCallHistoryButton, VoiceCallHistoryRow } from './VoiceCallHistoryButton'
import { browserVoiceCallHistory } from '../voice-mode/session/voice-call-history-store'
import {
  VoiceModeStandInScope,
  STAND_IN_VOICE_CHAT,
  standInLiveSnapshot
} from '../voice-mode/ui/dev-stand-ins/VoiceModeStandInScope'

function bot(id: string, name: string): Bot {
  return {
    id,
    name,
    hostId: 'local',
    folder: id,
    folderWorkspaceId: `fw-${id}`,
    agent: 'claude',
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

const lead = bot('fleet-lead', 'Lead Bot')
const orca = bot('fleet-orca', 'Orca Bot')

function setupBots(): void {
  publishBots([lead, orca])
  const runtime = window.api.runtime
  Reflect.set(window.api, 'runtime', {
    ...runtime,
    call: (args: Parameters<typeof runtime.call>[0]) =>
      args.method === 'bots.list'
        ? Promise.resolve({ ok: true, result: { bots: [lead, orca] } })
        : runtime.call(args)
  })
}

function row(owner: Bot): React.JSX.Element {
  return (
    <BotRow
      bot={owner}
      home={makeFolderWorkspace({
        id: owner.folderWorkspaceId,
        name: owner.name,
        folderPath: `/bots/${owner.folder}`
      })}
      isActive={false}
      onOpen={() => {}}
    />
  )
}

function fleetRows(listening: boolean): React.JSX.Element {
  return (
    <ConfirmationDialogProvider>
      <VoiceModeStandInScope
        options={{
          settings: { layer: 'subscription-codex' },
          snapshot: listening
            ? standInLiveSnapshot({
                phase: 'listening',
                chat: {
                  ...STAND_IN_VOICE_CHAT,
                  sessionId: lead.chatSessionId!,
                  worktreeId: folderWorkspaceKey(lead.folderWorkspaceId),
                  bot: { hostId: lead.hostId, id: lead.id }
                },
                chatTitle: lead.name
              })
            : undefined
        }}
      >
        <div className="flex flex-col bg-worktree-sidebar p-1 text-worktree-sidebar-foreground">
          <VoiceCallHistoryRow />
          {row(lead)}
          {row(orca)}
        </div>
      </VoiceModeStandInScope>
    </ConfirmationDialogProvider>
  )
}

export const ready = defineFixture({
  width: 280,
  setup: setupBots,
  render: () => fleetRows(false)
})

export const narrowReady = defineFixture({
  width: 196,
  setup: setupBots,
  render: () => fleetRows(false)
})

export const listening = defineFixture({
  width: 280,
  setup: setupBots,
  render: () => fleetRows(true)
})

export const narrowListening = defineFixture({
  width: 196,
  setup: setupBots,
  render: () => fleetRows(true)
})

export const history = defineFixture({
  width: 420,
  setup: () => {
    setupBots()
    const calls = browserVoiceCallHistory()
    calls.remove('fixture-fleet-call')
    const destination = {
      sessionId: lead.chatSessionId!,
      target: { kind: 'local' as const },
      agent: lead.agent,
      worktreeId: folderWorkspaceKey(lead.folderWorkspaceId),
      tabId: 'lead-tab',
      bot: { hostId: lead.hostId, id: lead.id }
    }
    calls.begin(destination, Date.now() - 60_000, 'fixture-fleet-call')
    calls.append('fixture-fleet-call', {
      kind: 'user',
      id: 'fixture-user',
      atMs: Date.now() - 55_000,
      destination,
      text: 'What is Orca Bot doing?'
    })
    calls.append('fixture-fleet-call', {
      kind: 'assistant',
      id: 'fixture-answer',
      atMs: Date.now() - 50_000,
      destination,
      text: 'Orca Bot is checking the build.'
    })
    calls.end('fixture-fleet-call', Date.now() - 45_000)
  },
  render: () => (
    <VoiceModeStandInScope>
      <div className="p-4">
        <VoiceCallHistoryButton />
      </div>
    </VoiceModeStandInScope>
  ),
  interact: async (frame) => {
    frame.querySelector<HTMLButtonElement>('[aria-label="Voice call history"]')?.click()
    await new Promise((resolve) => setTimeout(resolve, 120))
  }
})
