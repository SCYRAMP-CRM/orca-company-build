import { z } from 'zod'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import type { MessageRow } from '../../db/orchestration-records'
import { readAnswerSenderSnapshot } from '../../../../../shared/agent-session/journal/answer-sender-snapshot'
import {
  pairedLabelComputer,
  pairedSenderName,
  savedPairedSender
} from '../../../../../shared/orchestration/mailbox/paired-sender-name'
import { ORCHESTRATION_LEGACY_RUN_ID } from '../../../../../shared/orchestration/orchestration-rpc-contract'
import type { OrchestrationCliCommand } from '../../workers/launch/orchestration-cli-command'
import type { OrchestrationMailContent } from '../../../../../shared/agent-session/journal/agent-session-message-source'
import { BOT_ITEM_MAIL_SENDER } from '../../../../../shared/bots/bot-item-mail-sender'
import { isBackgroundWakeSender } from '../../../../../shared/orchestration/mailbox/background-wake-sender'
import type { ReportFollowUpAction } from '../../../../../shared/orchestration/mailbox/orchestration-report-follow-up'
import {
  formatBotItemReportMcpHint,
  type BotItemReportFact
} from '../../../../../shared/bots/bot-item-report-hint'

// The fields of this host's own bot-request record that name a paired sender, in every shape it
// has saved them.
const RecordedBotRequest = lazyZodSchema(() =>
  z.object({
    fromBotId: z.string().nullish(),
    toBotId: z.string().optional(),
    purpose: z.string().optional(),
    answersRequest: z.string().optional(),
    fromBotName: z.string().nullish(),
    fromPairedComputer: z.string().optional(),
    fromPairedServer: z.string().optional(),
    fromComputer: z.string().nullish()
  })
)

