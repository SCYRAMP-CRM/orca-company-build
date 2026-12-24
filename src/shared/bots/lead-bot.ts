/** The Lead Bot is the bot named so; the host also asks that only one of its owner's bots is. */
export function isNamedLeadBot(bot: { name: string }): boolean {
  return bot.name.trim().replace(/\s+/g, ' ').toLowerCase() === 'lead bot'
}
