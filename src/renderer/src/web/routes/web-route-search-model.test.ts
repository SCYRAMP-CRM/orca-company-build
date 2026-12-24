import { describe, expect, it } from 'vitest'
import { translate } from '@/i18n/i18n'
import { webSearchChoices } from './web-route-search-model'

describe('Search pages entries', () => {
  it('offers no Devices page', () => {
    const ids = webSearchChoices(translate).map((choice) => choice.id)
    expect(ids).toContain('notes')
    expect(ids).not.toContain('crm-devices')
  })
})
