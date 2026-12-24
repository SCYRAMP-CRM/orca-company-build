import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The Android Web view injects a style sheet (position: relative and a wider ::after on every button and role="button" row).
// These two rules keep full-row overlay buttons and the small controls inside rows tappable under it; see main.css.
const css = readFileSync(join(__dirname, 'main.css'), 'utf8').replace(/\r\n/g, '\n')
const coarse = css.slice(css.indexOf('@media (pointer: coarse) {'))

describe('touch controls under the injected Android style sheet', () => {
  it('keeps absolute, fixed and sticky buttons positioned as the page says', () => {
    for (const position of ['absolute', 'fixed', 'sticky']) {
      expect(css).toContain(`.${position} {\n    position: ${position} !important;`)
    }
  })

  it('lifts the controls nested in a row above the row’s widened hit area', () => {
    expect(css).toMatch(/\[role='button'\][^{]*\n\s+:is\(button, \[role='button'\], summary\)/)
    expect(css).toContain(
      '[data-repo-header-collapse-affordance] {\n    position: relative;\n    z-index: 1;'
    )
    expect(coarse).toContain('[data-repo-header-collapse-affordance]::after')
  })

  it('applies only to touch screens', () => {
    expect(css.match(/@media \(pointer: coarse\)/g)?.length).toBeGreaterThanOrEqual(2)
  })
})
