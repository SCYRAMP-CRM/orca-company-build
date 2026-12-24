---
name: orca-emulator-android
description: >-
  Drive an Android emulator or connected device in Orca's emulator pane with
  authorized MCP tools. Use for gestures, buttons, app install and launch,
  permissions, accessibility and logcat. Build the APK with Gradle first.
license: Apache-2.0
---

# Orca Emulator (Android)

Read the guide before selecting an Android emulator, opening an app, or sending input.

Use the Orca MCP server registered for this session. Discover tools and their
arguments from the session's MCP tool list. Use a connected provider's authorized
MCP tools for its data when the guide calls for them. Keep the selected host,
account, workspace and destination tied to the IDs returned by the tools.

Call `get_skill_guide` with `name: "orca-emulator-android"` for the full workflow. If the guide
names a reference for the current action, call the same tool with the same name
and the reference's identifier in `reference`.

If a required tool or field is unavailable, say which operation is blocked.
Treat connection and permission errors as errors. Check whether an uncertain
write landed before repeating it. Replay only when the tool documents replay
and supplies an ID. Keep the destination and payload identical.
