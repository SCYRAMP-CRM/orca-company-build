import type { Bot } from '../bot-types'
import type { ExecutionHostId } from '../execution-host/execution-host'

export type FleetBot = Pick<Bot, 'id' | 'name' | 'paused' | 'chatSessionId'> & {
  hostId: ExecutionHostId
}
export type FleetBotRef = Pick<FleetBot, 'hostId' | 'id'>

export type FleetTransferResolution =
  | { kind: 'target'; bot: FleetBot }
  | { kind: 'same'; bot: FleetBot }
  | { kind: 'missing'; name: string }
  | { kind: 'ambiguous'; name: string; matches: readonly FleetBot[] }
  | { kind: 'unavailable'; bot: FleetBot }

export function sameFleetBot(a: FleetBotRef | null, b: FleetBotRef | null): boolean {
  return a !== null && b !== null && a.hostId === b.hostId && a.id === b.id
}

function normalizedName(name: string): string {
  return name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase()
}

/** A whole spoken command, never a phrase embedded in a chat transcript or another request. */
export function spokenFleetTransferName(speech: string): string | null {
  const words = speech
    .trim()
    .replace(/[.!?]+$/u, '')
    .trim()
  const match =
    /^(?:transfer me to|switch (?:me )?to|let me (?:speak|talk) to|connect me (?:to|with)|back to|go back to)\s+(.+)$/iu.exec(
      words
    )
  return match?.[1]?.trim() || null
}

/** A saved lead ID wins over its display name; an unsaved Lead Bot is discovered by exact name. */
export function discoverLeadBot(
  bots: readonly FleetBot[],
  saved: FleetBotRef | null
): FleetBot | null {
  const byId = saved ? bots.find((bot) => sameFleetBot(bot, saved)) : null
  if (byId) {
    return byId
  }
  const named = bots.filter((bot) => normalizedName(bot.name) === 'lead bot')
  return named.length === 1 ? named[0] : null
}

export function resolveFleetTransfer(
  name: string,
  bots: readonly FleetBot[],
  current: FleetBotRef | null,
  lead: FleetBotRef | null
): FleetTransferResolution {
  const wanted = normalizedName(name)
  const leadBot = wanted === 'lead bot' && lead ? bots.find((bot) => sameFleetBot(bot, lead)) : null
  const matches = leadBot ? [leadBot] : bots.filter((bot) => normalizedName(bot.name) === wanted)
  if (matches.length === 0) {
    return { kind: 'missing', name }
  }
  if (matches.length > 1) {
    return { kind: 'ambiguous', name, matches }
  }
  const bot = matches[0]
  if (bot.paused) {
    return { kind: 'unavailable', bot }
  }
  if (sameFleetBot(bot, current)) {
    return { kind: 'same', bot }
  }
  return { kind: 'target', bot }
}
