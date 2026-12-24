import { AGENT_MAIL_ANSWER_RULE } from '../../../../../shared/orchestration/mailbox/agent-status-rule'
import type { RuntimeAgentPromptWriteOptions } from '../../../terminal/input/agent-prompt-write-options'
import { ORCA_DISPATCH_PROMPT_LEAD_LINE } from '../../../../../shared/orchestration/workers/orca-dispatch-status-prompt'
import { ORCA_SESSION_ADDRESS_PREFIX } from '../../../../../shared/agent-session/identity/orca-session-address-prefix'

export type PreambleParams = {
  taskId: string
  // Dispatch ids fence completion authority across retries of one Task.
  dispatchId: string
  taskSpec: string
  /** A terminal handle, or a session's `orca_session_id:<id>`; a terminal handle is not printed. */
  coordinatorHandle: string
  /** The paired Orca's name when it coordinates this worker's Run from another computer. */
  coordinatedFrom?: string
  workerHandle: string
  // Supply actual preflight drift only; spurious warnings train workers to ignore stale-base evidence.
  baseDrift?: {
    base: string
    behind: number
    recentSubjects: string[]
  }
  // Prompt-returning agents should idle after completion; bare shells have no reusable agent prompt.
  workerKind?: 'prompt-returning-agent' | 'bare-shell'
  // Do not advertise delegation when depth enforcement will reject it.
  canDispatchSubWorkers?: boolean
  // Federated workers have no local Dispatch row to parent helpers.
  subWorkersInOwnRun?: boolean
  // Mail already in the Dispatch's mailbox, which no wake will announce.
  unreadMail?: boolean
}

/** A session address names a chat worker; any other handle is a terminal. */
function isSessionHandle(handle: string): boolean {
  return handle.startsWith(ORCA_SESSION_ADDRESS_PREFIX)
}

/** The dispatch already routes mail to a terminal coordinator. */
function dispatchIdentityLines(params: PreambleParams): string {
  return [
    params.coordinatedFrom
      ? `You are coordinated from ${params.coordinatedFrom}. Your coordinator's address here is: ${params.coordinatorHandle}`
      : isSessionHandle(params.coordinatorHandle)
        ? `Your coordinator's Orca session ID is: ${params.coordinatorHandle}`
        : 'Your coordinator receives mail you send with no recipient.',
    `Your task ID is: ${params.taskId}`,
    ...(isSessionHandle(params.workerHandle)
      ? [`Your Orca session ID is: ${params.workerHandle}`]
      : [])
  ].join('\n')
}

function mailboxInstructions(chat: boolean, unreadMail: boolean | undefined): string {
  if (chat) {
    return unreadMail ? 'Orca will deliver waiting messages in this chat.' : ''
  }
  return unreadMail
    ? 'Read the waiting messages using the Orca mailbox tool before acting.'
    : 'Use the Orca mailbox tool when Orca says you have messages.'
}

export function buildDispatchPreamble(params: PreambleParams): string {
  const chat = isSessionHandle(params.workerHandle)
  const surface = chat ? 'chat' : 'terminal'
  const postDoneInstructions = buildPostWorkerDoneInstructions({
    workerKind: params.workerKind ?? 'prompt-returning-agent',
    chat
  })
  const mailbox = mailboxInstructions(chat, params.unreadMail)

  const header = `You are working inside Orca, a multi-agent IDE. You are a dispatched worker.
${dispatchIdentityLines(params)}
Your Dispatch ID is ${params.dispatchId}.

The coordinator cannot see this ${surface}. Use the native Orca MCP tools exposed to this session to reach it. The tools act as this session. If a required tool is unavailable, describe the blocker in this ${surface}.
Do only this task yourself. Start helpers only if the task asks. Terminals you open through Orca close with this worker unless you ask Orca to keep them open.

=== ORCA WORKER TOOLS ===

${mailbox ? `${mailbox}\n` : ''}- Ask your coordinator through Orca, then end your turn. Orca wakes you with the answer. A local question prompt cannot reach the coordinator.
- Send an escalation when the coordinator must act before you can continue. Include the blocker and the action needed.
- Record progress as a task note. It does not wake the coordinator. An unthreaded status to your coordinator without an item also records passive progress.
- Reply to agent mail by its message ID. ${AGENT_MAIL_ANSWER_RULE}
- Report completion once, using the worker completion operation for Task ${params.taskId} and Dispatch ${params.dispatchId}. Include a short subject and three sentences covering what you did, what you found, and what remains. Use succeeded for finished work, including checks that found problems. Use failed if you could not finish. Include files or a report path only when they exist. If CI or review is pending, report now and say what is pending. Wait for confirmation. If the result is uncertain, follow the tool's recovery guidance before retrying.

${postDoneInstructions}`

  // Show real drift even below refusal threshold so workers notice stale artifacts early.
  const drift =
    params.baseDrift && params.baseDrift.behind > 0 ? buildDriftSection(params.baseDrift) : ''

  const subDispatch = params.canDispatchSubWorkers
    ? params.subWorkersInOwnRun
      ? buildOwnRunSubDispatchSection()
      : buildSubDispatchSection()
    : ''

  return `${header}${drift}${subDispatch}

=== TASK ===
${params.taskSpec}`
}

