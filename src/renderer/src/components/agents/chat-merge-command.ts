const counts: ReadonlyMap<string, number> = new Map(
  ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'].map(
    (name, i) => [name, i]
  )
)
const reduction =
  /^(?:please +)?\/?(?:merge|reduce|consolidate)(?: +(.{1,135}?))? +(?:to|into|down to) +(\d{1,6}|one|two|three|four|five|six|seven|eight|nine|ten|zero)(?: +(?:(lead|home) +)?(instances?|chats?|leads?))?[.!]?$/i

/** A full command only opens a review. The current chat's group always comes from the host. */
export function parseChatReduction(text: string, scope?: { floorName?: string }): number | null {
  const found = reduction.exec(text.trim())
  if (!found) {
    return null
  }
  if (found[1] && !found[4] && !/\b(?:leads?|chats?|instances?|home)$/i.test(found[1])) {
    return null
  }
  if (scope) {
    const raw = found[1]?.trim().toLowerCase() ?? ''
    const name = raw
      .replace(/^(?:(?:all|my|these|the) +)*/, '')
      .replace(/(?:^| +)(?:chats?|instances?|leads?)$/, '')
      .trim()
    const isFloor = scope.floorName !== undefined
    const suffix = (found[3] ?? found[4] ?? '').toLowerCase()
    if ((suffix === 'home' && isFloor) || (suffix.startsWith('lead') && !isFloor)) {
      return null
    }
    if (name === 'home' && isFloor) {
      return null
    }
    if ((name === 'lead' || /^(?:all |these |my |the )?leads?$/i.test(raw)) && !isFloor) {
      return null
    }
    if (
      name &&
      name !== 'home' &&
      name !== 'lead' &&
      name !== scope.floorName?.trim().toLowerCase()
    ) {
      return null
    }
  }
  const word = found[2]!.toLowerCase()
  return counts.get(word) ?? Number(word)
}

export function parseChatTarget(text: string): string | null {
  return (
    /^(?:please +)?\/?merge +this +chat +into +([^\r\n]{1,120}?) +(?:and|&) +quit[.!]?$/i
      .exec(text.trim())?.[1]
      ?.trim() || null
  )
}
export function isChatMergeCommand(text: string): boolean {
  return parseChatReduction(text) !== null || parseChatTarget(text) !== null
}
