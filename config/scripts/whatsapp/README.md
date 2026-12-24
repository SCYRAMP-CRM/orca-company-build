# WhatsApp (wacrm) in Orca Dev

Orca Dev's WhatsApp page (`/?page=whatsapp`) shows wacrm, which keeps its own Supabase backend. Build does not offer the page.

`browser -> tailscale serve (tailnet only) :16795 -> wacrm-host.mjs 127.0.0.1:16795 -> next start 127.0.0.1:16796`

## Why a separate port

wacrm is a whole Next.js app with its own pages, sign-in and API, so it is run as it is rather than rewritten.
A port on the same host name shares cookies with Orca, so the host passes wacrm only its own `sb-` cookies, lets it
set only those, removes its host-wide HTTPS rule, lets only Orca Dev frame it, refuses writes from other origins and
admits only the listed Tailscale logins. The browser still sends wacrm's sign-in cookie to Orca's ports on this PC;
a separate host name would end that, and needs a change in the Tailscale admin console.

## Settings (kept outside the repository)

```json
{
  "listenPort": 16795,
  "appPort": 16796,
  "publicOrigin": "https://<pc>.<tailnet>.ts.net:16795",
  "orcaOrigin": "https://<pc>.<tailnet>.ts.net:16789",
  "allowLogins": ["<owner's Tailscale login>"],
  "appDir": "<folder of wacrm, with node_modules installed by npm ci --ignore-scripts>",
  "stateDir": "<folder for logs and the stop file>",
  "minFreeCommitGiB": 7
}
```

`tailscale serve --bg --https=16795 http://127.0.0.1:16795`, then `start-wacrm-host.ps1 -Node <node.exe> -Script <copy of wacrm-host.mjs> -Config <file>`.

It does not start by itself after the PC restarts. When `appDir\.env.local` gets its four values, or they change, the
host checks the database tables, builds wacrm and starts it. Stop it by creating `<stateDir>\stop`.
