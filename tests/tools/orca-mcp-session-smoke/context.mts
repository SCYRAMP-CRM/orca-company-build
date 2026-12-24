import assert from 'node:assert/strict'
import { localBotHomeFilesystem } from '../../../src/main/bots/bot-home'
import { createBotMemoryRecord } from '../../../src/main/bots/bot-memory-record'
import {
  BOT_FIRST_RUN_RULES,
  botRulesBlock,
  botSessionPreamble,
  buildBotPreamble
} from '../../../src/main/bots/bot-preamble'
import { botStructuredSessionWiring } from '../../../src/main/bots/bot-structured-session-wiring'
import { NO_BOT_CHAT_JOURNAL } from '../../../src/main/bots/bot-turn-rows'
import { botClientMentionToken } from '../../../src/shared/bots/bot-mention-context'
import { checkContext } from './turn-evidence.mjs'

async function workspaceMentionContext(workspaceId: string, name: string): Promise<string> {
  const wiring = botStructuredSessionWiring({
    store: () => ({ getRepos: () => [] }),
    bots: { endFirstRun: async () => {}, memory: createBotMemoryRecord(localBotHomeFilesystem) },
    chats: NO_BOT_CHAT_JOURNAL,
    work: { turnNote: async () => null, handedOver: () => {}, turnEnded: () => {} },
    lookAround: { botOfLook: () => null, botOfTidyUp: () => null, lookTurnIsQuiet: () => false },
    turnReplied: () => {},
    clientName: () => 'Fixture computer'
  })
  const bot = { id: 'fixture-bot', name }
  assert.equal(wiring.isBotHome(workspaceId), false)
  const context = await wiring.turnContext.mentions?.('workspace-chat', {
    kind: 'message',
    role: 'user',
    blocks: [
      {
        type: 'text',
        text: `I am looking at ${botClientMentionToken(bot, 'fixture-peer')}. Explain the reference.`
      }
    ]
  })
  assert(context?.includes(bot.name), 'Ordinary workspace turn did not resolve its bot mention')
  return context
}

async function main(): Promise<void> {
  let failures = 0
  for (const agent of ['codex', 'claude'] as const) {
    const bot = { name: 'MCP Smoke', agent, folderWorkspaceId: 'bot-home' }
    const workspaceId = 'folder:fixture-project'
    const context = {
      'bot-launch': buildBotPreamble({ ...bot, soul: null, memory: null }),
      'bot-first-run': BOT_FIRST_RUN_RULES,
      'bot-rules-update': botRulesBlock(agent),
      'workspace-bot-preamble': await botSessionPreamble([bot], {
        workspaceId,
        launchDirectory: process.cwd(),
        provider: agent
      }),
      'workspace-bot-mention': await workspaceMentionContext(workspaceId, bot.name)
    }
    assert.equal(
      context['workspace-bot-preamble'],
      null,
      'No bot instructions in an ordinary workspace'
    )
    for (const [name, value] of Object.entries(context)) {
      const result = checkContext(value)
      const requiresMcpGuidance = name === 'bot-launch' || name === 'workspace-bot-mention'
      const passed =
        result.shellReferences.length === 0 && (!requiresMcpGuidance || result.hasMcpGuidance)
      console.log(JSON.stringify({ agent, context: name, passed, ...result }))
      if (!passed) {
        failures += 1
      }
    }
  }
  assert.equal(
    failures,
    0,
    'Generated context still teaches Orca shell commands or lacks MCP guidance'
  )
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
