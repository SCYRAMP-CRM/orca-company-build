// One AudioContext for what voice mode plays through the page (cues, the neural voice). It is
// created or resumed synchronously inside the click that starts a session, which is what lets it
// make sound later, and closed when its last user lets go.
let shared: AudioContext | null = null
let users = 0

export function acquirePlaybackContext(): AudioContext | null {
  if (typeof AudioContext === 'undefined') {
    return null
  }
  if (!shared || shared.state === 'closed') {
    shared = new AudioContext({ latencyHint: 'interactive' })
  }
  if (shared.state === 'suspended') {
    void shared.resume().catch(() => undefined)
  }
  users += 1
  return shared
}

export function releasePlaybackContext(context: AudioContext): void {
  if (context !== shared) {
    return
  }
  users = Math.max(0, users - 1)
  if (users === 0) {
    shared = null
    if (context.state !== 'closed') {
      void context.close().catch(() => undefined)
    }
  }
}
