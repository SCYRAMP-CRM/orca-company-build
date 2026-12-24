export type FleetStatusRequest = { kind: 'all' } | { kind: 'named'; name: string }
export type FleetStatusLine = { name: string; summary: string }

/** Status is read-only and only whole, explicit user questions qualify. */
export function spokenFleetStatusRequest(speech: string): FleetStatusRequest | null {
  const words = speech
    .trim()
    .replace(/[.!?]+$/u, '')
    .trim()
  if (
    /^(?:what (?:is|are) (?:everyone|all (?:my |the )?(?:bots|agents|workers)) (?:doing|working on)|(?:give me|what(?:'s| is)) (?:the )?status (?:of|on) (?:everyone|all (?:my |the )?(?:bots|agents|workers)))$/iu.test(
      words
    )
  ) {
    return { kind: 'all' }
  }
  const named =
    /^(?:what (?:is|has) (.+?) (?:doing|working on)|what(?:'s| is) (.+?) (?:doing|working on)|(?:give me|what(?:'s| is)) (?:the )?status (?:of|on) (.+))$/iu.exec(
      words
    )
  const name = (named?.[1] ?? named?.[2] ?? named?.[3])?.trim()
  return name ? { kind: 'named', name } : null
}

export function spokenFleetStatusLines(lines: readonly FleetStatusLine[]): string {
  if (lines.length === 0) {
    return 'I cannot see any active agents right now.'
  }
  return lines
    .map(({ name, summary }) => {
      const cleanName = name.replace(/\s+/g, ' ').trim().slice(0, 80)
      const cleanSummary = summary
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 140)
        .replace(/[.!?]+$/u, '')
      return `${cleanName}: ${cleanSummary || 'No current status available'}.`
    })
    .join(' ')
}

export function spokenFleetStatusAnswer(
  request: FleetStatusRequest,
  lines: readonly FleetStatusLine[]
): string {
  if (request.kind === 'all') {
    return spokenFleetStatusLines(lines)
  }
  const name = request.name.trim().slice(0, 80)
  const unavailable = lines.some((line) => line.name === 'Agent status')
  if (unavailable) {
    return 'Current agent status is unavailable or incomplete.'
  }
  const matches = lines.filter((line) => line.name.toLowerCase().includes(name.toLowerCase()))
  if (matches.length === 0) {
    return `I couldn't find current status for ${name}.`
  }
  if (matches.length > 1) {
    return `More than one agent matches ${name}. Which one did you mean?`
  }
  return spokenFleetStatusLines(matches)
}
