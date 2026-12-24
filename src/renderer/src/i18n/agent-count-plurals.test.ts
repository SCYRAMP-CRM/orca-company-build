import { describe, expect, it } from 'vitest'
import { translate } from '@/i18n/i18n'

// One agent must read and be spoken in the singular everywhere a count is shown.
describe('agent counts', () => {
  const summary = (total: number): string =>
    translate(
      'bots.section.summary',
      '{{action}}, {{total}} agents, {{attention}} needing you, {{unread}} unread, {{working}} working',
      {
        count: total,
        defaultValue_one:
          '{{action}}, {{total}} agent, {{attention}} needing you, {{unread}} unread, {{working}} working',
        action: 'Collapse Agents',
        total,
        attention: 1,
        unread: 0,
        working: 0
      }
    )

  it('says 1 agent, not 1 agents, in the sidebar summary read out by screen readers', () => {
    expect(summary(1)).toBe('Collapse Agents, 1 agent, 1 needing you, 0 unread, 0 working')
    expect(summary(2)).toBe('Collapse Agents, 2 agents, 1 needing you, 0 unread, 0 working')
    expect(summary(0)).toContain('0 agents')
  })

  it('says 1 idle child agent and 1 open issue', () => {
    expect(
      translate('sidebar.agentSummary.showIdleChildren', 'Show {{count}} idle child agents', {
        count: 1,
        defaultValue_one: 'Show {{count}} idle child agent'
      })
    ).toBe('Show 1 idle child agent')
    expect(
      translate('agents.instance.openIssues', '{{count}} open issues', {
        count: 1,
        defaultValue_one: '{{count}} open issue'
      })
    ).toBe('1 open issue')
    expect(
      translate('agents.instance.openIssues', '{{count}} open issues', {
        count: 3,
        defaultValue_one: '{{count}} open issue'
      })
    ).toBe('3 open issues')
  })
})
