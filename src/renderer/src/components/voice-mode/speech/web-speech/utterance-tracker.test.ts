import { describe, expect, it } from 'vitest'
import { UtteranceTracker, type RecognitionResultView } from './utterance-tracker'

const interim = (text: string): RecognitionResultView => ({ text, final: false })
const final = (text: string): RecognitionResultView => ({ text, final: true })

describe('end of utterance', () => {
  it('waits 800 ms of quiet after the last change once a final result exists', () => {
    const tracker = new UtteranceTracker()
    expect(tracker.observe([interim('run the')], 1_000)).toEqual({
      started: true,
      partial: 'run the'
    })
    tracker.observe([interim('run the tests')], 1_200)
    // The final repeats the same words: not a change, so quiet still runs from 1,200.
    tracker.observe([final('run the tests')], 1_900)
    expect(tracker.decide(1_999)).toBeNull()
    expect(tracker.decide(2_000)).toEqual({
      kind: 'utterance',
      text: 'run the tests',
      timing: { startedAtMs: 1_000, speechEndedAtMs: 1_200 },
      continues: false
    })
  })

  it('needs only 350 ms when the final text ends in punctuation', () => {
    const tracker = new UtteranceTracker()
    tracker.observe([final('Should I allow it?')], 500)
    expect(tracker.decide(849)).toBeNull()
    expect(tracker.decide(850)).toMatchObject({ kind: 'utterance', text: 'Should I allow it?' })
  })

  it('emits the interim text after 1,200 ms when no final result came', () => {
    const tracker = new UtteranceTracker()
    tracker.observe([interim('stop')], 100)
    expect(tracker.nextDueAtMs()).toBe(1_300)
    expect(tracker.decide(1_299)).toBeNull()
    expect(tracker.decide(1_300)).toMatchObject({ kind: 'utterance', text: 'stop' })
  })

  it('caps the wait 2,000 ms after the latest final and carries the rest on', () => {
    const tracker = new UtteranceTracker()
    tracker.observe([final('yes allow it'), interim('and then')], 1_000)
    for (let at = 1_100; at <= 3_000; at += 100) {
      tracker.observe([final('yes allow it'), interim(`and then ${at}`)], at)
    }
    expect(tracker.decide(3_000)).toEqual({
      kind: 'utterance',
      text: 'yes allow it',
      timing: { startedAtMs: 1_000, speechEndedAtMs: 1_000 },
      continues: true
    })
    // The rest is a new utterance that started now, and its words are not delivered twice.
    tracker.observe([final('yes allow it'), final('and then 3000 run it')], 3_100)
    expect(tracker.decide(3_900)).toEqual({
      kind: 'utterance',
      text: 'and then 3000 run it',
      timing: { startedAtMs: 3_000, speechEndedAtMs: 3_100 },
      continues: false
    })
  })

  it('never delivers words twice when an emitted interim later becomes final', () => {
    const tracker = new UtteranceTracker()
    tracker.observe([final('tell me a story'), interim('stop')], 0)
    expect(tracker.decide(800)).toMatchObject({ text: 'tell me a story stop' })
    expect(tracker.observe([final('tell me a story'), final('stop')], 900)).toEqual({
      started: false,
      partial: null
    })
    tracker.observe([final('tell me a story'), final('stop'), interim('just say done')], 1_000)
    expect(tracker.decide(2_200)).toMatchObject({ text: 'just say done' })
    tracker.observe([final('tell me a story'), final('stop'), final('just say done more')], 2_300)
    expect(tracker.decide(3_100)).toMatchObject({ text: 'more' })
  })

  it('ends speech that brought no words when the deadline passes', () => {
    const tracker = new UtteranceTracker()
    tracker.begin(100)
    expect(tracker.decide(10_000)).toBeNull()
    tracker.expectWordsBy(1_600)
    expect(tracker.decide(1_599)).toBeNull()
    expect(tracker.decide(1_600)).toEqual({ kind: 'no-words' })
  })

  it('keeps the start of an utterance begun before its first words', () => {
    const tracker = new UtteranceTracker()
    tracker.begin(400)
    expect(tracker.observe([interim('yes')], 900)).toEqual({ started: false, partial: 'yes' })
    expect(tracker.decide(2_100)).toMatchObject({
      timing: { startedAtMs: 400, speechEndedAtMs: 900 }
    })
  })

  it('never delivers what was recognised while closed', () => {
    const tracker = new UtteranceTracker()
    const heardWhileGated = [final('the assistant said this'), interim('and this')]
    tracker.consumeAll(heardWhileGated)
    expect(tracker.observe(heardWhileGated, 0)).toEqual({ started: false, partial: null })
    expect(
      tracker.observe([final('the assistant said this'), interim('and this yes')], 10)
    ).toEqual({
      started: true,
      partial: 'yes'
    })
  })
})

describe('words already delivered (review MIN-18)', () => {
  it('an interim delivery the recogniser finalises shorter never eats the next words', () => {
    const tracker = new UtteranceTracker()
    tracker.observe([interim('stop it now')], 0)
    expect(tracker.decide(1_200)).toMatchObject({ kind: 'utterance', text: 'stop it now' })
    tracker.observe([final('stop'), interim('go on')], 1_500)
    tracker.observe([final('stop'), final('go on')], 1_700)
    expect(tracker.decide(2_600)).toMatchObject({ kind: 'utterance', text: 'go on' })
  })
})
