// The Subscription layer's reply protocol: spoken text first, then action lines, each starting with
// a marker that carries a random token only this brain instance and its model know.

/** Every marker starts with this; a line starting with it but not the exact token is never spoken. */
export const VOICE_LAYER_MARKER_PREFIX = '@act-'

/** 128 random bits from the platform's crypto, as hex. */
export function createVoiceLayerActionToken(): string {
  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function voiceLayerActionMarker(token: string): string {
  return `${VOICE_LAYER_MARKER_PREFIX}${token}`
}

export type VoiceLayerActionLine =
  | { ok: true; name: string; input: unknown }
  | { ok: false; reason: string }

export type VoiceLayerReplyParser = {
  /** Feeds the next piece of reply text; returns the speech that may be emitted now. */
  push(delta: string): string
  /** The reply ended: decides the last line; returns the speech left to emit. */
  end(): string
  actions(): readonly VoiceLayerActionLine[]
  /** Lines never spoken nor run: fences, wrong-token markers, text after the first action. */
  ignoredLines(): number
}

const FENCE = '```'

function stripEdges(line: string): string {
  return line.replace(/^[\s`]+/, '').replace(/[\s`]+$/, '')
}

function readActionJson(rest: string): VoiceLayerActionLine {
  let parsed: unknown
  try {
    parsed = JSON.parse(rest)
  } catch {
    return { ok: false, reason: 'the action line is not valid JSON' }
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reason: 'the action line is not a JSON object' }
  }
  const name: unknown = Reflect.get(parsed, 'name')
  if (typeof name !== 'string' || name.length === 0) {
    return { ok: false, reason: 'the action line names no action' }
  }
  const input: unknown = Reflect.get(parsed, 'input')
  return { ok: true, name, input: input === undefined ? {} : input }
}

/** Length of the longest end of `text` that could still grow into the marker prefix. */
function heldMarkerSuffix(text: string): number {
  for (let size = Math.min(VOICE_LAYER_MARKER_PREFIX.length - 1, text.length); size > 0; size--) {
    if (VOICE_LAYER_MARKER_PREFIX.startsWith(text.slice(text.length - size))) {
      return size
    }
  }
  return 0
}

export function createVoiceLayerReplyParser(marker: string): VoiceLayerReplyParser {
  const actions: VoiceLayerActionLine[] = []
  let ignored = 0
  let pending = ''
  // 'open': the line's kind is not known yet; 'speech': it is spoken up to any marker it holds.
  let lineMode: 'open' | 'speech' = 'open'
  let restOfLineDropped = false
  let afterActions = false

  /** The part of a speech line that may be spoken now, and the end held back as a possible
   *  marker start (always empty once the line ended). */
  const speechPart = (text: string, lineEnded: boolean): { spoken: string; held: string } => {
    if (restOfLineDropped) {
      return { spoken: '', held: '' }
    }
    const at = text.indexOf(VOICE_LAYER_MARKER_PREFIX)
    if (at !== -1) {
      restOfLineDropped = true
      ignored += 1
      return { spoken: text.slice(0, at), held: '' }
    }
    const held = lineEnded ? 0 : heldMarkerSuffix(text)
    return { spoken: text.slice(0, text.length - held), held: text.slice(text.length - held) }
  }

  const completeLine = (line: string): string => {
    if (lineMode === 'speech') {
      const { spoken } = speechPart(line, true)
      return afterActions ? '' : spoken
    }
    const stripped = stripEdges(line)
    if (stripped.startsWith(marker) && /^[\s{]/.test(stripped.slice(marker.length))) {
      actions.push(readActionJson(stripped.slice(marker.length).trim()))
      afterActions = true
      return ''
    }
    if (stripped.startsWith(VOICE_LAYER_MARKER_PREFIX) || line.trim().startsWith(FENCE)) {
      ignored += 1
      return ''
    }
    if (stripped.length === 0) {
      return afterActions || !line.includes('\n') ? '' : '\n'
    }
    if (afterActions) {
      ignored += 1
      return ''
    }
    return speechPart(line, true).spoken
  }

  const openLineStillUndecided = (text: string): boolean => {
    const start = text.replace(/^[\s`]+/, '')
    return (
      start.length === 0 ||
      VOICE_LAYER_MARKER_PREFIX.startsWith(start) ||
      start.startsWith(VOICE_LAYER_MARKER_PREFIX) ||
      FENCE.startsWith(start) ||
      start.startsWith(FENCE) ||
      text.trimStart().startsWith('`')
    )
  }

  const drain = (final: boolean): string => {
    let out = ''
    let newline = pending.indexOf('\n')
    while (newline >= 0) {
      const line = pending.slice(0, newline + 1)
      pending = pending.slice(newline + 1)
      out += completeLine(line)
      lineMode = 'open'
      restOfLineDropped = false
      newline = pending.indexOf('\n')
    }
    if (final) {
      const last = pending
      pending = ''
      out += last.length > 0 ? completeLine(last) : ''
      lineMode = 'open'
      return out
    }
    if (lineMode === 'open' && pending.length > 0 && !openLineStillUndecided(pending)) {
      lineMode = 'speech'
      if (afterActions) {
        ignored += 1
        restOfLineDropped = true
      }
    }
    if (lineMode === 'speech') {
      const { spoken, held } = speechPart(pending, false)
      pending = held
      out += afterActions ? '' : spoken
    }
    return out
  }

  return {
    push: (delta) => {
      pending += delta
      return drain(false)
    },
    end: () => drain(true),
    actions: () => actions,
    ignoredLines: () => ignored
  }
}
