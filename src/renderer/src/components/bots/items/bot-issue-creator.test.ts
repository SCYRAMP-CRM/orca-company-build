import { describe, expect, it } from 'vitest'
import {
  agentIssueCreator,
  agentIssueWaitsOnViewer,
  botItemCreator,
  botItemWaitsOnOwner,
  issueMakerLabel,
  issueWaitsLabel,
  shortPersonName
} from './bot-issue-creator'

const t = (_key: string, fallback: string, values: Record<string, unknown> = {}): string =>
  fallback.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(values[name]))

const owner = { botId: 'b1', name: 'Design Bot' }
const origin = {
  chatId: 'c1',
  instanceId: 'b1',
  instanceName: 'Design Bot',
  templateId: null,
  templateName: null,
  templateVersion: null
}

describe('who made an issue', () => {
  it('is the bot that holds it, or the bot that made it for another', () => {
    expect(botItemCreator({ owner, madeBy: null })).toEqual({
      kind: 'bot',
      botId: 'b1',
      botName: 'Design Bot'
    })
    expect(
      botItemCreator({ owner, madeBy: { botId: 'b2', name: 'Lead Bot', chatId: 'c2' } })
    ).toEqual({ kind: 'bot', botId: 'b2', botName: 'Lead Bot' })
  })

  it('tells another person apart from the viewer on an Agents issue', () => {
    expect(agentIssueCreator({ creatorUserId: 'me', origin }, 'me').kind).toBe('bot')
    expect(agentIssueCreator({ creatorUserId: 'priya', origin }, 'me')).toEqual({
      kind: 'person',
      userId: 'priya',
      botId: 'b1',
      botName: 'Design Bot'
    })
  })

  it('reads whose decision it waits on only where the data says', () => {
    expect(botItemWaitsOnOwner({ status: 'needs_you' })).toBe(true)
    expect(botItemWaitsOnOwner({ status: 'planned', assignee: { kind: 'owner' } })).toBe(true)
    expect(botItemWaitsOnOwner({ status: 'done', assignee: { kind: 'owner' } })).toBe(false)
    expect(botItemWaitsOnOwner({ status: 'waiting' })).toBe(false)
    const asked = { status: 'needs_you' as const, creatorUserId: 'me' }
    expect(agentIssueWaitsOnViewer(asked, { userId: 'me', role: 'owner' })).toBe(true)
    expect(agentIssueWaitsOnViewer(asked, { userId: 'priya', role: 'member' })).toBe(false)
    expect(agentIssueWaitsOnViewer(asked, { userId: 'other', role: 'owner' })).toBe(false)
  })

  it('names the owner by first name, or says whose it is without one', () => {
    expect(shortPersonName('  Sam Rivera ')).toBe('Sam')
    expect(shortPersonName('sam@example.com')).toBe('sam')
    expect(shortPersonName('')).toBeNull()
    expect(issueMakerLabel(t, { name: 'Sam', yours: true }, 'Design Bot')).toBe('Sam’s Design Bot')
    expect(issueMakerLabel(t, { name: null, yours: true }, 'Design Bot')).toBe('Your Design Bot')
    expect(issueMakerLabel(t, { name: null, yours: false }, null)).toBe('Owner’s agent')
    expect(issueWaitsLabel(t, { name: 'Sam', yours: true })).toBe('Waits on Sam')
  })
})