function readBotRequestRecord(msg: MessageRow, peerMail: MessageFormattingOptions['peerMail']) {
  const row = peerMail?.getBotRequest(msg.id)
  if (!row) {
    return null
  }
  try {
    const parsed = RecordedBotRequest.safeParse(JSON.parse(row.record))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

function pairedSenderOf(
  msg: MessageRow,
  peerMail: MessageFormattingOptions['peerMail'],
  record: ReturnType<typeof readBotRequestRecord>
): string | null {
  const paired = record ? savedPairedSender(record) : null
  if (paired) {
    return pairedSenderName(paired, msg.from_handle)
  }
  const computer = pairedLabelComputer(msg.from_handle)
  if (!computer || peerMail?.getPeerMailMessage(msg.id)?.sender_label !== msg.from_handle) {
    return null
  }
  const saved = readAnswerSenderSnapshot(msg.answer_sender_snapshot)
  const sender = saved?.party.address === msg.from_handle ? saved : undefined
  return pairedSenderName(
    { computer: sender?.host ?? computer, botName: sender?.bot ? sender.name : null },
    msg.from_handle
  )
}

const BANNER_WIDTH = 60
const SEPARATOR = '─'.repeat(BANNER_WIDTH)

export type MessageFormattingAuthority =
  | 'current'
  | 'legacy_compatibility'
  | 'legacy_recovery_replay'
  | 'legacy_read_only'

export type MessageFormattingOptions = {
  authority?: MessageFormattingAuthority
  /** Recorded links distinguish peer mail from local messages with similar sender labels; a bot
   *  request's own record names a paired sender. */
  peerMail?: {
    getPeerMailMessage(id: string): { sender_label: string } | undefined
    getBotRequest(id: string): { record: string; purpose?: string } | undefined
  }
  supportedActionHints?: readonly string[]
  /** The CLI name the recipient runs; a chat's reply line must name the one it has. */
  cliCommand?: OrchestrationCliCommand
  /** A finished task's report offers its follow-up instead of a reply its worker would never read. */
  followUp?: ReportFollowUpAction
  /** The open item a finished worker was started for, read when the report is shown. */
  reportItem?: BotItemReportFact
}

function resolveAuthority(
  msg: MessageRow,
  authority: MessageFormattingAuthority | undefined
): MessageFormattingAuthority {
  if (authority) {
    return authority
  }
  return msg.run_id === ORCHESTRATION_LEGACY_RUN_ID ||
    msg.delivery_contract === 'legacy_direct' ||
    msg.delivery_contract === 'audit_only'
    ? 'legacy_read_only'
    : 'current'
}

function appendLegacyGuidance(
  lines: string[],
  authority: MessageFormattingAuthority,
  supportedActionHints: readonly string[]
): void {
  if (authority === 'legacy_read_only') {
    lines.push('[Inspection only: reply and acknowledgment are unavailable.]')
    return
  }
  if (authority === 'legacy_compatibility') {
    lines.push('[Use only the supported legacy action shown below.]')
  } else if (authority === 'legacy_recovery_replay') {
    lines.push(
      '[This bounded recovery replay may already have been seen. Use only the action shown below.]'
    )
  }
  for (const hint of supportedActionHints) {
    lines.push(`[Supported action: ${hint}]`)
  }
}

function formatReportFollowUp(action: ReportFollowUpAction): string {
  switch (action.kind) {
    case 'information':
      return 'For your information. There is nothing to answer.'
    case 'send':
      return action.active
        ? `Use Orca's native orchestration tools to message the running follow-up Dispatch ${action.dispatchId}.`
        : `Use Orca's native orchestration tools to give Dispatch ${action.dispatchId} a follow-up task.`
    case 'worker_start_on':
      return `Use Orca's native worker start tool to start a worker on ${action.server}.`
    case 'worker_start':
      return "Use Orca's native worker start tool to start a new worker."
    case 'mail_sender':
      return `Use Orca's native orchestration tools to send new mail to ${action.to}${action.chat ? ` as a question in chat ${action.chat}` : ''}.`
  }
}

export function formatMessageBanner(msg: MessageRow, options: MessageFormattingOptions): string
export function formatMessageBanner(msg: MessageRow): string
export function formatMessageBanner(
  msg: MessageRow,
  options: MessageFormattingOptions = {}
): string {
  return formatMessageBannerWithContent(msg, options).text
}

export function formatMessageBannerWithContent(
  msg: MessageRow,
  options: MessageFormattingOptions = {}
): { text: string; content: OrchestrationMailContent } {
  const priorityTag =
    msg.priority === 'urgent' ? ' [URGENT]' : msg.priority === 'high' ? ' [HIGH]' : ''
  const authority = resolveAuthority(msg, options.authority)
  const authorityTag =
    authority === 'legacy_compatibility'
      ? ' [LEGACY COMPATIBILITY]'
      : authority === 'legacy_recovery_replay'
        ? ' [LEGACY RECOVERY REPLAY — MAY HAVE BEEN SEEN]'
        : authority === 'legacy_read_only'
          ? ' [LEGACY READ-ONLY]'
          : ''
  const botRequest = readBotRequestRecord(msg, options.peerMail)
  const paired = pairedSenderOf(msg, options.peerMail, botRequest)
  const from = paired ?? `${msg.from_handle.toUpperCase()} (${msg.from_handle})`

  const header = `──── From: ${from}${priorityTag}${authorityTag} (${msg.type}) ────`

  const lines: string[] = [header]
  const appendField = (value: string, prefix = '', suffix = ''): readonly [number, number] => {
    const start = lines.reduce((length, line) => length + line.length + 1, prefix.length)
    lines.push(prefix + value + suffix)
    return [start, start + value.length]
  }
  const subject = appendField(msg.subject, 'Subject: ')
  if (authority !== 'current') {
    appendLegacyGuidance(lines, authority, options.supportedActionHints ?? [])
  }

  const body = msg.body ? appendField(msg.body) : undefined
  const payload = msg.payload ? appendField(msg.payload, '[Payload: ', ']') : undefined

  if (authority === 'current' && options.followUp) {
    lines.push(`[${formatReportFollowUp(options.followUp)}]`)
  } else if (
    authority === 'current' &&
    msg.from_handle !== BOT_ITEM_MAIL_SENDER &&
    !isBackgroundWakeSender(msg.from_handle)
  ) {
    const replyId =
      botRequest?.fromBotId &&
      botRequest.fromBotId === botRequest.toBotId &&
      botRequest.purpose === 'handoff' &&
      botRequest.answersRequest &&
      options.peerMail?.getBotRequest(botRequest.answersRequest)?.purpose === 'question'
        ? botRequest.answersRequest
        : msg.id
    lines.push(`[Reply: Use the Orca MCP reply operation for message ${replyId}.]`)
  }
  if (authority === 'current' && options.reportItem) {
    lines.push(`[${formatBotItemReportMcpHint(options.reportItem)}]`)
  }
  lines.push(SEPARATOR)

  return {
    text: lines.join('\n'),
    content: { subject, ...(body ? { body } : {}), ...(payload ? { payload } : {}) }
  }
}

// One wrapper marks the message block boundary while leaving each banner independently parseable.
export function formatMessagesForInjection(messages: MessageRow[]): string {
  if (messages.length === 0) {
    return ''
  }

  const banners = messages.map(formatMessageBanner).join('\n\n')
  return `\n--- Orchestration Messages (${messages.length}) ---\n${banners}\n---\n`
}

export function formatMessagePointer(
  count: number,
  mailboxHandle?: string,
  heldDeliveryId?: string,
  terminalHandle?: string,
  /** Named so a check that comes back empty is still traceable to the mail it was woken for. */
  messageIds?: readonly string[]
): string {
  const noun = `${count === 1 ? 'message' : 'messages'}${messageIds?.length ? ` (${messageIds.join(', ')})` : ''}`
  const run = mailboxHandle?.startsWith('run:')
    ? ` for Run ${mailboxHandle.slice('run:'.length)}`
    : ''
  const terminal = terminalHandle ? ` in terminal ${terminalHandle}` : ''
  const read = `Use the Orca MCP mailbox tool${run}${terminal}`
  if (heldDeliveryId) {
    return `\nYou have ${count} new orchestration ${noun} after unacknowledged delivery ${heldDeliveryId}. ${read} to recover it if needed, acknowledge that delivery once handled, then read the new mail.\n`
  }
  return `\nYou have ${count} orchestration ${noun}. ${read} to read your mail.\n`
}
