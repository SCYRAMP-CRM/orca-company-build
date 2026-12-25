# Orca Company

Orca Company runs on your own Windows PC and opens in your browser. You clone this repository and start it; there is no installer.

## What each PC needs

- Windows 10 or 11, 64-bit (x64).
- [Git for Windows](https://git-scm.com/download/win), on your `PATH`. It is used to clone and to update.
- A current web browser.
- About 1 GB of free disk space.
- The coding agent you want to use, installed and signed in on that PC: for example [Claude Code](https://docs.anthropic.com/en/docs/claude-code) or the Codex CLI. Orca Company does not include them or their sign-ins.

Node.js is not needed: the runtime is included. No GitHub sign-in is needed to clone this public repository.

## Start it

In PowerShell, in a short folder path such as your user folder:

```powershell
git clone https://github.com/SCYRAMP-CRM/orca-company-build.git
Set-Location orca-company-build
.\laptop\Start.cmd
```

Your browser opens Orca Company. Keep the terminal window open while you work. The local address is `http://127.0.0.1:17788/orca`, reachable from this PC only. If the port is taken, start with another one: `.\laptop\Start.cmd -Port 17790`.

To stop it, press Ctrl+C in that window.

## Update

In Orca Company, open **Update**, select **Check for updates**, then **Update**. It fetches only from this repository and restarts the local server. Finish running chats and terminal work first.

By hand:

```powershell
git pull --ff-only
.\laptop\Start.cmd
```

Updating needs a clean checkout on the `main` branch: do not edit files inside this folder.

## See your other computer's chats

On the Orca screen, sign in with your CRM account in the sidebar, under the Floor list. It lists the chats that your other computers keep in the CRM, grouped by computer and Floor, and keeps the list up to date.

- Signing in only reads the list. Nothing from this PC is sent.
- Your password is not saved. The sign-in is kept in memory until Orca Company restarts; then sign in again.
- To open a chat, press **Address** next to its computer and enter the address where that computer's Orca opens in a browser on this PC. It is stored on this PC only.

## Where your data is

- Orca Company's own data: `%LOCALAPPDATA%\OrcaCompanyLaptop\`.
- Its hook scripts and settings: `.orca-company` in your user folder.
- Coding agents keep their own settings in their own folders (for example `.claude` and `.codex`), which every app on the PC shares.

It can run on a PC that also has standard Orca. When standard Orca is detected, Orca Company does not add its own agent status hooks.

## Source

The source of this release is in this repository. See `LICENSE`. Orca Company is based on [Orca](https://github.com/stablyai/orca).

`laptop/RELEASE.json` records the source revision and platform. `laptop/SHA256SUMS` records the hash of every bundled file.
