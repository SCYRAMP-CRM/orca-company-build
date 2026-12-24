import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { OrchestrationMessageSummary } from '../../../shared/orchestration/mailbox/orchestration-check-output'
import { ORCHESTRATION_PROGRESS_NOTE_MAX } from '../../../shared/rpc-contract/orchestration/orchestration-params'
import { callOrchestrationMutation } from '../../orchestration/recovery/mutation-request'
import { requireWorkerDoneSettlement } from '../../orchestration/workers/orchestration-worker-settlement'
import type { OrchestrationSendResult } from '../../orchestration/messages/send-interrupt-options'
import { RuntimeClientError } from '../../runtime/connection/types'
import type { RuntimeClient } from '../../runtime/client'
import { type ControlCaller, requireOrchestrationCaller, requireUserCaller } from './control-caller'
import { readControlText } from './scoped-files'
import { readOnly, retryRequestId, toolResult, write } from './result'

const text = z.string().trim().min(1)
const body = z
  .string()
  .min(1)
  .refine((value) => value.trim().length > 0, 'Provide a message body')
const file = text.max(4096).optional().describe('Body from a local workspace file')
const run = text.optional().describe('Exact Run ID. Omit to use the caller’s Run.')

export function orchestrationRetryFlags(retry: string | undefined): Map<string, string | boolean> {
  return retry ? new Map([['retry-request', retry]]) : new Map()
}

function acceptedSend(result: OrchestrationSendResult): OrchestrationSendResult {
  if ('lifecycle' in result && result.lifecycle?.action === 'rejected') {
    throw new RuntimeClientError(result.lifecycle.code, result.lifecycle.reason)
  }
  return result
}

