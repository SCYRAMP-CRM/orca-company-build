export type FleetRelayRequest = {
  targetName: string
  request: string
  kind: 'tell' | 'ask'
}

/** A whole, explicit delegation request, distinct from read-only status and live transfer. */
export function spokenFleetRelayRequest(speech: string): FleetRelayRequest | null {
  const words = speech
    .trim()
    .replace(/[.!?]+$/u, '')
    .trim()
  const tell = /^tell\s+(.+?)\s+to\s+(.+)$/iu.exec(words)
  const ask = /^ask\s+(.+?)\s+(why|what|how|whether|if|about|to)\s+(.+)$/iu.exec(words)
  const targetName = (tell?.[1] ?? ask?.[1])?.trim()
  const request = tell?.[2]?.trim() ?? (ask ? `${ask[2]} ${ask[3]}`.trim() : '')
  if (
    !targetName ||
    !request ||
    /^(?:the |my )?(?:bot|agent|assistant|worker)$|^(?:it|you|them)$/iu.test(targetName) ||
    /^(?:ask|tell|transfer|switch|send|forward)\b/iu.test(request)
  ) {
    return null
  }
  return { kind: tell ? 'tell' : 'ask', targetName, request }
}
