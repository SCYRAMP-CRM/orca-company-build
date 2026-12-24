# Orca's MCP

Orca's own MCP server and every tool definition live in `orca-control/`. The other files here
serve the MCP servers a user adds.

The headless server build puts it in `out/mcp/`:

- `orca-control-server.js` is the server the host starts for a chat.
- `orca-control-tools.json` lists the tools of that build, for an owner and for a bot.

To check an installed update, look for both files in the release's `out\mcp\` folder.
