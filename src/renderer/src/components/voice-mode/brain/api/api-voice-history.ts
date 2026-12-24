// The API brain's own conversation: a frozen base (the digest) and an append-only tail of turns.
// Rendering always yields a valid Messages API list: a system message follows a user message and
// precedes an assistant one or ends the list; tool results open the next user message.
import type { ApiContentBlock, ApiMessage } from './anthropic-request'
import { distributeHeard } from './api-heard-text'

export type HistoryStep = {
  /** Assistant blocks: the spoken text, then any tool calls. */
  content: ApiContentBlock[]
  /** The text of this step as it was spoken (after the text guard). */
  spoken: string
  /** The tool results that answer this step's tool calls. */
  results?: ApiContentBlock[]
}

type Turn = {
  blocks: ApiContentBlock[]
  facts: string
  steps: HistoryStep[]
  revisionBefore: number
  pendingKeyBefore: string | null
  aborted: boolean
  /** A chat-changing action ran in this turn: it is never dropped. */
  acted: boolean
  heard: string | null
}

export type VoiceHistory = ReturnType<typeof createVoiceHistory>

export function createVoiceHistory() {
  let base: ApiContentBlock[] = []
  let turns: Turn[] = []
  let current: Turn | null = null
  let knownRevision = 0
  let pendingKey: string | null = null
  let cutShort = false

  const restore = (turn: Turn): void => {
    knownRevision = turn.revisionBefore
    pendingKey = turn.pendingKeyBefore
  }

  return {
    get knownRevision() {
      return knownRevision
    },
    get pendingKey() {
      return pendingKey
    },
    /** A fresh digest: everything before is forgotten. The last base block is a cache breakpoint. */
    rebase(blocks: ApiContentBlock[], revision: number, key: string | null): void {
      base = blocks.map((block, index) =>
        index === blocks.length - 1 && block.type === 'text'
          ? { ...block, cache_control: { type: 'ephemeral' } }
          : block
      )
      turns = []
      current = null
      knownRevision = revision
      pendingKey = key
      cutShort = false
    },
    begin(input: {
      blocks: ApiContentBlock[]
      facts: string
      revision: number
      pendingKey: string | null
    }): void {
      current = {
        blocks: input.blocks,
        facts: input.facts,
        steps: [],
        revisionBefore: knownRevision,
        pendingKeyBefore: pendingKey,
        aborted: false,
        acted: false,
        heard: null
      }
      knownRevision = input.revision
      pendingKey = input.pendingKey
    },
    /** Adds a code-written note to the current turn's facts before the next model call. */
    amendFacts(note: string): void {
      if (current) {
        current.facts = `${current.facts}\n${note}`
      }
    },
    addStep(step: HistoryStep, acted: boolean): void {
      if (current) {
        current.steps.push(step)
        current.acted ||= acted
      }
    },
    /** Ends the current turn. A turn with nothing in it is dropped as if it never began. */
    commit(aborted: boolean): void {
      const turn = current
      current = null
      if (!turn) {
        return
      }
      turn.aborted = aborted
      if (turn.heard !== null) {
        applyHeard(turn, turn.heard)
      }
      settle(turn)
      if (turn.steps.length === 0 && !turn.acted) {
        restore(turn)
        return
      }
      turns.push(turn)
    },
    /** The user heard only `heard` of the last reply. */
    noteSpoken(heard: string): void {
      cutShort = true
      if (current) {
        current.heard = heard
        return
      }
      const last = turns.at(-1)
      if (!last) {
        return
      }
      applyHeard(last, heard)
      settle(last)
      if (last.steps.length === 0 && !last.acted) {
        turns.pop()
        restore(last)
      }
    },
    /** Drops the last turn if it was aborted before any chat-changing action ran. */
    dropAbortedTurn(): void {
      const last = turns.at(-1)
      if (last?.aborted && !last.acted) {
        turns.pop()
        restore(last)
      }
    },
    takeCutShort(): boolean {
      const value = cutShort
      cutShort = false
      return value
    },
    tailChars(): number {
      return JSON.stringify(turns).length
    },
    messages(): ApiMessage[] {
      return render(base, current ? [...turns, current] : turns)
    }
  }
}

function applyHeard(turn: Turn, heard: string): void {
  const parts = distributeHeard(
    heard,
    turn.steps.map((step) => step.spoken)
  )
  turn.steps.forEach((step, index) => {
    const calls = step.content.filter((block) => block.type !== 'text')
    const text = parts[index].trim()
    step.content = text ? [{ type: 'text', text }, ...calls] : calls
    step.spoken = text
  })
}

// A step whose text was not heard and that called nothing is removed.
function settle(turn: Turn): void {
  turn.steps = turn.steps.filter((step) => step.content.length > 0)
}

function render(base: ApiContentBlock[], turns: readonly Turn[]): ApiMessage[] {
  const messages: ApiMessage[] = []
  let user: ApiContentBlock[] = [...base]
  const flushUser = (): void => {
    if (user.length > 0) {
      messages.push({ role: 'user', content: user })
      user = []
    }
  }
  for (const turn of turns) {
    user.push(...turn.blocks)
    flushUser()
    messages.push({ role: 'system', content: turn.facts })
    for (const step of turn.steps) {
      flushUser()
      messages.push({ role: 'assistant', content: step.content })
      user.push(...(step.results ?? []))
    }
  }
  flushUser()
  return messages
}
