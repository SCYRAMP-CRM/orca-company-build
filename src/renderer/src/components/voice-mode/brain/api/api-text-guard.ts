// Guards the spoken text of a thinking-disabled model against two known failure modes: internal
// XML tags leaking into the reply, and an action written out as words instead of issued.
import { VOICE_ACTION_SPECS } from '../voice-action-catalog'

export type TextGuard = {
  /** Takes a raw text delta; returns what may be spoken now. */
  push(delta: string): string
  /** End of the text block: releases or drops whatever was held back. */
  flush(): string
  /** A tag was removed from the text. */
  readonly leakedTag: boolean
  /** The model wrote an action out as text: the rest of the step was dropped. */
  readonly textAction: boolean
}

const ACTION_NAMES = VOICE_ACTION_SPECS.map((spec) => spec.name)
const ACTION_PATTERN = new RegExp(`\\b(${ACTION_NAMES.join('|')})\\b`, 'i')
// Content inside these is never speech.
const HIDDEN_TAG =
  /^(antml:|thinking|think|reasoning|reflection|scratchpad|analysis|chat-data|user-speech)/i
// These mean an action was written out instead of issued.
const ACTION_TAG = /^(antml:|function_calls|function_call|invoke|parameter|tool_use|tool_call)/i
const MAX_TAG_CHARS = 120

export function createTextGuard(): TextGuard {
  let pending = ''
  let dropRest = false
  let hiddenUntil: string | null = null
  let leakedTag = false
  let textAction = false

  const markAction = (): void => {
    textAction = true
    dropRest = true
    pending = ''
  }

  // Returns the text to emit; leaves undecided text in `pending`.
  const run = (final: boolean): string => {
    let out = ''
    while (pending !== '' && !dropRest) {
      if (hiddenUntil !== null) {
        const close = pending.toLowerCase().indexOf(`</${hiddenUntil}`)
        const end = close === -1 ? -1 : pending.indexOf('>', close)
        if (end === -1) {
          pending = final ? '' : pending.slice(-(hiddenUntil.length + 3))
          break
        }
        pending = pending.slice(end + 1)
        hiddenUntil = null
        continue
      }
      const special = pending.search(/[<{]/)
      const plain = special === -1 ? pending : pending.slice(0, special)
      const named = ACTION_PATTERN.exec(plain)
      if (named) {
        out += plain.slice(0, named.index)
        markAction()
        break
      }
      if (special === -1) {
        const held = final ? '' : heldFragment(plain)
        out += plain.slice(0, plain.length - held.length)
        pending = held
        break
      }
      out += plain
      pending = pending.slice(special)
      const step = pending[0] === '{' ? takeBrace(final) : takeTag(final)
      if (step === null) {
        break
      }
      out += step
    }
    return out
  }

  // A brace followed by a quote is JSON: a written-out action.
  const takeBrace = (final: boolean): string | null => {
    const next = /^\{\s*(\S)/.exec(pending)
    if (!next) {
      if (final) {
        pending = ''
        return ''
      }
      return null
    }
    if (next[1] === '"') {
      markAction()
      return ''
    }
    pending = pending.slice(1)
    return '{'
  }

  const takeTag = (final: boolean): string | null => {
    if (pending.length === 1) {
      if (final) {
        pending = ''
        return '<'
      }
      return null
    }
    if (!/[A-Za-z/!?]/.test(pending[1])) {
      pending = pending.slice(1)
      return '<'
    }
    const end = pending.indexOf('>')
    if (end === -1) {
      if (pending.length > MAX_TAG_CHARS) {
        pending = pending.slice(1)
        return '<'
      }
      if (final) {
        const cutTag = /^<\/?[A-Za-z][\w:.-]*(\s|$)/.test(pending)
        const text = cutTag ? '' : pending
        pending = ''
        return text
      }
      return null
    }
    const tag = pending.slice(0, end + 1)
    pending = pending.slice(end + 1)
    leakedTag = true
    const name = /^<\/?\s*([A-Za-z][\w:.-]*)/.exec(tag)?.[1] ?? ''
    if (ACTION_TAG.test(name)) {
      markAction()
      return ''
    }
    const opening = !tag.startsWith('</') && !tag.endsWith('/>')
    if (opening && HIDDEN_TAG.test(name)) {
      hiddenUntil = name.toLowerCase()
    }
    return ''
  }

  return {
    push(delta) {
      if (dropRest) {
        return ''
      }
      pending += delta
      return run(false)
    },
    flush() {
      const out = dropRest ? '' : run(true)
      pending = ''
      hiddenUntil = null
      return out
    },
    get leakedTag() {
      return leakedTag
    },
    get textAction() {
      return textAction
    }
  }
}

// Holds back a trailing word that could still grow into an action name.
function heldFragment(plain: string): string {
  const tail = /[A-Za-z_]+$/.exec(plain)?.[0] ?? ''
  if (!tail) {
    return ''
  }
  const lower = tail.toLowerCase()
  return ACTION_NAMES.some((name) => name.startsWith(lower)) ? tail : ''
}
