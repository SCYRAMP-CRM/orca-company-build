import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { checkRendererSingletons } from './check-renderer-singletons.mjs'

function packageAt(root, name) {
  const directory = join(root, 'node_modules', ...name.split('/'))
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'package.json'), JSON.stringify({ name, main: 'index.js' }))
  writeFileSync(join(directory, 'index.js'), 'module.exports = {}\n')
  return directory
}

function withFixture(check) {
  const root = mkdtempSync(join(tmpdir(), 'orca-renderer-singletons-'))
  try {
    writeFileSync(join(root, 'package.json'), '{}')
    packageAt(root, 'react')
    const pm = packageAt(root, '@tiptap/pm')
    writeFileSync(join(pm, 'state.js'), 'module.exports = {}\n')
    writeFileSync(join(pm, 'model.js'), 'module.exports = {}\n')
    writeFileSync(join(pm, 'view.js'), 'module.exports = {}\n')
    const dnd = packageAt(root, '@dnd-kit/utilities')
    const extension = packageAt(root, '@tiptap/extension-link')
    check({ root, dnd, extension })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('accepts a disposable dependency graph with shared identities', () => {
  withFixture(({ root }) => assert.deepEqual(checkRendererSingletons(root).mismatches, []))
})

test('reports split React and ProseMirror identities in a disposable dependency graph', () => {
  withFixture(({ root, dnd, extension }) => {
    packageAt(dnd, 'react')
    const nestedPm = packageAt(extension, '@tiptap/pm')
    writeFileSync(join(nestedPm, 'state.js'), 'module.exports = {}\n')
    writeFileSync(join(nestedPm, 'model.js'), 'module.exports = {}\n')
    writeFileSync(join(nestedPm, 'view.js'), 'module.exports = {}\n')
    const mismatches = checkRendererSingletons(root).mismatches
    assert(
      mismatches.some(
        (entry) => entry.package === '@dnd-kit/utilities' && entry.singleton === 'react'
      )
    )
    assert(
      mismatches.some(
        (entry) =>
          entry.package === '@tiptap/extension-link' && entry.singleton === '@tiptap/pm/state'
      )
    )
  })
})
