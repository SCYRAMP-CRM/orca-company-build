---
name: orca-cli
description: >-
  Operate Orca workspaces, chats, agents, handoffs, terminals and embedded
  browser through authorized MCP tools. Use when the user asks about Orca
  worktrees, folder workspaces, agent messages, automations or Orca's browser. Use for opening, testing or capturing local and external pages in Orca unless the user or project specifies another browser tool. Use the
  orchestration skill when work needs supervision and a result back.
---

# Orca tools

Use Orca's MCP tools when the task depends on Orca's workspaces, chats, agents, or built-in app state.

Use the Orca MCP server registered for this session. Discover tools and their
arguments from the session's MCP tool list. Use a connected provider's authorized
MCP tools for its data when the guide calls for them. Keep the selected host,
account, workspace and destination tied to the IDs returned by the tools.

Call `get_skill_guide` with `name: "orca-cli"` for the full workflow. If the guide
names a reference for the current action, call the same tool with the same name
and the reference's identifier in `reference`.

If a required tool or field is unavailable, say which operation is blocked.
Treat connection and permission errors as errors. Check whether an uncertain
write landed before repeating it. Replay only when the tool documents replay
and supplies an ID. Keep the destination and payload identical.
