import {
  resolveFleetTransfer,
  sameFleetBot,
  type FleetBotRef
} from '../../../../../shared/bots/bot-fleet-routing'
import type { VoiceChatRef } from '../contracts'
import type { VoiceLive, VoiceUtterance } from './voice-live-state'
import { syncLayerCheck } from './voice-layer-checks'
import { voiceTurnContext } from './voice-turn-context'
import { watchBridge } from './voice-live-watchers'
import { recordVoiceTransfer } from './voice-call-history-write'
import { continuationKind } from './voice-replay'
import { discardListenRequest } from './voice-listen-done'
import { VOICE_LINES } from './voice-spoken-lines'

/** Only committed speech may act; a continuation after a transfer never revives the old reply. */
export function acceptFinalFleetUtterance(live: VoiceLive, utterance: VoiceUtterance): boolean {
  if (utterance.final !== true) {
    return false
  }
  if (!live.s.afterTransferNoReplay) {
    return true
  }
  if (continuationKind(utterance.text)) {
    live.ops.speakLine(VOICE_LINES.noPreviousReply)
    return false
  }
  live.s.afterTransferNoReplay = false
  return true
}

type SwitchResult = { ok: true } | { ok: false; reason: string }

function result(live: VoiceLive, generation: number, reason: string): SwitchResult {
  if (!live.ended && live.s.fleetGeneration === generation) {
    live.res.brainReady = true
    live.store.patch({ hint: null })
    live.ops.speakLine(reason)
    live.ops.dispatch()
  }
  return { ok: false, reason }
}

/** A destination is prepared beside the current one; only a ready bridge and brain replace it. */
export async function switchVoiceBot(
  live: VoiceLive,
  requested: FleetBotRef | string
): Promise<SwitchResult> {
  const fleet = live.deps.fleet
  if (!fleet || live.ended) {
    return { ok: false, reason: 'Bot switching is unavailable.' }
  }
  const generation = ++live.s.fleetGeneration
  live.s.statusGeneration += 1
  live.res.brainReady = false
  live.s.pending = null
  live.s.held = null
  live.s.queue = { finished: null, error: null, request: null }
  live.s.owedRetry = null
  if (live.s.unit) {
    live.ops.cutUnit({ kind: 'button' })
  }
  live.res.speaker?.cancel()
  live.store.patch({ hint: 'getting-ready', assistantCaption: '' })
  let ref: FleetBotRef
  let name: string
  try {
    await fleet.refresh()
    if (typeof requested === 'string') {
      const bots = fleet.list()
      const resolved = resolveFleetTransfer(
        requested,
        bots,
        live.chat.bot ?? null,
        fleet.lead(bots)
      )
      if (resolved.kind === 'missing') {
        return result(live, generation, `I couldn't find ${requested}. Which bot did you mean?`)
      }
      if (resolved.kind === 'ambiguous') {
        return result(
          live,
          generation,
          `There is more than one ${requested}. Choose one in the bot list.`
        )
      }
      if (resolved.kind === 'unavailable') {
        return result(
          live,
          generation,
          `${resolved.bot.name} is unavailable. The call is still here.`
        )
      }
      if (resolved.kind === 'same') {
        return result(live, generation, `You're already speaking with ${resolved.bot.name}.`)
      }
      ref = resolved.bot
      name = resolved.bot.name
    } else {
      const found = fleet.list().find((bot) => sameFleetBot(bot, requested))
      if (!found) {
        return result(live, generation, 'That bot is no longer available. The call is still here.')
      }
      if (found.paused) {
        return result(live, generation, `${found.name} is unavailable. The call is still here.`)
      }
      if (sameFleetBot(found, live.chat.bot ?? null)) {
        return result(live, generation, `You're already speaking with ${found.name}.`)
      }
      ref = found
      name = found.name
    }
    const chat = await fleet.open(ref)
    if (!chat) {
      return result(live, generation, `${name} is unavailable. The call is still here.`)
    }
    if (live.ended || generation !== live.s.fleetGeneration) {
      return { ok: false, reason: 'Superseded.' }
    }
    const check = syncLayerCheck(live.s.settings, chat)
    if (check) {
      return result(live, generation, 'Voice settings need attention before switching bots.')
    }
    return await prepareDestination(live, chat, name, generation)
  } catch {
    return result(live, generation, 'That bot could not be reached. The call is still here.')
  }
}

async function prepareDestination(
  live: VoiceLive,
  chat: VoiceChatRef,
  name: string,
  generation: number
): Promise<SwitchResult> {
  const layer = live.s.settings.layer
  if (!layer) {
    return result(live, generation, 'Voice settings need attention before switching bots.')
  }
  const bridge = live.deps.createBridge(chat, live.deps.clock)
  let brain: Awaited<ReturnType<typeof live.deps.brains.create>> | null = null
  try {
    bridge.open()
    if (bridge.isGone()) {
      return result(live, generation, `${name} is unavailable. The call is still here.`)
    }
    brain = await live.deps.brains.create(layer, { purpose: 'session' })
    const available = await brain.availability(chat)
    if (!available.ok) {
      return result(live, generation, `Voice cannot reach ${name}. The call is still here.`)
    }
    const pendingLive = { ...live, chat, res: { ...live.res, bridge } }
    await brain.open(chat, {
      context: (options) => Promise.resolve(voiceTurnContext(pendingLive, null, options))
    })
    if (live.ended || generation !== live.s.fleetGeneration) {
      return { ok: false, reason: 'Superseded.' }
    }
    const oldBrain = live.res.brain
    const oldBridge = live.res.bridge
    const from = live.chat.bot ?? null
    discardListenRequest(live)
    live.chat = chat
    live.resumedFromHistory = false
    live.res.bridge = bridge
    live.res.brain = brain
    live.res.brainReady = true
    live.res.brainLayer = layer
    live.ledger.clear()
    live.s.lastReadout = null
    live.s.queue = { finished: null, error: null, request: null }
    live.store.patch({
      chat,
      chatTitle: name,
      agentWork: bridge.agentWork(),
      hint: null,
      notice: null,
      assistantCaption: ''
    })
    live.res.disposers.push(...watchBridge(live))
    oldBridge?.dispose()
    void oldBrain?.close().catch(() => {})
    live.ops.clearPlaybackResume()
    live.s.afterTransferNoReplay = true
    recordVoiceTransfer(live, from, name)
    live.ops.speakLine(`You're now speaking with ${name}.`)
    live.ops.dispatch()
    brain = null
    return { ok: true }
  } catch {
    return result(live, generation, `Voice could not connect to ${name}. The call is still here.`)
  } finally {
    if (brain) {
      void brain.close().catch(() => {})
    }
    if (live.res.bridge !== bridge) {
      bridge.dispose()
    }
  }
}
