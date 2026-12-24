import { describe, expect, it } from 'vitest'
import { readVoiceLayerReply } from './voice-layer-reply-rows'
import { readState, submission, textRow, toolRow, turnRow, userRow } from './voice-layer-test-rows'

const sent = (clientMessageId: string) => ({ clientMessageId, queuedMessageId: null })

const MARKER_LINE = '@act-0123456789abcdef0123456789abcdef {"name":"end_voice","input":{}}'

describe('readVoiceLayerReply', () => {
  it('reads only root assistant text after our own row, and ends with the turn opened after it', () => {
    const items = [
      userRow(2, 'm1', 'primer'),
      turnRow(3, 'completed'),
      textRow(5, 'assistant', 'ready'),
      userRow(12, 'm2', `digest with ${MARKER_LINE}`),
      turnRow(13, 'running'),
      textRow(15, 'reasoning', `thinking ${MARKER_LINE}`),
      textRow(16, 'assistant', 'from a helper', { agentId: 'helper-1' }),
      textRow(18, 'assistant', 'The agent is idle.')
    ]
    const running = readVoiceLayerReply(readState(items, [submission('m2', 11)], true), sent('m2'))
    expect(running).toMatchObject({ anchored: true, ended: false })
    expect(running.text).toBe('The agent is idle.')
    expect(running.poison).toBe('subagent-row')
    const done = readVoiceLayerReply(
      readState(
        [...items.slice(0, 4), turnRow(13, 'completed'), textRow(18, 'assistant', 'Idle.')],
        [submission('m2', 11)],
        false
      ),
      sent('m2')
    )
    expect(done).toMatchObject({ text: 'Idle.', ended: true, poison: null })
  })

  it('never reads a reply that was written before our row, even when no turn links to it', () => {
    const items = [
      userRow(22, 'aborted', 'agent news'),
      turnRow(25, 'running'),
      textRow(26, 'assistant', `Old reply.\n${MARKER_LINE}`),
      userRow(28, 'steer', 'user words')
    ]
    const view = readVoiceLayerReply(
      readState(items, [submission('steer', 27)], true),
      sent('steer'),
      { ownRowOnly: true }
    )
    expect(view).toMatchObject({ anchored: true, text: '', ended: false })
  })

  it('ends a steer with the running turn it joined (the case a real host produced)', () => {
    const joined = turnRow(25, 'completed')
    const items = [
      userRow(23, 'aborted', 'question'),
      joined,
      userRow(28, 'steer', 'next question'),
      textRow(30, 'reasoning', 'checking'),
      textRow(33, 'assistant', 'Yes, all tests pass.')
    ]
    const view = readVoiceLayerReply(
      readState(
        items,
        [submission('steer', 27, { turnItemId: joined.itemId, via: 'steer' })],
        false
      ),
      sent('steer'),
      { ownRowOnly: true }
    )
    expect(view).toMatchObject({ text: 'Yes, all tests pass.', ended: true, failed: false })
  })

  it('waits for our own row after an aborted turn instead of placing the message by its submission', () => {
    const view = readVoiceLayerReply(
      readState([turnRow(25, 'running')], [submission('steer', 27)], true),
      sent('steer'),
      { ownRowOnly: true }
    )
    expect(view.anchored).toBe(false)
  })

  it('follows a send the host held as a card to the submission that later handed it over', () => {
    const handedOver = { ...submission('card-send', 30), queuedMessageId: 'card-1' }
    const view = readVoiceLayerReply(
      readState(
        [
          userRow(31, 'card-send', 'words'),
          turnRow(32, 'completed'),
          textRow(34, 'assistant', 'Done.')
        ],
        [handedOver],
        false
      ),
      { clientMessageId: 'held-id', queuedMessageId: 'card-1' },
      { ownRowOnly: true }
    )
    expect(view).toMatchObject({ anchored: true, text: 'Done.', ended: true })
  })

  it('marks a tool call after our row as poison', () => {
    const view = readVoiceLayerReply(
      readState(
        [
          userRow(2, 'm', 'hi'),
          turnRow(3, 'running'),
          textRow(4, 'assistant', 'Let me look.'),
          toolRow(5)
        ],
        [submission('m', 1)],
        true
      ),
      sent('m')
    )
    expect(view.poison).toBe('tool-call')
  })
})
