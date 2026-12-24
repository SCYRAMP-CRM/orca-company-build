// What a comment carries besides its text: images and picked skills, and reading them back.

/** Files besides images on one comment, as `bot reply --file` takes. */
export const BOT_ITEM_COMMENT_FILE_MAX_COUNT = 10

/** An image on a comment: a committed chat attachment on the bot's host, named and sized there. */
export type BotItemCommentImage = { path: string; name: string; bytes: number }

/** A `commented` event's images, dropping any entry a newer or damaged record shaped otherwise. */
export function botItemCommentImages(data: Record<string, unknown>): BotItemCommentImage[] {
  return Array.isArray(data.images)
    ? data.images.flatMap((image: unknown) =>
        typeof image === 'object' &&
        image !== null &&
        'path' in image &&
        typeof image.path === 'string' &&
        'name' in image &&
        typeof image.name === 'string' &&
        'bytes' in image &&
        typeof image.bytes === 'number'
          ? [{ path: image.path, name: image.name, bytes: image.bytes }]
          : []
      )
    : []
}

/** A skill the owner picked in a comment, by the file on the bot's host its agent loads it from. */
export type BotItemCommentSkill = { name: string; path: string }

export function botItemCommentSkills(data: Record<string, unknown>): BotItemCommentSkill[] {
  return Array.isArray(data.skills)
    ? data.skills.flatMap((skill: unknown) =>
        typeof skill === 'object' &&
        skill !== null &&
        'name' in skill &&
        typeof skill.name === 'string' &&
        'path' in skill &&
        typeof skill.path === 'string'
          ? [{ name: skill.name, path: skill.path }]
          : []
      )
    : []
}
