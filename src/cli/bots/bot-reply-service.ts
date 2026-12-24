import { randomUUID } from 'node:crypto'
import { hasHtmlFenceCandidate } from '../../shared/markdown/html-document-fences'
import type { ConnectorActionArgs } from '../../shared/connector-action-contract'
import type { ConnectorReview } from '../../shared/connector-review-contract'
import type { SlackCard } from '../../shared/connector-slack-card'
import {
  CONNECTOR_REPLY_HTML_PAGE_AS_FILE,
  CONNECTOR_REPLY_UNAVAILABLE
} from '../../shared/rpc-contract/connectors/connector-params'
import type { RuntimeRpcSuccess } from '../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import type { RuntimeClient } from '../runtime/client'
import { RuntimeClientError } from '../runtime/connection/types'
import { newPostId, uploadArgs, uploadFile, type LocalFile } from '../slack/slack-action-files'
import type { ActionResult } from '../slack/slack-action-format'
import { replyWithHtmlPages } from './bot-reply-html-pages'
import type { BotReplyResult, ConnectorReply } from './bot-reply-format'

// The host retries an unavailable cloud itself, waiting out Retry-After, so the call can take a while.
const REPLY_TIMEOUT_MS = 180_000

// A host that can't post for anyone: connectors off or signed out.
const REPLY_UNAVAILABLE_CODES = new Set(['connector_not_connected', 'connectors_disabled'])

// Each says what was true and what to do instead; a Home chat or automation run is the common case.
const REPLY_REFUSALS: Readonly<Record<string, string>> = {
  not_a_cloud_conversation:
    "Nothing was posted: this chat isn't attached to a Slack, GitHub, Linear or Discord thread on this host. A reply works only in a conversation someone started by messaging the bot there, or an event's run that answers in its thread. Your Home chat has none, and an automation run has one only when its results go to the event's thread (--results-to thread); put it in your final message, which goes wherever this chat's results go.",
  bot_chat_reply:
    'Nothing was posted: this is your Chat, which has no one conversation to post into. Your final message is posted when you finish.',
  not_this_bots_conversation:
    "Nothing was posted: this chat's conversation doesn't belong to this bot."
}

type ReplyCaller = { paneKey: string } | { sessionId: string }

function refusalOf(error: unknown): never {
  if (error instanceof RuntimeClientError && REPLY_UNAVAILABLE_CODES.has(error.code)) {
    throw new RuntimeClientError('not_a_cloud_conversation', CONNECTOR_REPLY_UNAVAILABLE)
  }
  const refusal = error instanceof RuntimeClientError && REPLY_REFUSALS[error.code]
  if (refusal) {
    throw new RuntimeClientError(error.code, refusal)
  }
  throw error
}

type ActResponse =
  | { ok: true; result: ActionResult & { place?: string } }
  | { ok: false; refusal: string; message: string }

/** One `reply` act: a file's upload slot, or the files staged for it with its words. */
async function replyAct(
  client: RuntimeClient,
  sessionId: string,
  args: ConnectorActionArgs
): Promise<RuntimeRpcSuccess<ActionResult & { place?: string }>> {
  const answer = await client
    .call<ActResponse>(
      'connector.act',
      { sessionId, verb: 'reply', args },
      { timeoutMs: REPLY_TIMEOUT_MS }
    )
    .catch(refusalOf)
  if (!answer.result.ok) {
    throw new RuntimeClientError(answer.result.refusal, answer.result.message)
  }
  return { ...answer, result: answer.result.result }
}

const withText = (text: string | undefined) => (text ? { text } : {})
const SETTLE_CHECKS = 4
const SETTLE_CHECK_MS = 1500
// How a queued reply's posts can end; anything else asking again meets leaves it queued.
const SETTLED_REFUSALS = new Set(['post_failed', 'post_uncertain'])

/** --file: each file takes a slot in the thread that woke the run and its bytes go from disk
 *  straight to it; then one reply names them all, with --text, as one post. Each postId is minted
 *  once, so the host's retries after a lost answer stage and post each at most once. */
async function replyWithFiles(
  client: RuntimeClient,
  sessionId: string,
  files: readonly LocalFile[],
  text: string | undefined
): Promise<
  RuntimeRpcSuccess<ActionResult & { place?: string; posts: number; unconfirmed?: true }>
> {
  return postStaged(client, sessionId, await stageReplyFiles(client, sessionId, files), text)
}

/** One reply naming the staged files, with the words, as one post. */
async function postStaged(
  client: RuntimeClient,
  sessionId: string,
  staged: string[],
  text: string | undefined
) {
  const args = { files: staged, ...withText(text), postId: newPostId() }
  const posted = await settledReply(client, sessionId, args)
  return { ...posted, result: { ...posted.result, posts: 1 } }
}

