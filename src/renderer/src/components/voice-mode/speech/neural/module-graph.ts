// Turns verified ES module sources into blob: URLs that import each other. Relative imports and
// `new URL('./x', import.meta.url)` (which a blob: base cannot resolve) are rewritten to the blob
// URL of the verified file; anything not pinned resolves to a module that throws. Comments are
// left alone (JSDoc types mention `import('./index.js')`).

const TOKENS =
  /(\/\*[\s\S]*?\*\/|\/\/[^\n]*)|new URL\(\s*(['"])([^'"]+)\2\s*,\s*import\.meta\.url\s*\)|(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"]+)\5/g

export const NOT_PINNED_MODULE = 'data:text/javascript,throw%20new%20Error(%22not%20pinned%22)'

export function joinModulePath(fromPath: string, relative: string): string {
  const parts = fromPath.split('/').slice(0, -1)
  for (const segment of relative.split('/')) {
    if (segment === '..') {
      parts.pop()
    } else if (segment !== '.' && segment !== '') {
      parts.push(segment)
    }
  }
  return parts.join('/')
}

export function rewriteModuleSource(
  path: string,
  source: string,
  urlFor: (path: string) => string
): string {
  return source.replace(
    TOKENS,
    (
      match: string,
      comment: string | undefined,
      _metaQuote: string | undefined,
      metaRelative: string | undefined,
      prefix: string | undefined,
      quote: string | undefined,
      relative: string | undefined
    ) => {
      if (comment !== undefined) {
        return match
      }
      if (metaRelative !== undefined) {
        return JSON.stringify(urlFor(joinModulePath(path, metaRelative)))
      }
      return `${prefix ?? ''}${quote ?? ''}${urlFor(joinModulePath(path, relative ?? ''))}${quote ?? ''}`
    }
  )
}

/** Blob URLs for `sources` (path -> code); `assets` maps other paths (wasm) to ready URLs. */
export function buildModuleGraph(
  sources: ReadonlyMap<string, string>,
  assets: ReadonlyMap<string, string>,
  makeUrl: (code: string) => string
): Map<string, string> {
  const urls = new Map<string, string>()
  const visiting = new Set<string>()
  const urlFor = (path: string): string => {
    const ready = assets.get(path) ?? urls.get(path)
    if (ready) {
      return ready
    }
    const source = sources.get(path)
    if (source === undefined) {
      return NOT_PINNED_MODULE
    }
    if (visiting.has(path)) {
      throw new Error(`import cycle at ${path}`)
    }
    visiting.add(path)
    const url = makeUrl(rewriteModuleSource(path, source, urlFor))
    visiting.delete(path)
    urls.set(path, url)
    return url
  }
  for (const path of sources.keys()) {
    urlFor(path)
  }
  return urls
}
