import { readdirSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const singletons = ['react', '@tiptap/pm/state', '@tiptap/pm/model', '@tiptap/pm/view']

function installedPackages(root, scope) {
  try {
    return readdirSync(join(root, 'node_modules', scope), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
      .map((entry) => `${scope}/${entry.name}`)
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return []
    }
    throw error
  }
}

function resolvedPath(requireFrom, name) {
  try {
    return realpathSync(requireFrom.resolve(name))
  } catch (error) {
    if (error?.code === 'MODULE_NOT_FOUND' || error?.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED') {
      return null
    }
    throw error
  }
}

/** Compare physical module identities as the renderer's installed packages resolve them. */
export function checkRendererSingletons(projectRoot) {
  const root = resolve(projectRoot)
  const rootRequire = createRequire(join(root, 'package.json'))
  const expected = Object.fromEntries(
    singletons.map((name) => [name, resolvedPath(rootRequire, name)])
  )
  const mismatches = []
  const packages = [...installedPackages(root, '@dnd-kit'), ...installedPackages(root, '@tiptap')]

  for (const name of packages) {
    const entry = resolvedPath(rootRequire, name)
    if (!entry) {
      continue
    }
    const requireFromPackage = createRequire(entry)
    for (const singleton of singletons) {
      if (singleton !== 'react' && !name.startsWith('@tiptap/')) {
        continue
      }
      const actual = resolvedPath(requireFromPackage, singleton)
      if (expected[singleton] && actual && actual !== expected[singleton]) {
        mismatches.push({ package: name, singleton, expected: expected[singleton], actual })
      }
    }
  }

  return { packagesChecked: packages.length, expected, mismatches }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const result = checkRendererSingletons(process.argv[2] ?? process.cwd())
  if (!result.expected.react || !result.expected['@tiptap/pm/state']) {
    console.error('Renderer singleton check requires installed React and @tiptap/pm/state')
    process.exitCode = 1
  } else if (result.mismatches.length) {
    for (const mismatch of result.mismatches) {
      console.error(
        `Split ${mismatch.singleton}: ${mismatch.package} resolves ${mismatch.actual}; root resolves ${mismatch.expected}`
      )
    }
    process.exitCode = 1
  } else {
    console.log(
      `Renderer singleton identities agree across ${result.packagesChecked} installed @dnd-kit and @tiptap packages`
    )
  }
}
