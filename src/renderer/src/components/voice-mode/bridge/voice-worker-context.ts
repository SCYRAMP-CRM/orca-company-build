import type { VoiceBridgeSources } from './voice-bridge-ports'
import { VoiceFailure } from '../voice-failure'
import { summarizeSessionWorkers } from './voice-fleet-status'

export function createVoiceWorkerContext(args: {
  sources: Pick<VoiceBridgeSources, 'readWorkers'>
  revision: () => number
  active: () => boolean
}) {
  let generation = 0
  let revision = -1
  let readAt = 0
  let text: string | null = null
  let inFlight: { revision: number; promise: Promise<void> } | null = null
  const reset = (): void => {
    generation += 1
    revision = -1
    text = null
    inFlight = null
  }
  const refresh = async (): Promise<void> => {
    if (!args.active()) {
      throw new VoiceFailure('chat-unavailable')
    }
    const current = args.revision()
    if (revision === current && Date.now() - readAt < 3_000) {
      return
    }
    if (inFlight?.revision !== current) {
      const request = ++generation
      const promise = args.sources.readWorkers().then(
        (result) => {
          if (request !== generation || !args.active()) {
            return
          }
          const lines = summarizeSessionWorkers(result.workers, { kind: 'all' })
          text = lines.length
            ? lines
                .map((line) => `${line.name}: ${line.summary}`)
                .join('\n')
                .slice(0, 1_400)
            : 'No active delegated workers are reported for this chat.'
          revision = current
          readAt = Date.now()
        },
        () => {
          if (request !== generation || !args.active()) {
            return
          }
          text = 'Delegated worker status is unavailable.'
          revision = current
          readAt = Date.now()
        }
      )
      inFlight = { revision: current, promise }
      void promise.then(() => {
        if (inFlight?.promise === promise) {
          inFlight = null
        }
      })
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      inFlight.promise,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 250)
      })
    ]).finally(() => clearTimeout(timer))
  }
  return {
    refresh,
    reset,
    text: (): string => text ?? 'Delegated worker status has not been confirmed yet.'
  }
}
