# Low-level topology

Custom agent process arguments or terminal layouts need an authorized Orca
terminal creation and readiness tool, followed by a supervised attach
operation. Create the terminal in the exact workspace, wait with a bounded
timeout until its agent is ready, then use `dispatch_task` from an authorized user coordinator session with its Task, Run and exact terminal handle. For supervised adoption of a pre-existing agent, require a tool that supports that mode. If the
terminal or chat already exists, attach the exact Task and existing handle.
Do not launch a second agent in its place or send a raw terminal prompt to
simulate an attached Dispatch. Report any missing attach or readiness tool.
