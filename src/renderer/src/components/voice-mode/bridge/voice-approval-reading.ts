// What a permission request says when it is read out, and whether voice may allow it. One rule
// (review CRIT-1..3, MAJ-3/8): voice may allow only when the readout carries the whole operation
// exactly, with nothing cut, sanitised away, redacted or left unsaid, and the operation is one
// simple command. Everything else is answered on screen (deny still works by voice).
import type { StructuredPromptItem } from '../../../../../shared/agent-session/view/structured-agent-session-message-projection'
import { readShellApprovalDetail } from '../../../../../shared/agent-session/requests/prompts/agent-session-approval-shell-detail'
import { isRecord } from '../../../../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import { normalizeToolInput } from '../../../../../shared/native-chat/tools/native-chat-tool-summary'
import type { VoiceScreenOnlyReason } from '../contracts'
import { sanitiseSpeech } from '../session/speech-sanitiser'
import { redactVoiceText } from './voice-redaction'

export type ApprovalBody = Extract<StructuredPromptItem['body'], { kind: 'approval' }>

/** One limit for what is spoken and what voice may allow: nothing longer is read out whole. */
export const SPOKEN_OPERATION_MAX_CHARS = 200

// Speech cannot distinguish case, punctuation, or a split path from multiple arguments.
const SPOKEN_COMMAND = /^[a-z]+(?: [a-z]+)?$/

// Keys of a structured tool input whose value is read out as the operation, in order.
const PRIMARY_KEYS = ['command', 'cmd', 'file_path', 'path', 'url', 'pattern', 'query'] as const

type ApprovalReading = {
  /** The operation as the approval card shows it, unredacted. */
  operation: string
  /** Allow is never by voice: input beyond the operation, or a structure that is not one command. */
  screenOnly: boolean
}

function primaryArgument(input: Record<string, unknown>): string {
  for (const key of PRIMARY_KEYS) {
    const value = input[key]
    if (typeof value === 'string' && value.trim()) {
      return value.trim()
    }
  }
  return ''
}

function hasExtraArguments(input: Record<string, unknown>): boolean {
  return Object.entries(input).some(
    ([key, value]) =>
      key !== 'command' &&
      !(key === 'description' && typeof value === 'string') &&
      !(key === 'dangerouslyDisableSandbox' && value === false)
  )
}

/** A shell call's stored input JSON is read as its command (the card's own reader); another
 *  structured input as its primary argument, screen-only; any other detail as stored. */
function approvalReading(body: ApprovalBody): ApprovalReading {
  const detail = body.detail ?? ''
  const input = normalizeToolInput(detail)
  if (!isRecord(input)) {
    // A plain detail can be a reason in place of the command, including on Codex.
    return { operation: detail, screenOnly: true }
  }
  const shell = readShellApprovalDetail(detail, body.toolName, body.description)
  if (!shell) {
    return { operation: primaryArgument(input), screenOnly: true }
  }
  return {
    operation: shell.command,
    screenOnly: input.command !== shell.command || hasExtraArguments(input)
  }
}

/** Title, then the tool and the prompt's description when they say something new, then the
 *  operation. Unredacted and uncut: callers decide what may be spoken. */
function summaryParts(body: ApprovalBody, operation: string): string[] {
  const parts = [(body.displayName ?? body.title).trim()]
  const says = (text: string): boolean =>
    parts.some((part) => part.toLowerCase().includes(text.toLowerCase()))
  for (const extra of [body.toolName?.trim(), body.description?.trim()]) {
    if (extra && !says(extra)) {
      parts.push(extra)
    }
  }
  if (operation.trim()) {
    parts.push(operation.trim())
  }
  return parts.filter(Boolean)
}

/** What the readout says after its lead-in: redacted, and an operation over the limit is cut. */
export function approvalSummary(body: ApprovalBody): string {
  const operation = approvalReading(body).operation.trim()
  const firstLine = operation.split(/[\r\n]/)[0]?.trim() ?? ''
  const spoken =
    firstLine.length > SPOKEN_OPERATION_MAX_CHARS || firstLine !== operation
      ? `${firstLine.slice(0, SPOKEN_OPERATION_MAX_CHARS)}...`
      : firstLine
  return redactVoiceText(summaryParts(body, spoken).join(': '))
}

export function operationScreenOnlyReason(body: ApprovalBody): VoiceScreenOnlyReason | null {
  const { operation, screenOnly } = approvalReading(body)
  if (operation.length > SPOKEN_OPERATION_MAX_CHARS || /[\r\n]/.test(operation)) {
    return 'too-long'
  }
  if (screenOnly || body.blockedPath !== undefined || !SPOKEN_COMMAND.test(operation)) {
    return 'unverified-operation'
  }
  const raw = summaryParts(body, operation).join(': ')
  return redactVoiceText(raw) === raw && sanitiseSpeech(raw) === raw ? null : 'unverified-operation'
}
