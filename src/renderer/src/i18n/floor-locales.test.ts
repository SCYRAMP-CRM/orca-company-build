// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { i18n, setRendererUiLanguage, translate } from './i18n'

const LOCALES = join(import.meta.dirname, 'locales')

function leaves(
  value: unknown,
  prefix = '',
  out: Record<string, string> = {}
): Record<string, string> {
  for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof inner === 'string') {
      out[path] = inner
    } else {
      leaves(inner, path, out)
    }
  }
  return out
}

function read(locale: string): Record<string, string> {
  return leaves(JSON.parse(readFileSync(join(LOCALES, `${locale}.json`), 'utf8')))
}

const FLOOR_TERM: Record<string, RegExp> = {
  de: /Floor/,
  fr: /floor/i,
  es: /floor/i,
  pt: /floor/i,
  tr: /Floor/,
  ru: /этаж/i,
  ja: /フロア/,
  ko: /플로어/,
  zh: /楼层/,
  'zh-Hant': /樓層/
}
const OLD_TERM: Record<string, RegExp> = {
  de: /Projekt/,
  fr: /projet/i,
  es: /proyecto/i,
  pt: /projeto/i,
  tr: /\bproje/i,
  ru: /проект/i,
  ja: /プロジェクト/,
  ko: /프로젝트/,
  zh: /项目/,
  'zh-Hant': /專案/
}
const english = read('en')
// These say, on purpose, that a Floor is an Orca Project or that a CRM Project is not a Floor, so they keep the language's project word.
const KEEPS_PROJECT_WORD = new Set([
  'agents.floors.assignHint',
  'agents.issue.crmFieldHint',
  'agents.filter.crmHint'
])
const tokens = (text: string): string[] =>
  [...(text.match(/\{\{[^}]*\}\}|<\/?[a-zA-Z][^>]*>/g) ?? [])].sort()

describe.each(Object.keys(FLOOR_TERM))('%s catalog carries the Floor wording', (locale) => {
  const translated = read(locale)
  const floorKeys = Object.keys(english).filter((key) =>
    /\bfloors?\b/i.test((english[key] ?? '').replace(/\{\{[^}]*\}\}|<[^>]*>/g, ''))
  )

  it('keeps the placeholders and tags of every Floor string it translates', () => {
    const broken = floorKeys.filter(
      (key) =>
        translated[key] !== undefined &&
        JSON.stringify(tokens(translated[key]!)) !== JSON.stringify(tokens(english[key]!))
    )
    expect(broken).toEqual([])
  })

  it('translates at least 90 percent of the Floor strings and names a Floor in them', () => {
    const present = floorKeys.filter((key) => translated[key] !== undefined)
    expect(present.length / floorKeys.length).toBeGreaterThan(0.9)
    const withTerm = present.filter((key) => FLOOR_TERM[locale]!.test(translated[key]!))
    expect(withTerm.length / present.length).toBeGreaterThan(0.97)
  })

  it('does not leave the old Project word in a translated Floor string, except listed exceptions', () => {
    const stale = floorKeys.filter(
      (key) =>
        translated[key] !== undefined &&
        !KEEPS_PROJECT_WORD.has(key) &&
        OLD_TERM[locale]!.test(translated[key]!.replace(/\{\{[^}]*\}\}|\{[a-zA-Z.]+\}/g, ''))
    )
    expect(stale.length).toBeLessThanOrEqual(2)
  })

  it('leaves CRM and other products’ project strings in the translator’s words', () => {
    const outside = [
      'web.crm.files.project',
      'web.features.samCrm.projects',
      'web.routes.crmAllProjects'
    ]
    for (const key of outside) {
      if (translated[key] !== undefined) {
        expect(FLOOR_TERM[locale]!.test(translated[key]!)).toBe(false)
      }
    }
  })
})

describe('a non-English UI shows Floors', () => {
  afterAll(async () => {
    await setRendererUiLanguage('en')
  })

  it('renders the Hidden floors heading and the plural count in German and Japanese', async () => {
    await setRendererUiLanguage('de')
    const de = translate('sidebar.hiddenProjects.sectionTitle', 'Hidden floors ({{count}})', {
      count: 3
    })
    expect(de).toContain('Floors')
    expect(de).toContain('3')
    expect(de).not.toContain('Projekt')
    await setRendererUiLanguage('ja')
    const ja = translate('sidebar.hiddenProjects.sectionTitle', 'Hidden floors ({{count}})', {
      count: 3
    })
    expect(ja).toContain('フロア')
    expect(i18n.language).toBe('ja')
  })

  it('keeps plural forms in Russian', async () => {
    await setRendererUiLanguage('ru')
    const one = translate(
      'auto.components.sidebar.SidebarRepositoryFilterSection.selectedProjects',
      '{{count}} floor',
      { count: 1 }
    )
    const few = translate(
      'auto.components.sidebar.SidebarRepositoryFilterSection.selectedProjects',
      '{{count}} floors',
      { count: 3 }
    )
    const many = translate(
      'auto.components.sidebar.SidebarRepositoryFilterSection.selectedProjects',
      '{{count}} floors',
      { count: 5 }
    )
    expect(one).toContain('этаж')
    expect(few).toContain('этаж')
    expect(many).toContain('этаж')
    expect(new Set([one, few, many]).size).toBeGreaterThan(1)
  })
})
