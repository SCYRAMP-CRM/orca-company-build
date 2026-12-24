---
name: orca-per-workspace-env
description: >-
  Set up, review, debug, or validate an Orca per-workspace environment recipe: the
  on-demand, disposable runtime (cloud sandbox, VM, SSH host, or local container)
  Orca creates fresh for each workspace. Use to stand up a new recipe end to end,
  fix an `environmentRecipes` entry in `orca.yaml`, scaffold provider lifecycle
  scripts, or resolve a recipe validation failure. Use `orca-cli` for
  ordinary worktree and workspace creation with no recipe involved.
---

# Per-workspace environments

Read the guide before editing or provisioning a per-workspace environment recipe.

Use the Orca MCP server registered for this session. Discover tools and their
arguments from the session's MCP tool list. Use a connected provider's authorized
MCP tools for its data when the guide calls for them. Keep the selected host,
account, workspace and destination tied to the IDs returned by the tools.

Call `get_skill_guide` with `name: "orca-per-workspace-env"` for the full workflow. If the guide
names a reference for the current action, call the same tool with the same name
and the reference's identifier in `reference`.

If a required tool or field is unavailable, say which operation is blocked.
Treat connection and permission errors as errors. Check whether an uncertain
write landed before repeating it. Replay only when the tool documents replay
and supplies an ID. Keep the destination and payload identical.
