# Private Orca MCP chat smoke

Before building the renderer in a source checkout, run `node tests/tools/orca-mcp-session-smoke/check-renderer-singletons.mjs`. It reads installed package paths and fails if React or ProseMirror resolves to separate physical modules from renderer dependencies. Run `node --test tests/tools/orca-mcp-session-smoke/check-renderer-singletons.test.mjs` to check the disposable split-module fixture. The check does not modify dependencies or the app.

Run these checks from the integrated source checkout with the private build running in the background on a kept disposable profile. Set `ORCA_BACKGROUND_LAUNCH=1` and enable a private loopback Electron debugging port on that instance. The fixture checks the desktop runtime identity before using its owner IPC to create the bot. The profile needs an authenticated Codex or Claude route and the built-in `orca-control` server. Run once per available agent, with a separate new run directory for each. Keep the profile and run directories outside any bot home.

```powershell
pnpm exec tsx tests/tools/orca-mcp-session-smoke/context.mts
pnpm exec tsx tests/tools/orca-mcp-session-smoke/run.mts --disposable-profile C:/scratch/private-profile --run-dir C:/scratch/mcp-codex --agent codex --desktop-port 29732
pnpm exec tsx tests/tools/orca-mcp-session-smoke/run.mts --disposable-profile C:/scratch/private-profile --run-dir C:/scratch/mcp-claude --agent claude --desktop-port 29732
```

The context check renders Orca's bot launch preamble, first-run rules and rules refresh for each agent. It verifies that an ordinary workspace gets native Orca tool guidance when the user mentions a bot and receives no bot launch preamble. The run checks the generated `AGENTS.md` and `CLAUDE.md` in the new bot's home on disk. The context output includes a digest and any Orca shell command references it finds.

The run adds a disposable folder project, workspace and bot. It opens a structured chat in the bot's home and another in the folder workspace. The bot chat reads its own work and verifies its identity through MCP. The workspace chat exercises `get_runtime_details`, lists its fixture workspace and renames it. An independent owner RPC checks the persisted name. The run closes each provider, sends a new turn into the same Orca session and requires the same provider conversation ID. Journal item IDs, states and result digests show which tool calls completed. The fixture keeps only summary evidence, without raw transcripts, tool outputs or credentials.

For Codex bot chats the fixture also captures the actual thread's built-in server catalog while the turn runs. Both fresh and resumed catalogs must include bot tools and exclude owner-only workspace, agent and settings tools. Orca projects the tool names from Codex's `mcpServerStatus/list` response only for the live built-in server on request.

For an upgrade check, use `--phase seed` on the previous build. This creates both chats, sends a marker-only turn and closes them. Stop the previous private app, start the integrated build with the same disposable profile, then use `--phase resume` with the same arguments and run directory. This adds resume evidence beside the saved `chats.json`. The default `full` phase tests fresh and cold-resumed turns on one build. Each phase prints its JSONL path and exits nonzero on failure.

The fixture opens no windows on its own. It leaves the seeded bot, workspace and chat history in place for inspection. Run against a local disposable profile only.

## Synthetic provider route

Use the integrated desktop and CLI output in the scratch checkout. On Windows, a source-run build needs its verified N-API security addon at the compiled reader's trusted path, `out/shared/windows-security.node`. Start the loopback fixture and then the hidden app in separate shells:

```powershell
node tests/tools/orca-mcp-session-smoke/synthetic-provider.mjs 29731
pnpm exec tsx tests/tools/orca-mcp-session-smoke/launch-disposable-electron.mts C:/scratch/private-profile 29731 29732
```

The launcher prints the executable, PID and profile path, plus the artifact commit for source builds. It seeds synthetic credentials into the isolated provider home. The loopback fixture drives the actual provider binaries, including Claude's tool search. Record these synthetic turns separately from signed-in provider verification.

For a same-profile visual reopen, quit only the hidden disposable app and
relaunch it with the same profile and `--resume`. The launcher accepts the
Codex config that the first synthetic turn updated only while it still names
the same loopback model and dummy credential variable. It continues to
require the exact disposable auth file. Reuse the same source commit and
keep the loopback fixture on its original port.

## Worker and automation cases

After a `full` run on the combined build, repeat the command with the same profile, agent and run directory and add `--phase workflows`. The workspace coordinator chat explicitly authorizes one supervised local worker. Enable structured workers for the selected agent in the disposable profile. The fixture checks the worker's actual MCP brief result, its dispatch and task IDs, its report and durable settlement. It then creates a disabled automation, manually wakes it once in a new chat in the seeded bot's home, and checks the local result and both MCP calls. The automation delivers to no external destination.

Use `--phase automation` to run just the local wake case with the existing fixture bot.

Run the connector checks with the existing in-process doubles on the integrated source. These capture calls with synthetic identities and cover Slack result delivery, Google account visibility, webhook trigger dispatch and caller authorization:

