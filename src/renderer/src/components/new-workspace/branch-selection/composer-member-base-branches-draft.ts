/** Ephemeral per-project member base branch overrides chosen in the New Workspace composer. */
const overridesByFloorId = new Map<string, Record<string, string>>()
const listeners = new Set<() => void>()

function emitChange(): void {
  for (const listener of listeners) {
    listener()
  }
}

export function subscribeComposerMemberBaseBranches(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const EMPTY_OVERRIDES: Readonly<Record<string, string>> = Object.freeze({})

export function getComposerMemberBaseBranchesSnapshot(
  floorId: string | null | undefined
): Readonly<Record<string, string>> {
  if (!floorId) {
    return EMPTY_OVERRIDES
  }
  return overridesByFloorId.get(floorId) ?? EMPTY_OVERRIDES
}

export function getComposerMemberBaseBranches(
  floorId: string | null | undefined
): Record<string, string> | undefined {
  if (!floorId) {
    return undefined
  }
  const entries = overridesByFloorId.get(floorId)
  if (!entries) {
    return undefined
  }
  const cleaned: Record<string, string> = {}
  for (const [memberId, value] of Object.entries(entries)) {
    const trimmed = value.trim()
    if (trimmed) {
      cleaned[memberId] = trimmed
    }
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined
}

export function setComposerMemberBaseBranch(
  floorId: string,
  memberId: string,
  value: string
): void {
  const existing = overridesByFloorId.get(floorId) ?? {}
  const next = { ...existing }
  const trimmed = value.trim()
  if (trimmed) {
    next[memberId] = trimmed
  } else {
    delete next[memberId]
  }
  if (Object.keys(next).length === 0) {
    overridesByFloorId.delete(floorId)
  } else {
    overridesByFloorId.set(floorId, next)
  }
  emitChange()
}

export function clearComposerMemberBaseBranches(floorId: string | null | undefined): void {
  if (floorId && overridesByFloorId.delete(floorId)) {
    emitChange()
  }
}

export function clearAllComposerMemberBaseBranches(): void {
  if (overridesByFloorId.size > 0) {
    overridesByFloorId.clear()
    emitChange()
  }
}
