import { VoiceFailure } from '../../voice-failure'
import type { OwnerReply, OwnerRequest } from './owner-worker'

// One isolated model worker per enrollment or session, with at most one clip in flight.
export class OwnerClient {
  private readonly worker = new Worker(new URL('./owner-worker.ts', import.meta.url), {
    type: 'module'
  })
  private pending: ((reply: OwnerReply) => void) | null = null
  private closed = false

  async ready(): Promise<void> {
    const reply = await this.receive(180000)
    if (reply.type !== 'ready') {
      throw new VoiceFailure('owner-unavailable')
    }
  }

  async enroll(pcm: Float32Array): Promise<number[]> {
    const reply = await this.submit({ pcm, profile: null })
    if (reply.type !== 'enrollment') {
      throw new VoiceFailure('owner-unavailable')
    }
    if (!reply.embedding) {
      throw new VoiceFailure('owner-enrollment-failed')
    }
    return reply.embedding
  }

  async recognize(pcm: Float32Array, profile: number[]): Promise<string | null> {
    const reply = await this.submit({ pcm, profile })
    if (reply.type !== 'result') {
      throw new VoiceFailure('owner-unavailable')
    }
    return reply.text
  }

  close(): void {
    this.closed = true
    this.worker.terminate()
    this.pending?.({ type: 'error' })
  }

  private submit(request: OwnerRequest): Promise<OwnerReply> {
    if (this.closed || this.pending) {
      throw new VoiceFailure('owner-unavailable')
    }
    this.worker.postMessage(request, [request.pcm.buffer])
    return this.receive(30000)
  }

  private receive(timeout: number): Promise<OwnerReply> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.close(), timeout)
      this.pending = (reply) => {
        clearTimeout(timer)
        this.pending = null
        resolve(reply)
      }
      this.worker.onmessage = ({ data }: MessageEvent<OwnerReply>) => this.pending?.(data)
      this.worker.onerror = this.worker.onmessageerror = () => this.close()
    })
  }
}
