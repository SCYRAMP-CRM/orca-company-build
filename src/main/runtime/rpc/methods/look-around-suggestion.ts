import { suggest, type SuggestInput } from '../../../bots/bot-look-around-state'
import type { BotLookAroundStore } from '../../../bots/bot-look-around-store'
import { InvalidArgumentError } from '../core'

export function submitLookAroundSuggestion(
  store: Pick<BotLookAroundStore, 'update'>,
  botId: string,
  sessionId: string,
  input: SuggestInput
) {
  const outcome = store.update(botId, (state) => {
    const next = suggest(state, sessionId, input, Date.now())
    return { state: next.state, result: next.outcome }
  })
  if (!outcome.ok) {
    throw new InvalidArgumentError(outcome.refusal)
  }
  return { suggestion: { id: outcome.suggestion.id, title: outcome.suggestion.title } }
}
