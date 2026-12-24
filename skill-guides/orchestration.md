---
name: orchestration
description: >-
  Coordinate supervised Orca workers through MCP. Use for named agents,
  parallel work, task dependencies, decision gates, and dispatched-worker
  ask, reply and finish. Use orca-cli for a one-way handoff.
---

# Orca orchestration

When dispatched, follow the Task and Dispatch context. Use
`ask_coordinator` with your question and any explicit coordinator target,
then end your turn so Orca can wake you with the answer. Read a missing dispatch brief with `get_dispatch_brief` and the exact Dispatch. Use `update_task_progress` for a passive note and `escalate_worker` with the exact Task and Dispatch when the coordinator must unblock you. Use
`finish_worker` with the exact `taskId`, `dispatchId`, `outcome` and
summary `body` once. Report completed investigations with failing checks
as succeeded, with the failures named. Mark failed when the assigned work
could not be finished. Say what you did, what you found and what remains.
End your turn when the report confirms.

## Start and place work

Use `start_worker` with a saved task or a self-contained spec, `worktree`
and the installed `agent` ID. Include target, change, constraints, edit
scope, deliverable and verification. Add `model` and `effort` when named.
When describing effort use the dispatch's setting, since numeric provider
values are not percentages. Choose the agent the user named, or your own
agent type on the same host. Confirm availability when using a different
SSH, WSL or paired host. A readiness timeout alone does not prove start
failed safely.

Use `current` for the same workspace. Use an exact existing workspace
selector when continuing work there. Coordinate with a live worker
already there, and leave unrelated active workspaces alone. New children
and top-level checkout modes need Git. Folder projects stay in current
or an existing workspace. For a child or top-level Git workspace, use `new-child` or `new-top-level`. Specify `repo` for a deliberate external project or remote Git creation, and preserve any requested `name`, `baseBranch` and `setup` decision. Require an explicit Git
target when a native folder supplies only lineage. If the tool schema
lacks the requested project, name, host or parent choice, report the
placement gap. For remote work, select the host first and pass `on` with
that server. End a placement-specific task spec with
`Placement: <machine> (<kind> <id>), <reason>.`

Start independent workers in groups of up to about four. Then end your
turn while Orca wakes you for results. Follow any next action the receipt
gives. If a start fails, inspect its failed stage and use the recovery
reference. Never invent a replacement ID or retry a failed start as
fresh while the original outcome is uncertain.

## Mail and supervision

Use `list_workers` to list workers by Run, with `includeRemote` when needed, and follow its pagination.
Use `show_worker` with the exact `dispatch` to inspect state and
liveness. Use `read_worker` for recent output. Use `check_mail` only
when acting on an Orca wake or deliberately reading your own mail.
Its peek option preserves unread state. Acknowledge the returned delivery ID with `ack` after handling the batch. A polling script can take mail
and prevent a wake. Use `reply_to_handoff` with the received message ID
and answer only the question. Ask the user before answering a decision
that is theirs to make.

Use `send_handoff` with the exact `dispatch:<id>` mailbox, subject, body and supported message type to steer or follow up on a worker. A follow-up to a settled
worker creates new work. Use `read_worker` for evidence, never the
worker's terminal or a second concurrent checkout. Use
`stop_worker` when a guarded stop is warranted and verify the outcome.
Silence and unverifiable liveness prove neither process exit nor safe
retry. A fenced attempt and an ended session are distinct from a proven
process exit.

For other bots, a handoff asks them to act. A passive item note never wakes
them. Send a reply to the waiting message when answering it. A reply can
be followed by another reply with the later result. Use exact item and
chat destinations and the referenced message ID where supported.
Use `send_handoff` with `type: "question"` or `type: "status"` as appropriate. Interrupt, decision-gate and inbox-history actions need their own authorized tools.

## Settlement

A worker report settles its Task. A report can name failing evidence or
open blockers. Use that evidence to decide whether dependent work can
start. When all workers settle, report each outcome, evidence and
remaining blocker. Rerun checks only to resolve a gap or contradiction.

Closed workers may be reopened for a follow-up. A user who wants to keep
using a worker chat needs `keepOpen` on `start_worker` or `keep_worker_open` on the exact Dispatch. Closing a worker can close its
setup and startup terminals as well as terminals it created. Preserve
those the user keeps. Use the teardown reference if release or process
exit is uncertain.

## References

Use `get_skill_guide` with `name: "orchestration"` and the relevant
`reference`.

| Situation                                         | Reference              |
| ------------------------------------------------- | ---------------------- |
| Task dependencies and several Runs                | `coordinator-loop`     |
| Machine, host, project and workspace selection    | `placement-and-remote` |
| Replies, groups and decision gates                | `messaging-and-gates`  |
| Failed or unknown workers                         | `recovery-and-cleanup` |
| Settlement, session close and proven process exit | `worker-teardown`      |
| Several independent workers                       | `parallel-start`       |
| Custom process arguments or terminal layout       | `low-level-topology`   |
