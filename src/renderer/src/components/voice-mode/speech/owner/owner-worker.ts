import { loadOwnerModels } from './owner-models'
import { enrollVoice, verifiedTranscript } from './owner-policy'

export type OwnerRequest = { pcm: Float32Array; profile: number[] | null }
export type OwnerReply =
  | { type: 'ready' }
  | { type: 'error' }
  | { type: 'enrollment'; embedding: number[] | null }
  | { type: 'result'; text: string | null }

const send = (message: OwnerReply): void => self.postMessage(message)
const fail = (): void => send({ type: 'error' })

void loadOwnerModels()
  .then((models) => {
    self.onmessage = ({ data: { pcm, profile } }: MessageEvent<OwnerRequest>) => {
      const run = async (): Promise<void> => {
        if (profile === null) {
          send({ type: 'enrollment', embedding: await enrollVoice(models, pcm) })
        } else {
          send({ type: 'result', text: await verifiedTranscript(models, pcm, profile) })
        }
      }
      void run()
        .catch(fail)
        .finally(() => pcm.fill(0))
    }
    send({ type: 'ready' })
  })
  .catch(fail)
