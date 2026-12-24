import { describe, expect, it } from 'vitest'
import { redactVoiceText } from './voice-redaction'
import { createVoiceChangeLog, VOICE_CHANGES_MAX_CHARS } from './voice-change-log'

describe('redaction (shared brief 3.5)', () => {
  it('replaces pairing links, keys, tokens and long runs', () => {
    const text = [
      'pair with orca://pair?code=abc123 now',
      'open https://host/#pairing=xyz',
      'key sk-ant-api03-abcdefghijklmnopqrstuv and sk-proj1234567890abcdefgh',
      'token dcap_9f8e7d6c',
      `hash ${'a1'.repeat(25)}`,
      `blob ${'QmFzZTY0'.repeat(6)}`
    ].join('\n')
    const redacted = redactVoiceText(text)
    expect(redacted).not.toMatch(/orca:\/\/pair|#pairing=|sk-ant-|sk-proj|dcap_|a1a1a1|QmFzZTY0/)
    expect(redacted.match(/\[redacted\]/g)).toHaveLength(7)
  })

  it('keeps long plain words and slash paths of names', () => {
    const text =
      'src/renderer/src/components/voice-mode/session structured-agent-session-message-projection'
    expect(redactVoiceText(text)).toBe(text)
  })
})

describe('change log', () => {
  it('returns the lines after `since`, oldest first, and null when it cannot be complete', () => {
    const log = createVoiceChangeLog()
    log.add('User: hello')
    const since = log.revision()
    log.add('Agent used Bash')
    log.add('Agent replied: done')
    expect(log.changes(since)).toBe('Agent used Bash\nAgent replied: done')
    expect(log.changes(log.revision())).toBe('')
    expect(log.changes(undefined)).toBeNull()
    expect(log.changes(log.revision() + 1)).toBeNull()
  })

  it('is null, never shortened, when the lines since exceed the limit', () => {
    const log = createVoiceChangeLog()
    const since = log.revision()
    const line = 'x'.repeat(300)
    for (let index = 0; index < Math.ceil(VOICE_CHANGES_MAX_CHARS / 300) + 1; index++) {
      log.add(line)
    }
    expect(log.changes(since)).toBeNull()
    expect(log.changes(log.revision() - 1)).toBe(line)
  })

  it('is null for a revision older than the log, and after a reset', () => {
    const log = createVoiceChangeLog()
    for (let index = 0; index < 205; index++) {
      log.add(`line ${index}`)
    }
    expect(log.changes(1)).toBeNull()
    const recent = log.revision() - 2
    expect(log.changes(recent)).toBe('line 203\nline 204')
    log.reset()
    expect(log.changes(recent)).toBeNull()
    expect(log.changes(log.revision())).toBe('')
  })
})
