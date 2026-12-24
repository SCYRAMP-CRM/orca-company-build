// The real execution boundary: puts an instance's policy into the bot home its chats run in. Instructions and context go in
// a marked block of SOUL.md (the owner's own SOUL.md text outside the markers is never touched); skills become the home's own
// skill files; tools are written to the home's tool list the way a template's ticked tools are (no credentials: the person
// signs in themselves); memory off turns the nightly tidy-up off; the host owner's tool list is never turned on.
// Everything is injected, so tests run it on a temporary folder with no provider, schedule or account.
import { join } from 'node:path'
import type { AgentsPorts, AgentBotLite } from './agents-ports'
import { AGENTS_BLOCK_BEGIN, AGENTS_BLOCK_END, type AgentPolicy } from './agents-policy'

export type HomeBoundaryDeps = {
  homeOf: (bot: AgentBotLite) => string
  fs: {
    readText(path: string): Promise<string | null>
    writeText(path: string, text: string): Promise<boolean>
    makeDirectory(path: string): Promise<void>
    removeTree(path: string): Promise<void>
  }
  /** Replaces the home's tool servers by a function of the current ones. */
  changeTools: (
    home: string,
    change: (servers: { name: string; url?: string }[]) => { name: string; url?: string }[]
  ) => Promise<void>
  /** Bot settings this boundary may change. */
  settings: {
    isHostMcpOn: (botId: string) => boolean
    turnHostMcpOff: (botId: string) => Promise<void>
    setTidyUp: (botId: string, on: boolean) => Promise<void>
    endFirstRun: (botId: string) => Promise<void>
  }
}

const MANIFEST = join('.orca-agents', 'applied.json')
type Manifest = { skills: string[]; tools: string[] }

/** SOUL.md with Orca's block replaced (or added at the end); the text around it is kept as it was. */
export function soulWithBlock(current: string, block: string): string {
  const start = current.indexOf(AGENTS_BLOCK_BEGIN)
  const end = current.indexOf(AGENTS_BLOCK_END)
  if (start !== -1 && end > start) {
    return `${current.slice(0, start)}${block}${current.slice(end + AGENTS_BLOCK_END.length)}`
  }
  return `${current.replace(/\s+$/, '')}${current.trim() ? '\n\n' : ''}${block}\n`
}

export function homeExecutionBoundary(deps: HomeBoundaryDeps): AgentsPorts['execution'] {
  return {
    apply: async ({ bot, policy }: { bot: AgentBotLite; policy: AgentPolicy }) => {
      const home = deps.homeOf(bot)
      const { fs } = deps
      await fs.makeDirectory(home)
      const soulPath = join(home, 'SOUL.md')
      const soul = (await fs.readText(soulPath)) ?? ''
      const nextSoul = soulWithBlock(soul, policy.instructionsBlock)
      if (nextSoul !== soul) {
        await fs.writeText(soulPath, nextSoul)
      }
      let previous: Manifest = { skills: [], tools: [] }
      try {
        previous = JSON.parse((await fs.readText(join(home, MANIFEST))) ?? 'null') ?? previous
      } catch {
        previous = { skills: [], tools: [] }
      }
      for (const skill of policy.skills) {
        const target = join(home, 'skills', skill.id, 'SKILL.md')
        await fs.makeDirectory(join(home, 'skills', skill.id))
        if ((await fs.readText(target)) !== skill.text) {
          await fs.writeText(target, skill.text)
        }
      }
      const keepSkills = new Set(policy.skills.map((skill) => skill.id))
      for (const id of previous.skills ?? []) {
        if (!keepSkills.has(id)) {
          await fs.removeTree(join(home, 'skills', id))
        }
      }
      const managedBefore = new Set(previous.tools ?? [])
      const names = policy.tools.map((tool) => tool.name)
      await deps.changeTools(home, (servers) => [
        ...servers.filter(
          (server) => !managedBefore.has(server.name) && !names.includes(server.name)
        ),
        ...policy.tools.map((tool) => ({ name: tool.name, url: tool.url }))
      ])
      if (deps.settings.isHostMcpOn(bot.id)) {
        await deps.settings.turnHostMcpOff(bot.id)
      }
      if (policy.memory === 'none') {
        await deps.settings.setTidyUp(bot.id, false)
      }
      await deps.settings.endFirstRun(bot.id)
      await fs.makeDirectory(join(home, '.orca-agents'))
      await fs.writeText(
        join(home, MANIFEST),
        JSON.stringify({ skills: [...keepSkills], tools: names }, null, 2)
      )
    }
  }
}
