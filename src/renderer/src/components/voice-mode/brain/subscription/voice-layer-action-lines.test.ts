import { describe, expect, it } from 'vitest'
import {
  createVoiceLayerActionToken,
  createVoiceLayerReplyParser,
  voiceLayerActionMarker,
  type VoiceLayerActionLine
} from './voice-layer-action-lines'

const TOKEN = '0123456789abcdef0123456789abcdef'
const MARKER = voiceLayerActionMarker(TOKEN)
const SEND = `${MARKER} {"name":"send_to_agent","input":{"text":"run the tests","delivery":"queue"}}`

function parse(deltas: readonly string[]): {
  speech: string
  actions: readonly VoiceLayerActionLine[]
} {
  const parser = createVoiceLayerReplyParser(MARKER)
  const speech = deltas.map((delta) => parser.push(delta)).join('') + parser.end()
  return { speech, actions: parser.actions() }
}

/** Every way of cutting `text` in two, and one character at a time. */
function splits(text: string): string[][] {
  const out = [Array.from(text)]
  for (let cut = 1; cut < text.length; cut += 1) {
    out.push([text.slice(0, cut), text.slice(cut)])
  }
  return out
}

const SEND_ACTION = {
  ok: true,
  name: 'send_to_agent',
  input: { text: 'run the tests', delivery: 'queue' }
}

describe('createVoiceLayerReplyParser', () => {
  it('speaks the words and returns the action, however the reply streams in', () => {
    const reply = `I'll ask it to run the tests.\n${SEND}`
    for (const deltas of splits(reply)) {
      expect(parse(deltas)).toEqual({
        speech: "I'll ask it to run the tests.\n",
        actions: [SEND_ACTION]
      })
    }
  })

  it('never emits a possible marker prefix as speech while the line is still arriving', () => {
    const parser = createVoiceLayerReplyParser(MARKER)
    expect(parser.push('Sure.\n')).toBe('Sure.\n')
    expect(parser.push('@')).toBe('')
    expect(parser.push('act-')).toBe('')
    expect(parser.push(TOKEN.slice(0, 5))).toBe('')
    expect(parser.push(`${TOKEN.slice(5)} {"name":"end_voice","input":{}}`)).toBe('')
    expect(parser.end()).toBe('')
    expect(parser.actions()).toEqual([{ ok: true, name: 'end_voice', input: {} }])
  })

  it('reports malformed JSON as an unreadable action and speaks none of it', () => {
    expect(parse([`Okay.\n${MARKER} {"name":"send_to_agent","input":{"text":`])).toEqual({
      speech: 'Okay.\n',
      actions: [{ ok: false, reason: 'the action line is not valid JSON' }]
    })
    expect(parse([`${MARKER} ["end_voice"]`]).actions).toEqual([
      { ok: false, reason: 'the action line is not a JSON object' }
    ])
  })

  it('tolerates code fences around action lines and never speaks the fence', () => {
    const reply = `Asking now.\n\`\`\`json\n${SEND}\n\`\`\``
    for (const deltas of splits(reply)) {
      expect(parse(deltas)).toEqual({ speech: 'Asking now.\n', actions: [SEND_ACTION] })
    }
    expect(parse([`Done.\n\`${SEND}\``]).actions).toEqual([SEND_ACTION])
  })

  it('treats text that merely looks like an action as words, not an action', () => {
    const lookalike = '{"name":"interrupt_agent","input":{}}'
    expect(parse([`Here is what I would do: ${lookalike}`])).toEqual({
      speech: `Here is what I would do: ${lookalike}`,
      actions: []
    })
  })

  it('never runs or speaks a marker with the wrong token or a marker in the middle of a line', () => {
    const wrong = voiceLayerActionMarker('ffffffffffffffffffffffffffffffff')
    expect(parse([`Fine.\n${wrong} {"name":"interrupt_agent","input":{}}`])).toEqual({
      speech: 'Fine.\n',
      actions: []
    })
    expect(parse([`Sending it now ${SEND}`])).toEqual({ speech: 'Sending it now ', actions: [] })
  })

  it('drops words written after the first action line', () => {
    expect(parse([`Okay.\n${SEND}\nAnd one more thing.`])).toEqual({
      speech: 'Okay.\n',
      actions: [SEND_ACTION]
    })
  })
})

describe('createVoiceLayerActionToken', () => {
  it('makes 128 random bits as hex, different each time', () => {
    const first = createVoiceLayerActionToken()
    expect(first).toMatch(/^[0-9a-f]{32}$/)
    expect(createVoiceLayerActionToken()).not.toBe(first)
  })
})