```powershell
pnpm exec vitest run --maxWorkers=1 src/main/external-conversations/connector-directed-slack.test.ts src/main/connector-cloud/connector-bot-google.test.ts src/main/connector-cloud/connector-webhook-contract.test.ts src/main/runtime/rpc/methods/connectors/connector-turn-for-caller.test.ts
```

To cover a bot-owned Codex dispatch outside its home, run `--phase bot-worker --control-cli <absolute-path-to-native-cli>` with the same disposable profile and run directory as a successful Codex `full` run. The bot dispatches one worker to the fixture project workspace. The native CLI must discover the same catalog as the fresh and resumed provider, read the fixture bot's work, and reject missing credentials and owner-settings access. On macOS and Linux the check also verifies the carrier directory and file modes. After closing the first worker provider, the fixture requires revocation and carrier removal before resuming. The same workspace's authorized owner chat exercises its owner tools. The fixture retains the worker chat for inspection and records no carrier names, contents or raw settings.

For a private native Node build, pass the matching Node executable to `--control-cli` and its compiled `out/cli/index.js` to `--control-cli-entry`.

Use `--bot-worker-fresh-only` for a fresh own-work regression case. When retaining a known failed Dispatch from an earlier run in the same disposable profile, pass its exact ID with `--prior-dispatch`. The fixture checks that inventory before admitting one new worker.

Record Windows launch evidence and live WSL results separately. When a WSL host is unavailable, record the tested guest wrapper and registration contract as fixture coverage. Live WSL discovery, resume and a scoped read require a Windows host with a configured WSL Claude route or a private Linux orcad instance inside WSL.

## Native desktop packages

Use a private checkout on a host matching the target OS and architecture. Prepare the pinned Node, pnpm, Rust and native package dependencies from the corresponding known job. Build and test one platform at a time. Use the package and executable from the same source commit for every step, including a package obtained from an existing private build.

| Platform | Reference job                                                                                                                                                                              | Package root and executables                                                                           |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Windows  | [PR `package_windows`, Windows Server 2022](https://github.com/stablyai/orca/blob/2dee553d5bd4619e0766fe453b648ef79087f14f/.github/workflows/pr.yml)                                       | `dist/win-unpacked`, `Orca.exe`, `resources/bin/orca.exe`                                              |
| macOS    | [Release build `build-mac` in `qualification_only` mode, macOS 15](https://github.com/stablyai/orca/blob/2dee553d5bd4619e0766fe453b648ef79087f14f/.github/workflows/release-mac-build.yml) | `dist/mac-arm64/Orca.app` or `dist/mac/Orca.app`, `Contents/MacOS/Orca`, `Contents/Resources/bin/orca` |
| Linux    | [PR `package`, Ubuntu 24.04 with floor-compatible native builds](https://github.com/stablyai/orca/blob/2dee553d5bd4619e0766fe453b648ef79087f14f/.github/workflows/pr.yml)                  | `dist/linux-unpacked`, `orca-ide`, `resources/bin/orca-ide`                                            |

Use the build and test steps from the reference jobs on the authorized private runner, with artifact upload and publishing disabled. Set `ORCA_BACKGROUND_LAUNCH=1` for the build and smoke. For a host with the native dependencies and matching package inputs available, the local unpacked build path is

```sh
pnpm install --frozen-lockfile
pnpm --dir mobile install --frozen-lockfile
pnpm run build:release
pnpm run ensure:electron-runtime
pnpm exec electron-builder --config config/electron-builder.config.cjs --dir --publish never
node config/scripts/desktop-distribution/runtime-verification/smoke-packaged-cli.mjs "--app-dir=<package-root>"
```

The package smoke copies the bundle to a path containing spaces and checks the bundled CLI, resources and refusal of unauthenticated MCP discovery. To verify a signed or installed artifact, extract or install it on a disposable host, then use its resulting package root and both executables in the same checks.

Start the loopback synthetic provider, then start the packaged app using its absolute executable path. Use an isolated display such as Xvfb on a Linux runner without a desktop.

```sh
node tests/tools/orca-mcp-session-smoke/synthetic-provider.mjs 29731
pnpm exec tsx tests/tools/orca-mcp-session-smoke/launch-disposable-electron.mts "<disposable-profile>" 29731 29732 --app-executable "<packaged-desktop-executable>"
pnpm exec tsx tests/tools/orca-mcp-session-smoke/run.mts --disposable-profile "<disposable-profile>" --run-dir "<fresh-run-dir>" --agent codex --desktop-port 29732
pnpm exec tsx tests/tools/orca-mcp-session-smoke/run.mts --disposable-profile "<disposable-profile>" --run-dir "<same-run-dir>" --agent codex --phase bot-worker --control-cli "<packaged-cli>"
```

Run each of the first two commands in a separate shell. The disposable profile and run directory are absolute paths, and the run directory must be new. Set the disposable app's structured Codex worker option before `bot-worker`. Keep the package smoke output and JSONL from both phases along with the checkout commit, artifact identity, OS and architecture. Stop the fixture app and loopback provider when the run finishes.
