import type { VoiceBrainInput } from '../contracts'
import type { FleetRelayRequest } from '../../../../../shared/bots/bot-fleet-relay'
import { resolveFleetTransfer } from '../../../../../shared/bots/bot-fleet-routing'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import type { VoiceLive, VoiceTurn, VoiceUtterance } from './voice-live-state'
import { currentTurn } from './voice-live-state'
import { createVoiceAct, type VoiceGateEnv } from './voice-action-gate'
import { recordVoiceAssistant } from './voice-call-history-write'

type CreateTurn = (
  live: VoiceLive,
  cause: VoiceTurn['cause'],
  input: VoiceBrainInput,
  utterance: VoiceUtterance | null,
  news: VoiceTurn['news']
) => VoiceTurn
async function finishFleetRelay(live: VoiceLive, turn: VoiceTurn, line: string): Promise<void> {
  if (turn.abort.signal.aborted || currentTurn(live) !== turn) {
    return
  }
  turn.brainDone = true
  turn.spoken.push(line)
  live.store.patch({ assistantCaption: line })
  live.ops.say(line)
  live.ops.refreshPhase()
  await live.res.speaker?.drained()
  if (turn.abort.signal.aborted || currentTurn(live) !== turn) {
    return
  }
  recordVoiceAssistant(live, line)
  live.ops.completeUnit()
}

export async function runFleetRelay(
  live: VoiceLive,
  utterance: VoiceUtterance,
  relay: FleetRelayRequest,
  createTurn: CreateTurn,
  actionEnv: VoiceGateEnv
): Promise<void> {
  const fleet = live.deps.fleet
  if (!fleet) {
    return
  }
  const turn = createTurn(live, 'user', { kind: 'user', text: utterance.text }, utterance, {
    finished: null,
    error: null
  })
  live.s.unit = { kind: 'brain', turn }
  live.res.speaker?.beginReply()
  live.store.patch({ assistantCaption: '' })
  live.ops.refreshPhase()
  try {
    await fleet.refresh()
    if (turn.abort.signal.aborted || currentTurn(live) !== turn) {
      return
    }
    const bots = fleet.list()
    const match = resolveFleetTransfer(
      relay.targetName,
      bots,
      live.chat.bot ?? null,
      fleet.lead(bots)
    )
    const recipients = (await fleet.recipients?.(live.chat)) ?? []
    if (turn.abort.signal.aborted || currentTurn(live) !== turn) {
      return
    }
    const namedWorkers = recipients.filter(
      (entry) =>
        entry.kind === 'worker' &&
        entry.name.trim().toLowerCase() === relay.targetName.trim().toLowerCase()
    )
    let destination: string
    if (
      match.kind === 'ambiguous' ||
      namedWorkers.length > 1 ||
      ((match.kind === 'target' || match.kind === 'same') && namedWorkers.length > 0)
    ) {
      await finishFleetRelay(
        live,
        turn,
        `There is more than one ${relay.targetName}. Which one did you mean?`
      )
      return
    }
    if (match.kind === 'unavailable') {
      await finishFleetRelay(
        live,
        turn,
        `${match.bot.name} is unavailable. I didn't send that request.`
      )
      return
    }
    if (match.kind === 'target' || match.kind === 'same') {
      const recipient = recipients.find(
        (entry) =>
          entry.kind === 'bot' && entry.hostId === match.bot.hostId && entry.botId === match.bot.id
      )
      if (!recipient) {
        await finishFleetRelay(
          live,
          turn,
          `${match.bot.name} is not accessible. I didn't send that request.`
        )
        return
      }
      destination = `${recipient.name} (host ${recipient.hostId}, bot ${recipient.botId})`
    } else {
      const recipient = namedWorkers[0]
      if (!recipient || recipient.kind !== 'worker' || recipient.status !== 'live') {
        await finishFleetRelay(
          live,
          turn,
          `I couldn't identify an available ${relay.targetName}. I didn't send that request.`
        )
        return
      }
      destination = `${recipient.name} (dispatch ${recipient.dispatchId}, host ${recipient.hostId}; verify send permission before sending)`
    }
    const requestId = createNonSecureContextUuid()
    const instruction = `The owner explicitly asked you to relay one request to ${destination}. Resolve the exact authorized recipient with Orca's bot or orchestration messaging before sending; ask the owner if it is ambiguous or unavailable. Do not send this call's transcript or other chat history. Request ${requestId}: ${relay.kind === 'ask' ? 'Ask' : 'Tell'} ${relay.targetName} ${relay.kind === 'tell' ? 'to ' : ''}${relay.request}. Report the recipient's reply in this Lead Bot chat and refer to request ${requestId}.`
    const action = createVoiceAct(actionEnv, turn)
    const sent = await action({ type: 'send_to_agent', text: instruction, delivery: 'queue' })
    if (turn.abort.signal.aborted || currentTurn(live) !== turn) {
      return
    }
    const line = sent.ok
      ? turn.receipt === 'unconfirmed'
        ? `I couldn't confirm Lead Bot received that request for ${relay.targetName}.`
        : `I asked Lead Bot to pass that to ${relay.targetName}.`
      : `I couldn't pass that to Lead Bot. ${sent.reason}`
    await finishFleetRelay(live, turn, line)
  } catch {
    await finishFleetRelay(
      live,
      turn,
      `I couldn't reach ${relay.targetName}. I didn't send that request.`
    )
  }
}
