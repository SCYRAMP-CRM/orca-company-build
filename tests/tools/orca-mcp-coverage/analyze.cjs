const fs = require('fs'),
  path = require('path')
const root = process.cwd()
const ts = require(path.join(root, 'node_modules/typescript-api'))
const { buildSync } = require(path.join(root, 'node_modules/esbuild'))
const load = (entry) => {
  const out = buildSync({
    entryPoints: [entry],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
    logLevel: 'silent'
  }).outputFiles[0].text
  const m = { exports: {} }
  new Function('module', 'exports', 'require', out)(m, m.exports, require)
  return m.exports
}
const specs = load('src/cli/specs/index.ts').COMMAND_SPECS
const bridged = new Set(
  load('src/cli/mcp/orca-control/command-bridge-catalog.ts')
    .bridgedCommandSpecs()
    .map((s) => s.path.join(' '))
)
const universe = new Set(
  [
    ...fs
      .readFileSync('src/shared/rpc-contract/rpc-params-catalog.generated.ts', 'utf8')
      .matchAll(/["']([a-zA-Z]+(?:\.[a-zA-Z]+)+)["']/g)
  ].map((m) => m[1])
)
for (const m of fs
  .readFileSync('src/main/runtime/rpc/callers/teammate-method-classes.json', 'utf8')
  .matchAll(/"([a-zA-Z]+(?:\.[a-zA-Z]+)+)"/g))
  universe.add(m[1])
const walk = (d) =>
  fs
    .readdirSync(d, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(d + '/' + e.name) : [d + '/' + e.name]))
const files = walk('src/cli').filter(
  (f) => /\.ts$/.test(f) && !/\.test\.|-eval\/|\/specs\//.test(f)
)
const mods = new Map()
for (const f of files) {
  const sf = ts.createSourceFile(f, fs.readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true)
  const decls = new Map(),
    imports = new Map()
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && st.name) decls.set(st.name.text, st)
    if (ts.isVariableStatement(st))
      for (const d of st.declarationList.declarations)
        if (ts.isIdentifier(d.name) && d.initializer) decls.set(d.name.text, d.initializer)
    if (
      ts.isImportDeclaration(st) &&
      st.moduleSpecifier.text.startsWith('.') &&
      st.importClause?.namedBindings &&
      ts.isNamedImports(st.importClause.namedBindings)
    ) {
      const base = path.posix.join(
        path.posix.dirname(f),
        st.moduleSpecifier.text.replace(/\.js$/, '')
      )
      const target = [base + '.ts', base + '/index.ts'].find((c) => fs.existsSync(c))
      if (target)
        for (const el of st.importClause.namedBindings.elements)
          imports.set(el.name.text, [target, (el.propertyName ?? el.name).text])
    }
  }
  mods.set(f, { sf, decls, imports })
}
function collect(node, file, out, seen) {
  const visit = (n) => {
    if (ts.isStringLiteralLike(n) && universe.has(n.text)) out.add(n.text)
    if (ts.isTemplateExpression(n) && /^[a-zA-Z]+\.[a-zA-Z.]*$/.test(n.head.text))
      out.add(n.head.text + '*')
    if (
      ts.isIdentifier(n) &&
      !(n.parent && ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)
    ) {
      const mod = mods.get(file)
      let target = mod.decls.has(n.text) ? [file, n.text] : mod.imports.get(n.text)
      if (target && mods.get(target[0])?.decls.has(target[1])) {
        const key = target.join('#')
        if (!seen.has(key)) {
          seen.add(key)
          collect(mods.get(target[0]).decls.get(target[1]), target[0], out, seen)
        }
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(node)
}
function isHandlerMap(node) {
  let n = node.parent
  while (n && !ts.isVariableDeclaration(n)) n = n.parent
  return !!n && /handler/i.test(n.name.getText() + ' ' + (n.type ? n.type.getText() : ''))
}
const keys = new Set(specs.map((s) => s.path.join(' ')))
const handler = new Map(),
  tools = new Map()
for (const [f, mod] of mods) {
  const visit = (n) => {
    if (
      !f.includes('/mcp/') &&
      (ts.isPropertyAssignment(n) ||
        ts.isMethodDeclaration(n) ||
        ts.isShorthandPropertyAssignment(n)) &&
      n.name &&
      keys.has(n.name.text) &&
      ts.isObjectLiteralExpression(n.parent) &&
      isHandlerMap(n.parent)
    ) {
      const out = new Set()
      collect(
        ts.isPropertyAssignment(n)
          ? n.initializer
          : ts.isShorthandPropertyAssignment(n)
            ? n.name
            : n,
        f,
        out,
        new Set()
      )
      handler.set(n.name.text, out)
    }
    if (f.includes('/mcp/orca-control/') && !/command-bridge|catalog-listing|standalone/.test(f)) {
      const isTool = (a) =>
        a && ts.isStringLiteralLike(a) && /^[a-z0-9]+(_[a-z0-9]+)+$/.test(a.text)
      if (ts.isCallExpression(n) && isTool(n.arguments[0])) {
        const out = new Set()
        n.arguments.slice(1).forEach((a) => collect(a, f, out, new Set()))
        tools.set(n.arguments[0].text, out)
      }
      if (ts.isArrayLiteralExpression(n) && isTool(n.elements[0])) {
        const out = new Set()
        collect(n, f, out, new Set())
        tools.set(n.elements[0].text, out)
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(mod.sf)
}
// Registrations built from tables, which a literal registerTool name does not show.
for (const [n, m] of [
  ['browser_back', 'browser.back'],
  ['browser_forward', 'browser.forward'],
  ['browser_reload', 'browser.reload']
])
  tools.set(n, new Set([m]))
{
  const late = new Set([...tools.values()].flatMap((x) => [...x]))
  void late
}
const allEarly = new Set([...tools.values()].flatMap((x) => [...x]))
for (const [f, mod] of mods)
  if (f.includes('/mcp/orca-control/') && !/command-bridge|catalog-listing|standalone/.test(f))
    collect(mod.sf, f, allEarly, new Set())
fs.writeFileSync(
  process.argv[2],
  JSON.stringify({
    specs: specs.map((s) => ({
      key: s.path.join(' '),
      summary: s.summary,
      destructive: !!s.destructive,
      hidden: !!s.hidden,
      bridged: bridged.has(s.path.join(' ')),
      methods: [...(handler.get(s.path.join(' ')) ?? [])],
      handled: handler.has(s.path.join(' '))
    })),
    tools: [...tools].map(([n, m]) => [n, [...m]]),
    all: [...allEarly]
  })
)
const all = allEarly
console.log(
  'commands',
  specs.length,
  'with handler found',
  handler.size,
  'typed tools parsed',
  tools.size,
  'methods via tools',
  all.size
)
console.log(
  'no handler found:',
  specs
    .map((s) => s.path.join(' '))
    .filter((k) => !handler.has(k))
    .join(' | ')
)
