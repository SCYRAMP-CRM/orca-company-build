import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { readApprovalReport } from '../../../shared/orchestration/approvals/worker-approval-report-wire'
import type { OrchestrationCheckOutput } from '../../../shared/orchestration/mailbox/orchestration-check-output'
import { ORCHESTRATION_SCOPED_WORKER_APPROVAL_RUNTIME_CAPABILITY } from '../../../shared/orchestration/orchestration-runtime-capabilities'
import {
  APPROVAL_REASON_MAX_CHARS,
  type WorkerApprovalAnswerReceipt
} from '../../../shared/rpc-contract/orchestration/orchestration-approval-answer-params'
import { escapeTerminalControlCharacters } from '../../../shared/terminal/output/terminal-control-character-escape'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { requireOrchestrationCaller, type ControlCaller } from './control-caller'
import { askHumanDecision } from './human-decision'
import { retryRequestId, toolResult, write } from './result'

const id = z.string().trim().min(1).max(512)
const statusSchema = z.object({ capabilities: z.array(z.string()).optional() })

export function registerWorkerApprovalTools(
  server: McpServer,
  client: RuntimeClient,
  caller: ControlCaller
) {
  server.registerTool(
    'answer_worker_approval',
    {
      description:
        'Ask the person to decide a pending worker approval reported to this coordinator. Orca keeps its coordinator approval setting and person-only restrictions.',
      inputSchema: z.strictObject({
        dispatch: id,
        prompt: id,
        run: id.optional(),
        reason: z.string().trim().min(1).max(APPROVAL_REASON_MAX_CHARS),
        retryRequestId
      }),
      annotations: write
    },
    ({ dispatch, prompt, run, reason, retryRequestId: retry }, { signal }) =>
      toolResult(async () => {
        const from = requireOrchestrationCaller(caller, client)
        const { result } = await client.call<OrchestrationCheckOutput>('orchestration.check', {
          terminal: from,
          terminalPaneKey: caller.sessionId ? undefined : caller.paneKey,
          run,
          all: true
        })
        const reports = result.messages.flatMap(({ id, payload }) => {
          const approval = readApprovalReport({ id, payload: payload ?? null })
          return approval?.approvalId === prompt && approval.worker.dispatchId === dispatch
            ? [approval]
            : []
        })
        const approval = reports.find((entry) => entry.state === 'open')
        const choices = approval?.allowedActions.filter(
          (choice) => !approval.personOnly || choice === 'deny'
        )
        if (!approval || !choices?.length || reports.some((entry) => entry.state !== 'open')) {
          throw new RuntimeClientError(
            'approval_not_open',
            'This Run has no open approval matching that dispatch and prompt.'
          )
        }
        const description = [
          `Worker ${dispatch} requests permission (${prompt}).`,
          'Worker-supplied request details:',
          ...[approval.summary.title, approval.summary.detail, approval.summary.reason].flatMap(
            (value) => (value ? [escapeTerminalControlCharacters(value, true).slice(0, 1200)] : [])
          ),
          `Coordinator’s reason: ${escapeTerminalControlCharacters(reason, true)}`
        ].join('\n')
        const decision = await askHumanDecision(server, description, choices, signal)
        const params = { dispatch, prompt, decision, reason, from, requireCoordinator: true }
        const answered = await client.call<WorkerApprovalAnswerReceipt>(
          'orchestration.approvalAnswer',
          params,
          {
            ...(retry ? { orchestrationRequestId: retry, orchestrationReplayOnly: true } : {}),
            requestSelection: {
              paramsForStatus: (raw) => {
                const status = statusSchema.safeParse(raw)
                if (
                  !status.success ||
                  !status.data.capabilities?.includes(
                    ORCHESTRATION_SCOPED_WORKER_APPROVAL_RUNTIME_CAPABILITY
                  )
                ) {
                  throw new RuntimeClientError(
                    'incompatible_runtime',
                    'This host cannot recheck coordinator ownership for worker approvals.'
                  )
                }
                return params
              }
            }
          }
        )
        return answered.result
      })
  )
}
