/** Who the server decided the caller is. Derived from the transport and server-side bindings, never sent. */
export type AgentsWhoami = {
  /** This worker supports read-only instance lookup and never imports bots or issues through Quick. */
  quickReadOnly?: true
  userId: string
  organizationId: string
  displayName: string
  /** `owner` may bind users and run the legacy mapping; `member` is every other bound user. */
  role: 'owner' | 'member'
}
