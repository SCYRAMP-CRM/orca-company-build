# Messaging and gates

Handle a complete `check_mail` batch before taking the next. Use
`reply_to_handoff` with the received message ID. Replies route back to the
original host. For a handoff to a paired server, set `on` on
`send_handoff` to that server. See reference `placement-and-remote`.

Groups such as `@all`, `@idle` and `@codex` target live workers of the
Run. A worktree group may also reach its coordinators. Use group messaging
only for intentional fan-out and only when the tool supports it. Recording
or resolving a user decision gate needs the corresponding authorized action.
Preserve the decision owner, exact Task and dependencies.
