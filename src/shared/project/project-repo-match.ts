/** A repo's project is the one named after the repo, or one that lists it as a source repo. */
export function floorMatchesRepo(
  floor: { id: string; sourceRepoIds?: readonly string[] },
  repoId: string
): boolean {
  return floor.id === repoId || (floor.sourceRepoIds?.includes(repoId) ?? false)
}
