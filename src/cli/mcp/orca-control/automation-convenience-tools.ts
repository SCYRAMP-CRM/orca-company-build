import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { WAIT_MAX_DEADLINE_MS } from '../../../shared/automation-once'
import { botEventSources } from '../../../shared/bot-event-sources'
import { offeredEvents } from '../../automations/automation-event-trigger-spec'
import { getEventTriggersFlag } from '../../automations/automation-event-triggers-cli'
import { getOnceFlags } from '../../automations/automation-once-flag'
import {
  offeredEventSources,
  parseAutomationEventSource
} from '../../automations/automation-trigger-options'
import { watchPrCreateFlags } from '../../automations/automation-watch-pr'
import { findBot } from '../../bots/bot'
import type { RuntimeClient } from '../../runtime/client'
import { getRequiredStringFlag } from '../../arguments/flags'
import { automationRpc } from './automation-rpc'
import { checkBotScope, createControlAutomation } from './automation-create-tool'
import type { ControlCaller } from './control-caller'
import { readOnly, toolResult, write } from './result'

const text = z.string().trim().min(1)

export function registerAutomationConvenienceTools(
  server: McpServer,
  client: RuntimeClient,
  caller: ControlCaller,
  callerBotId: () => Promise<string | undefined>
) {
  server.registerTool(
    'automation_trigger_options',
    {
      description:
        'List automation trigger events and connected services. The create_automation schema defines the filters accepted by each event.',
      inputSchema: z.strictObject({
        source: z.enum(['slack', 'github', 'linear', 'webhook', 'gmail', 'calendar']).optional(),
        botId: text.optional()
      }),
      annotations: readOnly
    },
    ({ source, botId }) =>
      toolResult(async () => {
        const selectedSource = parseAutomationEventSource(source)
        const allowed = await callerBotId()
        if (allowed) {
          await automationRpc(client, caller)('automation.list', { selector: { kind: 'self' } })
        }
        const id = botId ?? allowed
        checkBotScope(id, allowed)
        const bot = id ? await findBot(client, id) : undefined
        return {
          events: Object.fromEntries(
            offeredEventSources(selectedSource, bot).map((event) => [
              event,
              offeredEvents(event, bot)
            ])
          ),
          ...(bot ? { connected: botEventSources(bot) } : {})
        }
      })
  )

  server.registerTool(
    'watch_pull_request',
    {
      description:
        'Create a one-shot bot watch for CI, reviews, comments, closure, conflicts, or a deadline on one GitHub pull request.',
      inputSchema: z
        .strictObject({
          pullRequest: text.describe('GitHub pull request URL or owner/repo#number'),
          botId: text,
          name: text.optional(),
          prompt: text.optional(),
          item: text.optional().describe('Open bot item to link'),
          by: z
            .number()
            .int()
            .positive()
            .optional()
            .describe('Deadline in Unix epoch milliseconds'),
          durationMinutes: z
            .number()
            .int()
            .positive()
            .max(WAIT_MAX_DEADLINE_MS / 60_000)
            .optional()
        })
        .refine(
          ({ by, durationMinutes }) => !(by && durationMinutes),
          'Choose a deadline or a duration'
        ),
      annotations: write
    },
    ({ pullRequest, botId, name, prompt, item, by, durationMinutes }) =>
      toolResult(async () => {
        const scopedBot = await callerBotId()
        checkBotScope(botId, scopedBot)
        const bot = await findBot(client, botId)
        const input = new Map<string, string | boolean>([['pr', pullRequest]])
        if (name) {
          input.set('name', name)
        }
        if (prompt) {
          input.set('prompt', prompt)
        }
        if (by) {
          input.set('by', new Date(by).toISOString())
        }
        if (durationMinutes) {
          input.set('for', `${durationMinutes}m`)
        }
        const flags = watchPrCreateFlags(input, Date.now(), bot.githubCiFinished === true)
        return createControlAutomation(client, caller, callerBotId, {
          bot: { botId: bot.id },
          item,
          name: getRequiredStringFlag(flags, 'name'),
          prompt: getRequiredStringFlag(flags, 'prompt'),
          on: getEventTriggersFlag(flags),
          once: getOnceFlags(flags)
        })
      })
  )
}