/** Each file takes a slot in the thread and goes there from disk; nothing is posted yet. */
async function stageReplyFiles(
  client: RuntimeClient,
  sessionId: string,
  files: readonly LocalFile[]
): Promise<string[]> {
  const staged: string[] = []
  for (const file of files) {
    const postId = newPostId()
    const slot = await replyAct(client, sessionId, { ...uploadArgs(file), postId })
    if (!slot.result.upload) {
      throw new RuntimeClientError(
        'cloud_lacks_direct_files',
        "Orca Cloud didn't say where to send the file; nothing was posted. Update Orca and try again."
      )
    }
    await uploadFile(slot.result.upload.url, file)
    staged.push(postId)
  }
  return staged
}

/** A queued reply asked again under the same postId: the cloud posts nothing more and says how its
 *  posts went, so a share or buttons Slack refuses reach the bot rather than reading as queued. */
async function settledReply(
  client: RuntimeClient,
  sessionId: string,
  args: ConnectorActionArgs
): Promise<RuntimeRpcSuccess<ActionResult & { place?: string; unconfirmed?: true }>> {
  let posted = await replyAct(client, sessionId, args)
  for (let check = 0; posted.result.queued && check < SETTLE_CHECKS; check++) {
    await new Promise((resolve) => setTimeout(resolve, SETTLE_CHECK_MS))
    try {
      posted = await replyAct(client, sessionId, args)
    } catch (error) {
      if (error instanceof RuntimeClientError && SETTLED_REFUSALS.has(error.code)) {
        throw error
      }
      // The reply is queued either way; only how it went is unknown.
      return { ...posted, result: { ...posted.result, unconfirmed: true } }
    }
  }
  return posted
}

export async function sendBotReply(
  client: RuntimeClient,
  {
    caller,
    text,
    emoji,
    files,
    choices,
    card,
    notes,
    sessionId
  }: {
    caller: ReplyCaller
    text?: string
    emoji?: string
    files: readonly LocalFile[]
    choices?: string[]
    card?: SlackCard
    notes?: ConnectorReview
    sessionId?: string
  }
): Promise<RuntimeRpcSuccess<BotReplyResult> | undefined> {
  const reacted =
    emoji && sessionId
      ? await client
          .call<{ ok: true }>(
            'connector.react',
            { sessionId, emoji },
            { timeoutMs: REPLY_TIMEOUT_MS }
          )
          .catch(refusalOf)
      : undefined
  // With files, --text goes with them as one post.
  const attached =
    files.length > 0 && sessionId ? await replyWithFiles(client, sessionId, files, text) : undefined
  // Buttons need the post's own id for a press to find, so they go as an act, not the reply outbox.
  const offered =
    choices && text && sessionId
      ? await settledReply(client, sessionId, { text, choices, postId: newPostId() })
      : undefined
  const cardReply =
    card && sessionId
      ? await settledReply(client, sessionId, { card, postId: newPostId() })
      : undefined
  const reply = (pagesAsFiles: boolean) =>
    client.call<ConnectorReply>(
      'connector.reply',
      // Minted once here, so Orca Cloud posts it once however often the host retries.
      {
        ...caller,
        replyId: randomUUID(),
        text,
        ...(notes ? { review: notes } : {}),
        ...(pagesAsFiles ? { pagesAsFiles: true } : {})
      },
      { timeoutMs: REPLY_TIMEOUT_MS }
    )
  let pages: { files: number; sent: Awaited<ReturnType<typeof replyWithFiles>> } | undefined
  const replied =
    text && files.length === 0 && !offered && !cardReply
      ? await reply(sessionId !== undefined && hasHtmlFenceCandidate(text)).catch(
          async (error: unknown) => {
            if (
              !(
                error instanceof RuntimeClientError &&
                error.code === CONNECTOR_REPLY_HTML_PAGE_AS_FILE
              ) ||
              !sessionId
            ) {
              return refusalOf(error)
            }
            // Whole HTML pages go to Slack as files with the rest of the words, or inline as before.
            pages =
              (await replyWithHtmlPages(
                text,
                (found) => stageReplyFiles(client, sessionId, found),
                (ids, rest) => postStaged(client, sessionId, ids, rest)
              )) ?? undefined
            return pages ? undefined : reply(false).catch(refusalOf)
          }
        )
      : undefined
  const envelope = replied ?? attached ?? pages?.sent ?? offered ?? cardReply ?? reacted
  if (!envelope) {
    return undefined
  }
  const result: BotReplyResult = {
    ...(reacted && emoji ? { reacted: emoji } : {}),
    ...(replied ? { reply: replied.result } : {}),
    ...(attached ? { attached: { ...attached.result, files: files.length } } : {}),
    ...(pages ? { attached: { ...pages.sent.result, files: pages.files } } : {}),
    ...(offered && choices ? { offered: { ...offered.result, choices: choices.length } } : {}),
    ...(cardReply
      ? {
          card: {
            status: cardReply.result.queued ? 'queued' : 'posted',
            place: cardReply.result.place ?? cardReply.result.target?.label ?? 'the thread',
            ...(cardReply.result.url ? { url: cardReply.result.url } : {}),
            ...(cardReply.result.unconfirmed ? { unconfirmed: true } : {}),
            ...(cardReply.result.notices ? { notices: cardReply.result.notices } : {})
          }
        }
      : {})
  }
  return { ...envelope, result }
}
