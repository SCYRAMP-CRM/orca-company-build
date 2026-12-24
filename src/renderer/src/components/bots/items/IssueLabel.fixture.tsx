import { useEffect } from 'react'
import { AgentsContextProvider } from '../../agents/AgentsContext'
import { IssueRow } from '../../agents/IssueRow'
import type { AgentIssue } from '../../../../../shared/agents/agents-contract'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { useAppStore } from '@/store'
import type { Bot } from '../../../../../shared/bot-types'
import { makeTestBotItem } from '../../../../../shared/bots/bot-item.test-fixture'
import { groupBotItems } from '../../../../../shared/bots/bot-item-groups'
import { BotItemsList } from './BotItemsList'

const now = Date.now()
const min = 60_000

const bot: Bot = {
  id: 'fixture-bot',
  name: 'Design Bot',
  hostId: 'local',
  folder: 'design-bot',
  folderWorkspaceId: 'w1',
  agent: 'codex',
  avatar: null,
  paused: false,
  permissionMode: 'ask',
  notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
  members: [],
  slack: null,
  chatSessionId: null,
  linear: null,
  github: null,
  createdAt: 1,
  updatedAt: 1
}

const holder = { botId: bot.id, name: bot.name }
const items = [
  makeTestBotItem(41, {
    owner: holder,
    title: 'Pick a name for the export menu',
    status: 'needs_you',
    lastActivityAt: now - 3 * min
  }),
  makeTestBotItem(40, {
    owner: holder,
    title: 'Fix the flaky relay reconnect test',
    lastActivityAt: now - 20 * min
  }),
  makeTestBotItem(39, {
    owner: holder,
    madeBy: { botId: 'lead', name: 'Lead Bot', chatId: 'c2' },
    title: 'Draft the release notes for this week',
    lastActivityAt: now - 40 * min
  })
]

/** The signed-in account whose first name the label takes. */
function useSignedIn(): void {
  useEffect(() => {
    const before = useAppStore.getState().orcaProfileAuthStatus
    useAppStore.setState({
      orcaProfileAuthStatus: {
        state: 'connected',
        cloud: { displayName: 'Samantha Rivera', email: 'samantha@example.com' }
      } as never
    })
    return () => useAppStore.setState({ orcaProfileAuthStatus: before })
  }, [])
}

function Rows(): React.JSX.Element {
  useSignedIn()
  return (
    <div className="@container bg-sidebar p-1">
      <BotItemsList
        bot={bot}
        groups={groupBotItems(items, null, now, 'e10')}
        seenEventId="e10"
        closedTotal={0}
        onMoreClosed={null}
        staleDays={null}
        now={now}
        onOpen={() => {}}
      />
    </div>
  )
}

function agentIssue(number: number, more: Partial<AgentIssue>): AgentIssue {
  return {
    id: `i${number}`,
    number,
    title: 'Pick a name for the export menu',
    description: null,
    status: 'needs_you',
    creatorUserId: 'me',
    creatorName: 'Owner',
    origin: {
      chatId: 'c1',
      instanceId: bot.id,
      instanceName: bot.name,
      templateId: null,
      templateName: null,
      templateVersion: null
    },
    assignee: { instanceId: bot.id, instanceName: bot.name, templateId: null },
    participants: [],
    floor: null,
    crmProject: null,
    createdAt: now,
    updatedAt: now,
    ...more
  }
}

function AgentRows(): React.JSX.Element {
  useSignedIn()
  const issues = [
    agentIssue(41, {}),
    agentIssue(42, {
      title: 'Check the invoice export',
      status: 'planned',
      creatorUserId: 'priya',
      creatorName: 'Priya Shah'
    })
  ]
  return (
    <AgentsContextProvider
      value={{ me: { userId: 'me', role: 'owner', displayName: 'Owner' } } as never}
    >
      <ul className="flex flex-col divide-y divide-border bg-background">
        {issues.map((issue) => (
          <IssueRow key={issue.id} issue={issue} open={false} onToggle={() => {}} />
        ))}
      </ul>
    </AgentsContextProvider>
  )
}

export const agentsIssues = defineFixture({ width: 340, render: () => <AgentRows /> })
export const sidebar = defineFixture({ width: 340, render: () => <Rows /> })
export const narrow = defineFixture({ width: 280, render: () => <Rows /> })
