export type FloorIdInput = { floorId?: string | null; projectId?: string | null }

/** The id when only one spelling is given or both agree; null when neither is; throws when they differ. */
export function resolveFloorId(input: FloorIdInput): string | null {
  const floorId = input.floorId?.trim() || null
  const projectId = input.projectId?.trim() || null
  if (floorId && projectId && floorId !== projectId) {
    throw new Error('floorId and projectId name different floors')
  }
  return floorId ?? projectId
}

export function requireFloorId(input: FloorIdInput): string {
  const id = resolveFloorId(input)
  if (!id) {
    throw new Error('Missing floor id')
  }
  return id
}

/** Fills both spellings from either, so a reader of the old or the new key finds the id. */
export function withBothFloorIdKeys<T extends FloorIdInput>(
  input: T
): T & { floorId: string; projectId: string } {
  const id = requireFloorId(input)
  return { ...input, floorId: id, projectId: id }
}
