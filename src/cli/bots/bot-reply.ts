import { ORCA_SCRUB_SAFE_PANE_ENV } from '../../shared/agent-hook-listener/transport/agent-hook-scrub-safe-env'
import { readInjectedAgentSessionId } from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { CONNECTOR_REPLY_MAX_FILES } from '../../shared/connector-action-contract'
import type { CommandHandler, HandlerContext } from '../dispatch/dispatch'
import { getOptionalStringFlag, getRepeatedStringFlag } from '../arguments/flags'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import { readReplyNotes } from './bot-reply-notes'
import { readReplyChoices } from './bot-reply-choices'
import { readReplyCard } from './bot-reply-card'
import { leaveThread } from './bot-reply-leave-thread'
import { localFile } from '../slack/slack-action-files'
import { readMessageText } from '../slack/slack-action-args'
import { formatAttached, formatCard, formatOffered, formatReply } from './bot-reply-format'
import { sendBotReply } from './bot-reply-service'

type ReplyCaller = { paneKey: string } | { sessionId: string }

function replyCaller(): ReplyCaller {
  // Claude can scrub names containing KEY from its tools' environment; the alias survives.
  const paneKey = process.env.ORCA_PANE_KEY || process.env[ORCA_SCRUB_SAFE_PANE_ENV]
  // A native chat's agent has no pane; its session id names the chat.
  const sessionId = readInjectedAgentSessionId()
  if (paneKey) {
    return { paneKey }
  }
  if (sessionId) {
    return { sessionId }
  }
  throw new RuntimeClientError(
    'invalid_argument',
    'Run this from an agent a Slack, GitHub or Linear message woke; this is not an Orca agent pane or chat.'
  )
}

function refuseFlags(flags: HandlerContext['flags']): void {
  const has = (flag: string) =>
    getOptionalStringFlag(flags, flag) !== undefined || (flag === 'text' && flags.has('text-file'))
  const refusal = has('note')
    ? has('file')
      ? 'Send line notes and a file in two replies.'
      : !has('text')
        ? 'Line notes need --text, the review they go with.'
        : null
    : !has('text') && !has('react') && !has('file') && !flags.has('card-file')
      ? 'Give --text, --file, --card-file or --react.'
      : null
  if (refusal) {
    throw new RuntimeClientError('invalid_argument', refusal)
  }
}

export const BOT_REPLY_HANDLERS: Record<string, CommandHandler> = {
  'bot reply': async ({ flags, client, json, cwd }) => {
    if (flags.has('leave-thread')) {
      return leaveThread({ client, flags, json })
    }
    const card = await readReplyCard(flags, cwd)
    const choices = readReplyChoices(flags)
    refuseFlags(flags)
    const caller = replyCaller()
    const text = await readMessageText(flags, cwd, false)
    const emoji = getOptionalStringFlag(flags, 'react')
    const paths = getRepeatedStringFlag(flags, 'file')
    if (paths.length > CONNECTOR_REPLY_MAX_FILES) {
      throw new RuntimeClientError(
        'invalid_argument',
        `A reply takes up to ${CONNECTOR_REPLY_MAX_FILES} files; send the rest in another reply.`
      )
    }
    const notes = readReplyNotes(flags)
    const sessionId = readInjectedAgentSessionId()
    if ((emoji || paths.length > 0 || choices || card) && !sessionId) {
      throw new RuntimeClientError(
        'invalid_argument',
        "--react, --file, --choice and --card-file work only in a bot's chat."
      )
    }
    // All found before anything posts, so a missing file posts nothing.
    const files = await Promise.all(paths.map((path) => localFile(cwd, path)))
    const envelope = await sendBotReply(client, {
      caller,
      text,
      emoji,
      files,
      choices,
      card,
      notes,
      sessionId
    })
    if (!envelope) {
      return
    }
    printResult(envelope, json, (value) =>
      [
        ...(value.reacted ? [`Reacted ${value.reacted}.`] : []),
        ...(value.reply ? [formatReply(value.reply)] : []),
        ...(value.attached ? [formatAttached(value.attached)] : []),
        ...(value.offered ? [formatOffered(value.offered)] : []),
        ...(value.card ? [formatCard(value.card)] : [])
      ].join('\n')
    )
  }
}
