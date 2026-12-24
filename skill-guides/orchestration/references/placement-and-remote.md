# Placement and remote execution

Folder workspaces are valid current or existing targets. New-child and
new-top-level placement use Git. A multi-repo folder can supply a parent,
but a new Git child needs the exact Git project. Existing workspace work
uses its exact workspace selector without a separate project target.

## Which machine

If the user already named a machine for the project, use it. If the exact
workspace is already known, use its host. If you are working inside the
project without a different-host request, start locally. When placement
needs a search, use an authorized host inventory and
`list_project_host_setups` for this machine and each paired server.
`list_projects` alone identifies
projects only on the current runtime. Use stable project identity rather
than matching names that can collide. A usable new Git target needs a
ready setup, a repo ID, Git kind and a local checkout on that host. An
SSH row without a directly usable checkout is insufficient.

- If the chosen machine cannot be checked or its project is not usable,
  report it and keep the user's choice. Never substitute another.
- Keep the Run's previous placement when usable and local has not become
  available. Prefer a usable local setup when no prior placement wins.
- If the project is registered here but not usable, report that gap.
- When local has no setup and exactly one paired server is usable, use
  that server. Ask the user if more than one paired server is usable.
- A failed, incomplete or refused inventory leaves that host unchecked.
  If none is known usable and a server is unchecked, report why and ask
  before assuming absence. If no host has the project and all answered,
  report that the project is not set up.
- For a retry, consider only the original paired host or this machine
  once the attempt is settled.

Use the selected host's repo ID, path, and exact workspace. Never reuse an
identifier from a different machine. If several usable checkout rows
remain, use one the user or Run already selected, else ask. A coordinator
can choose remote placement. A dispatched worker asks its coordinator.

Use `start_worker` with `on` for a selected paired server. For new Git work on that server, include its exact `repo` selector and the intended `worktree` mode. Preserve `name`, `baseBranch` and `setup` when requested. Remote current requires an existing exact
workspace selector. A remote child may fall back to top-level on an
older host, which the receipt reports. If the requested server, project,
setup or parent fields are absent, report the specific gap. Record the
machine and reason in the spec for a new task, or with the Dispatch ID
for an existing task. The worker only has that host's files, credentials
and agents. Name the needed commit and keep local-only paths and secrets
out of its spec.

## Remote mail

Address a remote worker by its Dispatch, never by its terminal handle.
Use `send_handoff` with `on` for ordinary handoff mail to a paired server
and the exact chat, bot or terminal mailbox. Pass item and chat selection
when applicable. Use `reply_to_handoff` with the original ID and
`check_mail` in your own mailbox. Use `escalate_worker` and `finish_worker` from the assigned Dispatch with its exact Task and Dispatch IDs. Gates and heartbeat require their own actions.
If the server refuses delivery or does not support server mail, report
the refusal instead of switching identities or hosts.
