---
name: orchestration
description: >-
  Coordinate supervised Orca workers through MCP. Use for named agents,
  parallel work, task dependencies, decision gates, and dispatched-worker
  ask, reply and finish. Use orca-cli for a one-way handoff.
---

# Orca orchestration

Use Orca workers for supervised work and report-back. When dispatched, ask your coordinator through Orca mail and finish the exact Task and Dispatch once. Use `orca-cli` for a one-way handoff.

Use the Orca MCP server registered for this session. Discover tools and their
arguments from the session's MCP tool list. Use a connected provider's authorized
MCP tools for its data when the guide calls for them. Keep the selected host,
account, workspace and destination tied to the IDs returned by the tools.

Call `get_skill_guide` with `name: "orchestration"` for the full workflow. If the guide
names a reference for the current action, call the same tool with the same name
and the reference's identifier in `reference`.

If a required tool or field is unavailable, say which operation is blocked.
Treat connection and permission errors as errors. Check whether an uncertain
write landed before repeating it. Replay only when the tool documents replay
and supplies an ID. Keep the destination and payload identical.
