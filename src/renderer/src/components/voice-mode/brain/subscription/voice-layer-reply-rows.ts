// Which rows of the auxiliary session are the reply to one of our own messages. Only root assistant
// text after our own message's journal row is ever read; anything else the agent does poisons it.
import type {
  AgentJournalRenderItem,
  AgentJournalSubmission
} from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import { agentJournalSubmissionKey } from '../../../../../../shared/agent-session/journal/agent-session-journal-item-key'
import type { AgentSessionLatestTurn } from '../../../../../../shared/agent-session/agent-session-wire'

export type VoiceLayerReadState = {
  items: readonly AgentJournalRenderItem[]
  submissions: readonly AgentJournalSubmission[]
  latestTurn?: AgentSessionLatestTurn | null
  /** The host's main-agent work state: true from a send's admission until its turn ends. */
  working?: boolean
}

export type VoiceLayerPendingPrompt = {
  itemId: string
  revision: number
  kind: 'approval' | 'question'
  rejectOptionId: string | null
}

export type VoiceLayerReplyView = {
  /** Our own message's row (or its submission's position) is in the journal. */
  anchored: boolean
  /** Root assistant text after our message, rows joined by newlines. */
  text: string
  /** Why the reply is poisoned, when the agent did anything but write root assistant text. */
  poison: string | null
  pendingPrompts: VoiceLayerPendingPrompt[]
  /** The turn that took our message ended, or the host refused the message. */
  ended: boolean
  failed: boolean
}

/** Where our message sits. Its own row is written when the agent reads it, so rows after it answer
 *  it even when it steered a reply still running; without that row only a send that opened its own
 *  turn may be placed by its submission. */
function anchorSequence(
  state: VoiceLayerReadState,
  ownKey: string,
  submission: AgentJournalSubmission | undefined,
  ownRowOnly: boolean
): number | null {
  const ownRow = state.items.find((item) => item.itemId === ownKey)
  if (ownRow) {
    return ownRow.sequence
  }
  const openedOwnTurn =
    !ownRowOnly && submission?.dispatchState === 'accepted' && submission.answeredInTurn == null
  return openedOwnTurn && typeof submission.submittedSequence === 'number'
    ? submission.submittedSequence
    : null
}

function messageText(item: AgentJournalRenderItem): string | null {
  if (item.body.kind !== 'message') {
    return null
  }
  const texts: string[] = []
  for (const block of item.body.blocks) {
    if (block.type !== 'text') {
      return null
    }
    texts.push(block.text)
  }
  return texts.join('')
}

/** Null for rows a voice layer may write; otherwise why the row poisons its turn. */
export function voiceLayerRowPoison(item: AgentJournalRenderItem): string | null {
  if (item.agentId !== undefined) {
    return 'subagent-row'
  }
  const { body } = item
  if (
    body.kind === 'tool-call' ||
    body.kind === 'diff' ||
    body.kind === 'approval' ||
    body.kind === 'question'
  ) {
    return body.kind
  }
  if (body.kind !== 'message') {
    return null
  }
  if (body.role === 'tool') {
    return 'tool-message'
  }
  return body.role === 'assistant' && messageText(item) === null ? 'tool-block' : null
}

function pendingPrompt(item: AgentJournalRenderItem): VoiceLayerPendingPrompt | null {
  const { body } = item
  if (
    (body.kind !== 'approval' && body.kind !== 'question') ||
    body.resolution.state !== 'pending'
  ) {
    return null
  }
  const reject =
    body.kind === 'approval'
      ? (body.options.find((option) => option.intent === 'reject_once')?.id ?? null)
      : null
  return { itemId: item.itemId, revision: item.revision, kind: body.kind, rejectOptionId: reject }
}

type TurnRow = { itemId: string; state: string; outcome?: string; userItemId?: string }

