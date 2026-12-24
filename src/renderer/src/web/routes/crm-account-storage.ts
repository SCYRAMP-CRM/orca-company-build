const SCOPE_PATTERN = /^[a-f0-9]{64}$/

let currentScope: string | null = null

export function setCrmAccountStorageScope(scope: string | null): void {
  if (scope !== null && !SCOPE_PATTERN.test(scope)) {
    throw new Error('Invalid CRM account storage scope')
  }
  currentScope = scope
}

export function crmAccountStorageScope(): string | null {
  if (
    typeof document === 'undefined' ||
    document.querySelector('meta[name="orca-crm-gated"][content="dev"]') === null
  ) {
    return null
  }
  if (!currentScope) {
    throw new Error('CRM account storage is unavailable before identity verification')
  }
  return currentScope
}

export function scopedCrmStorageKey(key: string): string {
  const scope = crmAccountStorageScope()
  return scope ? `orca.crm.account.${scope}.${key}` : key
}
