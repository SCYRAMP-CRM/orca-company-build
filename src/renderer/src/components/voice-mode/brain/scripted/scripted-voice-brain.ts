// Test-only brain: with the session test flag AND a script in sessionStorage it replaces whichever
// layer is chosen, so end-to-end voice tests get reproducible replies with no provider traffic.
//   sessionStorage['orca.voiceMode.testBrainScript'] = JSON.stringify({
//     replies: [{ match: 'purple giraffe', text: 'One, two, ...', firstTextMs: 300, chunkChars: 24, chunkMs: 60 }],
//     fallback: { text: 'Okay.' }
//   })
// It never acts on the chat. Turns are logged to window.__orcaVoiceTest.brainTurns().
import type { VoiceBrain, VoiceBrainEvent, VoiceLayerId } from '../../contracts'
import { VOICE_TEST_GLOBAL } from '../../speech/scripted/scripted-stt-engine'

export const SCRIPTED_BRAIN_KEY = 'orca.voiceMode.testBrainScript'

type ScriptedReply = {
  match?: string
  text: string
  firstTextMs?: number
  chunkChars?: number
  chunkMs?: number
}
type Script = { replies: ScriptedReply[]; fallback?: ScriptedReply }
export type ScriptedBrainTurn = {
  input: string
  startedAtMs: number
  reply: string
  aborted: boolean
  endedAtMs: number | null
}

const turns: ScriptedBrainTurn[] = []

export function scriptedBrainScript(): Script | null {
  try {
    const raw =
      typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(SCRIPTED_BRAIN_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      Array.isArray(Reflect.get(parsed, 'replies'))
    ) {
      return { replies: Reflect.get(parsed, 'replies'), fallback: Reflect.get(parsed, 'fallback') }
    }
  } catch {
    // An unreadable script means no scripted brain.
  }
  return null
}

function installHook(): void {
  if (typeof window === 'undefined') {
    return
  }
  const existing: unknown = Reflect.get(window, VOICE_TEST_GLOBAL)
  const hooks = { brainTurns: (): ScriptedBrainTurn[] => turns.map((turn) => ({ ...turn })) }
  Reflect.set(
    window,
    VOICE_TEST_GLOBAL,
    typeof existing === 'object' && existing !== null ? Object.assign(existing, hooks) : hooks
  )
}

function pick(script: Script, input: string): ScriptedReply {
  const found = script.replies.find(
    (reply) => !reply.match || new RegExp(reply.match, 'i').test(input)
  )
  return found ?? script.fallback ?? { text: 'Okay.' }
}

function wait(ms: number, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(false)
      return
    }
    const timer = setTimeout(() => resolve(true), ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        resolve(false)
      },
      { once: true }
    )
  })
}

export function createScriptedVoiceBrain(layer: VoiceLayerId, script: Script): VoiceBrain {
  installHook()
  return {
    id: layer,
    method: 'subscription',
    availability: async () => ({ ok: true }),
    open: async () => {},
    async *turn(input, deps): AsyncIterable<VoiceBrainEvent> {
      const text = input.kind === 'user' ? input.text : 'agent-event'
      const reply = pick(script, text)
      const log: ScriptedBrainTurn = {
        input: text,
        startedAtMs: performance.now(),
        reply: reply.text,
        aborted: false,
        endedAtMs: null
      }
      turns.push(log)
      const started = performance.now()
      if (!(await wait(reply.firstTextMs ?? 300, deps.signal))) {
        log.aborted = true
        return
      }
      const size = reply.chunkChars ?? 24
      for (let at = 0; at < reply.text.length; at += size) {
        if (at > 0 && !(await wait(reply.chunkMs ?? 60, deps.signal))) {
          log.aborted = true
          return
        }
        yield { type: 'text', delta: reply.text.slice(at, at + size) }
      }
      log.endedAtMs = performance.now()
      yield { type: 'done', firstTextMs: Math.round(performance.now() - started) }
    },
    noteSpoken: () => {},
    close: async () => {}
  }
}