function rootTurns(state: VoiceLayerReadState): (AgentJournalRenderItem & { turn: TurnRow })[] {
  const turns: (AgentJournalRenderItem & { turn: TurnRow })[] = []
  for (const item of state.items) {
    if (item.body.kind === 'turn' && item.agentId === undefined) {
      turns.push({ ...item, turn: { itemId: item.itemId, ...item.body } })
    }
  }
  return turns.sort((left, right) => left.sequence - right.sequence)
}

/** The turn that answers our message: one linked to it (a send the host folded into a running turn
 *  names it in `answeredInTurn`), else the first opened after its row. The host keys `userItemId` by
 *  the provider's own message id, so a link is often missing. */
function turnOfMessage(
  state: VoiceLayerReadState,
  ownKey: string,
  submission: AgentJournalSubmission | undefined,
  anchor: number
): TurnRow | null {
  const joined = submission?.answeredInTurn?.turnItemId
  const turns = rootTurns(state)
  const linked = turns.find(
    (item) => item.turn.userItemId === ownKey || (joined !== undefined && item.itemId === joined)
  )
  const opened = turns.find((item) => item.sequence > anchor)
  return (linked ?? opened)?.turn ?? null
}

/** What a send answered: its id, and the card the host held it as instead of handing it over (the
 *  host then hands it over later under a new client message id, naming the card). */
export type VoiceLayerSent = { clientMessageId: string; queuedMessageId: string | null }

function sentSubmission(
  state: VoiceLayerReadState,
  sent: VoiceLayerSent
): AgentJournalSubmission | undefined {
  return state.submissions.find(
    (entry) =>
      entry.clientMessageId === sent.clientMessageId ||
      (sent.queuedMessageId !== null && entry.queuedMessageId === sent.queuedMessageId)
  )
}

/** Reads the reply to the message `sent` from the session's current state.
 *  `ownRowOnly`: the message may have joined a reply still running (it followed an aborted turn). */
export function readVoiceLayerReply(
  state: VoiceLayerReadState,
  sent: VoiceLayerSent,
  options: { ownRowOnly?: boolean } = {}
): VoiceLayerReplyView {
  const submission = sentSubmission(state, sent)
  const ownKey = agentJournalSubmissionKey(submission?.clientMessageId ?? sent.clientMessageId)
  const rejected = submission?.dispatchState === 'rejected'
  const anchor = anchorSequence(state, ownKey, submission, options.ownRowOnly === true)
  if (anchor === null) {
    return {
      anchored: false,
      text: '',
      poison: null,
      pendingPrompts: [],
      ended: rejected,
      failed: rejected
    }
  }
  const after = state.items
    .filter((item) => item.sequence > anchor && item.itemId !== ownKey)
    .sort((left, right) => left.sequence - right.sequence)
  const texts: string[] = []
  let poison: string | null = null
  const pendingPrompts: VoiceLayerPendingPrompt[] = []
  for (const item of after) {
    poison ??= voiceLayerRowPoison(item)
    const prompt = pendingPrompt(item)
    if (prompt) {
      pendingPrompts.push(prompt)
    }
    if (
      item.body.kind === 'message' &&
      item.body.role === 'assistant' &&
      item.agentId === undefined
    ) {
      const text = messageText(item)
      if (text !== null) {
        texts.push(text)
      }
    }
  }
  const turn = turnOfMessage(state, ownKey, submission, anchor)
  const running = rootTurns(state).filter((item) => item.turn.state === 'running')
  // A steer the host folded into a turn that then ended links to no turn: the host saying nothing
  // is owed any more ends it.
  const settledByHost =
    state.working === false && running.length === 0 && submission?.dispatchState !== 'pending'
  const ended = rejected || (turn !== null ? turn.state !== 'running' : settledByHost)
  return {
    anchored: true,
    text: texts.join('\n'),
    poison,
    pendingPrompts,
    ended,
    failed: rejected || (turn !== null && turn.state !== 'running' && turn.outcome === 'failure')
  }
}
