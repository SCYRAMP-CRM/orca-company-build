import { resolve } from 'node:path'
import { normalizePath, type Plugin } from 'vite'

export function featureCatalogWatch(): Plugin {
  const rendererSource = resolve('src/renderer/src')
  const catalog = normalizePath(resolve(rendererSource, 'web/routes/web-feature-catalog.ts'))

  return {
    name: 'orca-feature-catalog-watch',
    apply: 'build',
    transform: {
      filter: { id: { include: catalog } },
      handler() {
        if (this.meta.watchMode) {
          // A new declaration has no import edge until Vite expands the glob again.
          this.addWatchFile(rendererSource)
        }
      }
    }
  }
}
