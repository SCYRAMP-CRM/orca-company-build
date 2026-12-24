import { describe, expect, it } from 'vitest'
import {
  discoverLeadBot,
  resolveFleetTransfer,
  spokenFleetTransferName,
  type FleetBot
} from './bot-fleet-routing'

const bot = (id: string, name: string, hostId: FleetBot['hostId'] = 'local'): FleetBot => ({
  id,
  hostId,
  name,
  paused: false,
  chatSessionId: id
})

describe('spoken fleet routing', () => {
  it('accepts whole explicit commands and never treats surrounding work as a transfer', () => {
    expect(spokenFleetTransferName('Transfer me to Orca Bot.')).toBe('Orca Bot')
    expect(spokenFleetTransferName('Let me speak to Research')).toBe('Research')
    expect(spokenFleetTransferName('Back to Lead Bot')).toBe('Lead Bot')
    expect(spokenFleetTransferName('Please write “transfer me to Orca Bot” in the docs')).toBeNull()
    expect(spokenFleetTransferName('Ask Orca Bot to check the build')).toBeNull()
  })

  it('keeps stable lead identity through rename and refuses duplicate, missing and paused names', () => {
    const lead = bot('lead', 'Captain')
    const orca = bot('orca', 'Orca Bot')
    const duplicate = bot('dup', 'Orca Bot', 'runtime:server')
    expect(discoverLeadBot([lead, orca], lead)).toBe(lead)
    expect(resolveFleetTransfer('Lead Bot', [lead, orca], orca, lead)).toEqual({
      kind: 'target',
      bot: lead
    })
    expect(resolveFleetTransfer('Orca Bot', [lead, orca, duplicate], lead, lead).kind).toBe(
      'ambiguous'
    )
    expect(resolveFleetTransfer('Missing', [lead], lead, lead).kind).toBe('missing')
    expect(resolveFleetTransfer('Captain', [{ ...lead, paused: true }], orca, lead).kind).toBe(
      'unavailable'
    )
  })
})