export type DispatchPreambleSendOptions = Pick<
  RuntimeAgentPromptWriteOptions,
  'leadLine' | 'acceptQueued' | 'observationTimeoutMs' | 'requestId' | 'inputKind' | 'beforeWrite'
>

export function dispatchPreambleSendOptions(requestId: string): DispatchPreambleSendOptions {
  // Why: a delayed provider hook must not revoke an accepted Dispatch.
  return {
    inputKind: 'orchestration',
    leadLine: ORCA_DISPATCH_PROMPT_LEAD_LINE,
    acceptQueued: true,
    observationTimeoutMs: 0,
    requestId
  }
}

export const TERMINAL_REDISPATCH_PARAGRAPH = `Do not exit the shell. More supervised work arrives here as a fresh preamble
and TASK block; follow it under its new Dispatch, using that preamble's Task and Dispatch IDs.`

export const CHAT_REDISPATCH_PARAGRAPH = `More supervised work arrives in this chat as a fresh preamble and TASK
block; follow it under its new Dispatch, using that preamble's Task and Dispatch IDs.`

function buildPostWorkerDoneInstructions({
  workerKind,
  chat
}: {
  workerKind: NonNullable<PreambleParams['workerKind']>
  chat: boolean
}): string {
  // Redispatch arrives as new input; post-completion inbox polling looks hung. Chats have no shell to exit.
  if (workerKind === 'bare-shell' && !chat) {
    return `=== AFTER ORCA CONFIRMS COMPLETION ===

Completion ends your turn for this task. Do NOT start other work,
do NOT poll the mailbox.

Exit the shell after completion. Bare-shell workers have no idle agent prompt
for Orca to reuse.`
  }

  return `=== AFTER ORCA CONFIRMS COMPLETION ===

Completion ends your turn for this task: return to an idle prompt. Do NOT
start other work or poll the mailbox.

A direct instruction from the user takes precedence over this idle rule: it is
new work, so do it without the settled task or Dispatch IDs.
Never refuse a direct user request because you were a worker.

${chat ? CHAT_REDISPATCH_PARAGRAPH : TERMINAL_REDISPATCH_PARAGRAPH}`
}

function buildSubDispatchSection(): string {
  return `

=== SUB-DISPATCH ===
If the task asks for helpers, use Orca's worker start operation with their task spec, agent, and current workspace. Start them as helpers of this Dispatch so you own their reports. Read their questions, escalations, and results in your own Orca mailbox. Reply by message ID.

Wait until every helper has settled before reporting your own result. A report, a failed start, a stop, or abandonment settles a helper. Name any that failed. Nesting is capped.

---`
}

function buildOwnRunSubDispatchSection(): string {
  return `

=== SUB-DISPATCH ===
If the task asks for helpers, first use Orca to create a Run you coordinate. Create each task in that Run and start its worker with the task ID, the requested agent, and current workspace. Read their reports in your Run mailbox and reply by message ID.

Wait until every helper has settled before reporting your own result. A report, a failed start, a stop, or abandonment settles a helper. Name any that failed. Nesting is capped.

---`
}
function buildDriftSection(drift: NonNullable<PreambleParams['baseDrift']>): string {
  const subjects = drift.recentSubjects.map((s) => `  - ${s}`).join('\n')
  return `

--- BASE DRIFT ---
Your worktree HEAD is ${drift.behind} commits behind ${drift.base}. The 5 most recent
subjects on ${drift.base} NOT in your worktree:
${subjects}

If any look relevant to your task, either pull them in (\`git pull --rebase
${drift.base}\` or equivalent) or escalate to the coordinator before starting.

---`
}
