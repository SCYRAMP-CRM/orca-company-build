---
name: orca-computer-use
description: >-
  Control a local native app or external browser window through authorized
  desktop MCP tools when programmatic access is insufficient. Prefer
  background input where the platform allows. Use the Orca tools guide for
  Orca's embedded browser.
---

# Orca Computer Use

Read the guide before controlling a visible application. Inspect permissions and the exact app or window before sending input.

Use the Orca MCP server registered for this session. Discover tools and their
arguments from the session's MCP tool list. Use a connected provider's authorized
MCP tools for its data when the guide calls for them. Keep the selected host,
account, workspace and destination tied to the IDs returned by the tools.

Call `get_skill_guide` with `name: "orca-computer-use"` for the full workflow. If the guide
names a reference for the current action, call the same tool with the same name
and the reference's identifier in `reference`.

If a required tool or field is unavailable, say which operation is blocked.
Treat connection and permission errors as errors. Check whether an uncertain
write landed before repeating it. Replay only when the tool documents replay
and supplies an ID. Keep the destination and payload identical.
