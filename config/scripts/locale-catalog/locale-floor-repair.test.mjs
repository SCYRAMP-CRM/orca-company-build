import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { repairCatalog } from './locale-translation-policy.mjs'

const LOCALES = join(import.meta.dirname, '../../../src/renderer/src/i18n/locales')
const read = (locale) => JSON.parse(readFileSync(join(LOCALES, `${locale}.json`), 'utf8'))

function leaves(value, prefix = '', out = {}) {
  for (const [key, inner] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof inner === 'string') {
      out[path] = inner
    } else {
      leaves(inner, path, out)
    }
  }
  return out
}

const FLOOR_TERM = { es: /floor/i, ja: /フロア/, ko: /플로어/, zh: /楼层/ }
// The repair already rewrote this one before Floors existed (새 프로젝트 기본값 became 활성 서버).
const KNOWN_REWRITES = {
  ko: new Set(['auto.components.sidebar.SidebarWorkspaceOptionsMenu.activeRuntimeHost'])
}

describe('a whole-catalog repair keeps the Floor translations', () => {
  const english = read('en')
  const englishLeaves = leaves(english)
  const floorKeys = Object.keys(englishLeaves).filter((key) =>
    /\bfloors?\b/i.test(englishLeaves[key].replace(/\{\{[^}]*\}\}|<[^>]*>/g, ''))
  )

  for (const locale of Object.keys(FLOOR_TERM)) {
    it(`${locale}: every repaired Floor string still names a Floor and keeps its placeholders and plurals`, () => {
      const before = read(locale)
      const after = structuredClone(before)
      repairCatalog(english, after, locale)
      const beforeLeaves = leaves(before)
      const afterLeaves = leaves(after)
      expect(Object.keys(afterLeaves).sort()).toEqual(Object.keys(beforeLeaves).sort())
      const lost = floorKeys.filter(
        (key) =>
          afterLeaves[key] !== undefined &&
          afterLeaves[key] !== beforeLeaves[key] &&
          !FLOOR_TERM[locale].test(afterLeaves[key]) &&
          !KNOWN_REWRITES[locale]?.has(key)
      )
      expect(lost).toEqual([])
      const tokens = (text) =>
        (text.match(/\{\{[^}]*\}\}|<\/?[a-zA-Z][^>]*>/g) ?? []).sort().join('|')
      const broken = floorKeys.filter(
        (key) =>
          afterLeaves[key] !== undefined && tokens(afterLeaves[key]) !== tokens(englishLeaves[key])
      )
      expect(broken).toEqual([])
    })
  }
})
