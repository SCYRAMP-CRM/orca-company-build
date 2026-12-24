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

Read the guide before designing, testing, loading, or publishing an Orca plugin.

Use the Orca MCP server registered for this session. Discover tools and their
arguments from the session's MCP tool list. Use a connected provider's authorized
MCP tools for its data when the guide calls for them. Keep the selected host,
account, workspace and destination tied to the IDs returned by the tools.

Call `get_skill_guide` with `name: "orca-plugin-authoring"` for the full workflow. If the guide
names a reference for the current action, call the same tool with the same name
and the reference's identifier in `reference`.

If a required tool or field is unavailable, say which operation is blocked.
Treat connection and permission errors as errors. Check whether an uncertain
write landed before repeating it. Replay only when the tool documents replay
and supplies an ID. Keep the destination and payload identical.
