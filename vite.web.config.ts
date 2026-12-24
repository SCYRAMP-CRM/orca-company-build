import { markdownParserAliases } from './config/build-plugins/markdown-parser-exports'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { createKatexWoff2OnlyPlugin } from './config/build-plugins/katex-woff2-only'
import { createMinifyLocaleJsonPlugin } from './config/build-plugins/minify-locale-json'
import { createPdfjsViewerAssetsPlugin } from './config/build-plugins/pdfjs-viewer-assets'
import { createInlinedWasmAssetsPlugin } from './config/build-plugins/inlined-wasm-assets'
import { createPierreHighlightsCoreAliasPlugin } from './config/build-plugins/pierre-highlights-core-alias'
import { createViteCacheRetentionPlugin } from './config/build-plugins/vite-cache-retention'
import { samCrmBuild } from './config/build-plugins/sam-crm-build'
import { featureCatalogWatch } from './config/build-plugins/feature-catalog-watch'
import {
  ignoreIneffectiveDynamicImport,
  RENDERER_CHUNK_SIZE_WARNING_LIMIT_KB
} from './config/build-plugins/rollup-warning-filter'
import { reactPluginOptions } from './config/build-plugins/react-compiler'
import {
  createDarkBuildMarkerPlugin,
  darkBuildDefinesWithFold,
  layoutOwnerSwitchFoldPlugins
} from './config/build-plugins/layout-owner-switch-fold'
import { resolveBuildSourceCommit } from './config/scripts/build-identity/build-source-commit.mjs'

// Why: `vite preview` only falls back to index.html, but this build's page is web-index.html.
function webClientRoutePreviewFallback(): Plugin {
  return {
    name: 'orca-web-client-route-preview-fallback',
    configurePreviewServer(server) {
      server.middlewares.use((request, _response, next) => {
        const [pathname, search = ''] = (request.url ?? '').split('?')
        if (pathname === '/' || pathname === '/orca') {
          request.url = `/web-index.html${search ? `?${search}` : ''}`
        }
        next()
      })
    },
    // Same rewrite in dev: without this, `vite dev` serves the Electron
    // `index.html` at `/`, which loads `window.api` and crashes in a browser.
    configureServer(server) {
      server.middlewares.use((request, _response, next) => {
        const [pathname, search = ''] = (request.url ?? '').split('?')
        if (pathname === '/' || pathname === '/orca') {
          request.url = `/web-index.html${search ? `?${search}` : ''}`
        }
        next()
      })
    }
  }
}

export default defineConfig({
  root: resolve('src/renderer'),
  cacheDir: resolve('.cache/vite/web'),
  // Resolve assets relatively for reverse-proxy pairing prefixes such as /orca/web-index.html.
  base: './',
  server: {
    fs: {
      allow: [resolve('.')]
    }
  },
  plugins: [
    ...layoutOwnerSwitchFoldPlugins(),
    createDarkBuildMarkerPlugin(),
    react(reactPluginOptions()),
    tailwindcss(),
    createKatexWoff2OnlyPlugin(),
    createMinifyLocaleJsonPlugin(),
    createPdfjsViewerAssetsPlugin(),
    // The 6.5 KB emitter stays inlined: a .wasm loader needs a top-level await, which splits every renderer chunk.
    createInlinedWasmAssetsPlugin({ keepInlined: ['pierre-highlights-emitter'] }),
    createPierreHighlightsCoreAliasPlugin(),
    createViteCacheRetentionPlugin(),
    featureCatalogWatch(),
    samCrmBuild(),
    webClientRoutePreviewFallback()
  ],
  define: {
    ORCA_BUILD_COMMIT: JSON.stringify(resolveBuildSourceCommit()),
    ...darkBuildDefinesWithFold()
  },
  resolve: {
    alias: {
      ...markdownParserAliases,
      // Pin the browser-safe UMD entry so an unpatched package.json cannot bundle lib/addon-ligatures.mjs (which imports node:diagnostics_channel).
      '@xterm/addon-ligatures': resolve(
        'node_modules/@xterm/addon-ligatures/lib/addon-ligatures.js'
      ),
      '@renderer': resolve('src/renderer/src'),
      '@': resolve('src/renderer/src')
    }
  },
  build: {
    outDir: resolve('out/web'),
    emptyOutDir: true,
    reportCompressedSize: false,
    chunkSizeWarningLimit: RENDERER_CHUNK_SIZE_WARNING_LIMIT_KB,
    target: 'es2022',
    rollupOptions: {
      // Keys keep the chunk names the web client had as a plain list.
      input: {
        'web-index': resolve('src/renderer/web-index.html'),
        'orca-ports-v1': resolve('src/renderer/assets/orca-ports-v1.html')
      },
      onwarn: ignoreIneffectiveDynamicImport,
      output: { charset: 'ascii' }
    }
  },
  worker: {
    format: 'es',
    plugins: () => [createInlinedWasmAssetsPlugin()],
    rollupOptions: {
      output: { charset: 'ascii' }
    }
  }
})
