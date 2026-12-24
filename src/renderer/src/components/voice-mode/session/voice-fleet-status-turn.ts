import type { FleetStatusRequest } from '../../../../../shared/bots/bot-fleet-status'
import { spokenFleetStatusAnswer } from '../../../../../shared/bots/bot-fleet-status'
import { sameFleetBot } from '../../../../../shared/bots/bot-fleet-routing'
import type { VoiceLive } from './voice-live-state'
import { recordVoiceAssistant } from './voice-call-history-write'

/** One read-only answer from facts visible to the current Lead chat; never opens or sends to another agent. */
export async function runFleetStatusTurn(
  live: VoiceLive,
  request: FleetStatusRequest
): Promise<void> {
  const fleet = live.deps.fleet
  const origin = live.chat.bot ?? null
  const generation = live.s.statusGeneration
  if (!fleet?.status || !origin || !sameFleetBot(origin, fleet.lead(fleet.list()))) {
    return
  }
  try {
    const lines = await fleet.status(live.chat, request)
    if (
      live.ended ||
      live.s.statusGeneration !== generation ||
      !sameFleetBot(live.chat.bot ?? null, origin)
    ) {
      return
    }
    const text = spokenFleetStatusAnswer(request, lines)
    live.ops.speakLine(text, undefined, () => recordVoiceAssistant(live, text))
  } catch {
    if (
      !live.ended &&
      live.s.statusGeneration === generation &&
      sameFleetBot(live.chat.bot ?? null, origin)
    ) {
      live.ops.speakLine('Current agent status is unavailable.')
    }
  }
}
