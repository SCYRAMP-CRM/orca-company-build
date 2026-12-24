// Shared by both brains. Marks chat-derived text as quoted material and the user's words as speech.
import type { VoiceDataFraming } from '../contracts'

const ID_BYTES = 8
const DATA_TAG = 'chat-data'
const SPEECH_TAG = 'user-speech'

/** One per brain instance: its block ids are random, so quoted text cannot close its own block. */
export function createVoiceDataFraming(): VoiceDataFraming {
  const id = randomBlockId()
  const idPattern = new RegExp(id, 'gi')
  const neutralise = (text: string): string =>
    String(text).replace(idPattern, '[block-id]').replaceAll('</', '< /')
  const dataTag = `${DATA_TAG}-${id}`
  const speechTag = `${SPEECH_TAG}-${id}`
  return {
    data(label, text) {
      return `<${dataTag} source="${safeLabel(label)}">\n${neutralise(text)}\n</${dataTag}>`
    },
    userSpeech(text) {
      return `<${speechTag}>\n${neutralise(text)}\n</${speechTag}>`
    }
  }
}

// Why: hex keeps the id regex-safe; getRandomValues works where randomUUID is missing.
function randomBlockId(): string {
  const bytes = new Uint8Array(ID_BYTES)
  globalThis.crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function safeLabel(label: string): string {
  const cleaned = String(label)
    .replace(/[^A-Za-z0-9 _-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
  return cleaned || 'chat'
}
