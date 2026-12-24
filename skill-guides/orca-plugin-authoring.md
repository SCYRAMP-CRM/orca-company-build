---
name: orca-plugin-authoring
description: >-
  Build, debug, test, and publish Orca plugins end to end: app, terminal, and icon themes,
  syntaxes, language packs, custom editors, HTML or TSX components sidebar panels, palette
  commands and shortcuts, and Node worker commands that react to workspace and agent events.
  Use when the user asks to make, change, fix, or ship an Orca plugin, to add a panel,
  command, theme, editor, or language to Orca, or works in a folder with an orca-plugin.json.
  Use `orca-cli` only to list, enable, or disable plugins that are already installed.
---

# Orca Plugin Authoring

Use an authorized Orca plugin MCP tool when interacting with a running Orca host. Read the advertised tool schemas and check the operation result. When the tool does not expose a requested operation, report the gap. Repo edits, TypeScript checks and plugin test code can proceed independently.

## Where things live

- **Files.** Keep orca-plugin.json at the root of the plugin folder, ideally in its own repository. Scaffolding must preserve existing files. Resolve paths on the execution host.
- **Types.** The host's type export fills .orca/types/ for every surface; keep it generated. The plugin tsconfig extends ./.orca/types/tsconfig.json.
- **Ground truth:** the references below match this Orca. Read them instead of guessing.

## Pick the shape

Use the lowest `execution` profile that covers the request; it decides what the user must approve.

| The user asks for                                                                   | Build (manifest)                                                    | Start from                                     |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------- |
| An app color theme                                                                  | `data`; `contributes.themes`                                        | `template theme`                               |
| A terminal color palette                                                            | `data`; `contributes.terminalThemes`                                | `template terminal-theme`                      |
| File icons                                                                          | `data`; `contributes.iconThemes`                                    | `template icon-theme`                          |
| Highlighting for a language                                                         | `data`; `contributes.syntaxes` (TextMate grammar)                   | `template syntax`; example `orca-gleam-syntax` |
| Orca's UI in another language                                                       | `data`; `contributes.languagePacks`                                 | `template language-pack`                       |
| A custom view or editor for a file type                                             | `sandboxed-ui`; `contributes.customEditors`, optionally `newFiles`  | `template editor`                              |
| A sidebar panel of lists, forms, buttons, status                                    | `sandboxed-ui`; `panels` entry `.tsx` with `"ui": "components"`     | `template components`; example `hello-tsx`     |
| A sidebar panel needing its own HTML, canvas or libraries                           | `sandboxed-ui`; `panels` entry `.html` (or `.ts`/`.tsx`)            | `template panel`                               |
| A palette command or shortcut for a built-in Orca action                            | `declarative`; `commands[].action`, `keybindings`                   | hand-written; fields in `manifest`             |
| A command that runs code, storage, secrets, terminal text                           | `trusted-worker`; `main`, `commands` (no `action`), `capabilities`  | example `hello-orca`                           |
| A panel backed by its own Node code, storage or settings                            | `trusted-worker`; `main`, a panel, `capabilities`, `settings`       | `template worker-panel`                        |
| Settings the user edits in Orca's Settings                                          | `contributes.settings` and `settings:own`                           | `manifest`                                     |
| Reacting to workspace or agent status changes                                       | `trusted-worker`; `main`, `contributes.events`, `*:read` capability | example `hello-orca`                           |
| Changing or refusing terminal text, workspace creates or agent launches and prompts | `trusted-worker`; `main`, `contributes.hooks`                       | `template hook`; `recipes`                     |
| A virtual machine environment recipe                                                | `declarative`; `contributes.vmRecipes`                              | hand-written; fields in `manifest`             |
| A status bar item (a worker can update it)                                          | `declarative`; `contributes.statusBarItems`                         | `recipes`                                      |

Examples are in `examples/plugins/` of github.com/stablyai/orca. Sidebar cards, task sources,
connections, MCP servers and skills are reserved and not buildable yet: say so instead of faking
them. A panel cannot type into a terminal; only a worker
with `terminal:send` can.

## No build step

- `.ts`, `.tsx`, `.mts` and `.jsx` load as written; transpiling never type-checks, so run
  `npx tsc -p .`.