export function registerMailTools(
  server: McpServer,
  client: RuntimeClient,
  caller: ControlCaller
): void {
  const ownAddress = () => requireOrchestrationCaller(caller, client)
  const paneKey = caller.sessionId ? undefined : caller.paneKey

  if (caller.principal === 'owner') {
    server.registerTool(
      'list_orchestration_inbox',
      {
        description:
          'Read historical Orca mail on this host, optionally narrowed to one terminal or Run. Owner access is required.',
        inputSchema: z.strictObject({
          limit: z.number().int().min(1).max(200).optional(),
          terminal: text.optional(),
          run
        }),
        annotations: readOnly
      },
      ({ limit, terminal, run }) =>
        toolResult(async () => {
          requireUserCaller(caller)
          ownAddress()
          const { result } = await client.call<{
            messages: OrchestrationMessageSummary[]
            count: number
          }>('orchestration.inbox', { limit, terminal, run })
          if (run && result.messages.some((message) => message.run_id !== run)) {
            throw new RuntimeClientError(
              'incompatible_runtime',
              'This host ignored the requested Run filter for orchestration mail.'
            )
          }
          return result
        })
    )
  }

  server.registerTool(
    'check_mail',
    {
      description:
        'Read this caller’s Orca mailbox. Peek leaves the unread state unchanged. Pass deliveryId as ack after processing a delivered batch.',
      inputSchema: z
        .strictObject({
          peek: z.boolean().optional(),
          all: z.boolean().optional(),
          wait: z.boolean().optional().describe('Wait for new mail before returning'),
          timeoutMs: z.number().int().min(1).max(60_000).optional(),
          ack: text.optional().describe('Delivery ID returned by the previous check'),
          run,
          retryRequestId
        })
        .refine(
          ({ peek, all, ack }) => !(peek && all) && (!ack || (!peek && !all)),
          'Acknowledge a batch in unread mode'
        ),
      annotations: write
    },
    ({ retryRequestId: retry, peek, all, wait, timeoutMs, ...args }) =>
      toolResult(async () => {
        const { result } = await callOrchestrationMutation<{
          messages: OrchestrationMessageSummary[]
          count: number
        }>(client, orchestrationRetryFlags(retry), 'orchestration.check', {
          ...args,
          terminal: ownAddress(),
          terminalPaneKey: paneKey,
          peek,
          all,
          unread: peek ? false : undefined,
          wait,
          timeoutMs: wait ? (timeoutMs ?? 15_000) : undefined
        })
        if (peek) {
          const messages = result.messages.filter((message) => message.read !== 1)
          if (wait && messages.length === 0 && result.messages.length > 0) {
            throw new RuntimeClientError(
              'peek_wait_unsupported',
              'The connected Orca host cannot wait without consuming mail in peek mode.'
            )
          }
          return { ...result, messages, count: messages.length }
        }
        return result
      })
  )

  server.registerTool(
    'ask_coordinator',
    {
      description:
        'Ask the caller’s coordinator a question and return its message ID so the caller can stop and receive the answer as Orca mail.',
      inputSchema: z
        .strictObject({
          question: body.optional(),
          questionFile: file,
          to: text.optional(),
          run,
          retryRequestId
        })
        .refine(
          ({ question, questionFile }) => Boolean(question) !== Boolean(questionFile),
          'Choose a question or a workspace file.'
        ),
      annotations: write
    },
    ({ retryRequestId: retry, questionFile, ...args }) =>
      toolResult(
        async () =>
          (
            await callOrchestrationMutation(
              client,
              orchestrationRetryFlags(retry),
              'orchestration.ask',
              {
                ...args,
                question: questionFile
                  ? await readControlText(client, caller, questionFile)
                  : args.question,
                from: ownAddress(),
                wait: false
              }
            )
          ).result
      )
  )

  server.registerTool(
    'update_task_progress',
    {
      description:
        'Record a passive progress note on your dispatched task without waking the coordinator.',
      inputSchema: z
        .strictObject({
          taskId: text.optional().describe('Task ID. Omit to use the caller’s active dispatch.'),
          note: text.max(ORCHESTRATION_PROGRESS_NOTE_MAX).optional(),
          noteFile: file,
          run,
          retryRequestId
        })
        .refine(
          ({ note, noteFile }) => Boolean(note) !== Boolean(noteFile),
          'Choose a progress note or a workspace file.'
        ),
      annotations: write
    },
    ({ taskId, note, noteFile, run: runId, retryRequestId: retry }) =>
      toolResult(async () => {
        const callerTerminalHandle = ownAddress()
        const value = noteFile ? await readControlText(client, caller, noteFile) : note
        const parsed = text.max(ORCHESTRATION_PROGRESS_NOTE_MAX).safeParse(value)
        if (!parsed.success) {
          throw new RuntimeClientError(
            'invalid_argument',
            `Provide a progress note of at most ${ORCHESTRATION_PROGRESS_NOTE_MAX} characters.`
          )
        }
        return (
          await callOrchestrationMutation(
            client,
            orchestrationRetryFlags(retry),
            'orchestration.taskUpdate',
            {
              id: taskId,
              note: parsed.data,
              run: runId,
              callerTerminalHandle,
              senderPaneKey: paneKey
            }
          )
        ).result
      })
  )

  server.registerTool(
    'escalate_worker',
    {
      description:
        'Report a blocker on the caller’s exact worker dispatch and notify its coordinator.',
      inputSchema: z
        .strictObject({
          taskId: text,
          dispatchId: text,
          subject: text,
          body: body.optional(),
          bodyFile: file,
          retryRequestId
        })
        .refine(
          ({ body, bodyFile }) => Boolean(body) !== Boolean(bodyFile),
          'Choose a report or a workspace file.'
        ),
      annotations: write
    },
    ({ taskId, dispatchId, subject, body: report, bodyFile, retryRequestId: retry }) =>
      toolResult(async () => {
        const { result } = await callOrchestrationMutation<OrchestrationSendResult>(
          client,
          orchestrationRetryFlags(retry),
          'orchestration.send',
          {
            from: ownAddress(),
            senderPaneKey: paneKey,
            type: 'escalation',
            subject,
            body: bodyFile ? await readControlText(client, caller, bodyFile) : report,
            payload: JSON.stringify({ taskId, dispatchId })
          }
        )
        return acceptedSend(result)
      })
  )

  server.registerTool(
    'finish_worker',
    {
      description:
        'Complete the caller’s exact worker dispatch and report to its coordinator. Use failed when the work could not be completed.',
      inputSchema: z
        .strictObject({
          taskId: text,
          dispatchId: text,
          outcome: z.enum(['succeeded', 'failed']),
          body: body.optional(),
          bodyFile: file,
          subject: text.optional(),
          filesModified: z.array(text).max(50).optional(),
          reportPath: text.optional(),
          retryRequestId
        })
        .refine(
          ({ body, bodyFile }) => Boolean(body) !== Boolean(bodyFile),
          'Choose a report or a workspace file.'
        ),
      annotations: write
    },
    ({ subject, body: report, bodyFile, retryRequestId: retry, ...details }) =>
      toolResult(async () => {
        const payload = JSON.stringify(details)
        const { result } = await callOrchestrationMutation<OrchestrationSendResult>(
          client,
          orchestrationRetryFlags(retry),
          'orchestration.send',
          {
            from: ownAddress(),
            senderPaneKey: paneKey,
            type: 'worker_done',
            payload,
            subject: subject ?? 'Worker finished',
            body: bodyFile ? await readControlText(client, caller, bodyFile) : report,
            waitForLifecycleSettlement: true
          },
          undefined,
          120_000
        )
        await requireWorkerDoneSettlement(client, 'worker_done', payload, result)
        return acceptedSend(result)
      })
  )
}
