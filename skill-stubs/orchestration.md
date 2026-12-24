# Orca orchestration

Use Orca workers for supervised work and report-back. When dispatched, ask your coordinator through Orca mail and finish the exact Task and Dispatch once. Use `orca-cli` for a one-way handoff.

<!-- shared: access -->

Call `get_skill_guide` with `name: "orchestration"` for the full workflow. If the guide
names a reference for the current action, call the same tool with the same name
and the reference's identifier in `reference`.

<!-- shared: recovery -->