- Panels and frame scripts import only `orca`, `orca/*` and relative files (`./todos` finds
  `todos.tsx`, `todos.ts`, then `todos/index.*`). A bare package such as `react` fails: copy its
  ESM files in, or bundle with `--external:orca --external:'orca/*'` (example `hello-components`).
- A worker `main` is `.js`, `.mjs`, `.ts` or `.mts`. Bare imports resolve as Node does, but do not
  commit `node_modules/`; bundle npm dependencies. `orca/worker` is types only: `import type`.

## Develop and ship

1. Scaffold the requested template without a publisher for local source. When a development load and watch tool is available, watch changes in the background with check and screenshot output for the selected panel.
2. Resolve load, frame and render errors. Iterate with narrow and wide captures and both themes when supported. Use a fixture or a recorded interaction for a state behind input. Use the workflow reference for check scenarios and worker requests.
3. Run trusted tests and validate the manifest. Inspect declared contributions and access. Show the app only at the user's request. If dev load, check, test, capture or live display is unavailable, report which verification is missing.
4. Publish publicly only when requested. Commit and push to the owning repository, set the version, tag v<version>, and add the orca-plugin topic. For a catalog, get the release entry from the exact committed HEAD and add it to the catalog. Read the plugins reference of the orca-cli guide before publication.

## Approval

Content-only themes, icons, syntaxes and language packs can load without approval. Code and capabilities need the owner's exact authorization. On approval_required, show the owner the grants that the host returned and pass the bound artifact/version fingerprint only with approval of those grants. A stale fingerprint needs fresh review. If plugins are disabled, ask the owner to turn them on in Orca Settings.

## Gotchas

- `engines.orca` must cover the newest `Since` you use (`references/manifest.md`); components,
  build-less entries and leaving out `publisher` need `>=1.4.246`. Ids starting `orca-` are reserved.
- plugin validation also checks each literal `orca.host.call('name')`: an unknown or proposed
  method fails (warns when the plugin feature-detects with `orca.host.has`); one newer than `engines.orca` or
  wrong for the surface warns. The plugin directory runs it on the latest Orca release.
- `update(atom, fn)` takes an updater only; `set(atom, value)` stores a value. Both throw while
  rendering. Components panels have no hooks and no DOM: state lives in atoms.
- Keyed atoms (`atom('draft', '')`) survive a hot reload; unkeyed ones and module variables reset.
  `persist` values must be plain JSON; bump `version` (with `migrate`) when the shape changes.
- Never poll for the time: `<RelativeTime at={ms} />` and `{ type: 'relative', at }` cells tick.
- A save that fails to load keeps the last good render with an inline `file:line:col` error.
- No network: requests outside the plugin's files fail. Ship assets and load them relatively.
- `shell.openExternal` and `files.saveAs` need a press on a settled control; never call on load.
- A worker's `main` must `export default function activate(orca)`.
- A worker save restarts the worker and drops its in-memory state; keep counters and caches you need across saves in `orca.storage`.
- A plugin holds at most 2,000 files and 50 MiB; each transpiled file 1 MiB.
- Custom editors: sync with `orca.document.session()`. the plugin check fails on an editor's syntax
  errors, missing files and refused imports without running it (and warns on `eval`); test its
  sync in Node with `mockEditorHost({ text })` from `orca/testing` (`replace`, `conflictNext`,
  `flush`, `edits`).

## Conditional references

Use `get_skill_guide` with `name: "orca-plugin-authoring"` and the relevant `reference`.

| Read when                                                                            | Reference    |
| ------------------------------------------------------------------------------------ | ------------ |
| Reading `dev watch` events; shots, `open`, `dev emit`; test examples                 | `workflow`   |
| The full test kit: `mount`, `mountWorker`, `mockHost`, every act                     | `testing`    |
| A worker panel, storage, settings; agent status; events; hooks; a rich custom editor | `recipes`    |
| Writing a components panel: components, props, atoms, `host`                         | `components` |
| Calling the host from a worker, frame or panel; capabilities                         | `host-api`   |
| Subscribing to worker, frame or panel events and their payloads                      | `events`     |
| Writing or fixing `orca-plugin.json`, choosing `engines.orca`                        | `manifest`   |
| Reviewing plugin operation categories and access                                     | `cli`        |
