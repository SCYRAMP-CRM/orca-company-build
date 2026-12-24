// What leaves this computer in an issue's text: no passwords or keys that look like ones, and no Windows user name.

const SECRET_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(?:sk|rk|pk)-[A-Za-z0-9_-]{20,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{30,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  // A connected computer's own code.
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[A-Za-z0-9_-]{32,}/g,
  /\b(?:postgres(?:ql)?|mongodb(?:\+srv)?|mysql|redis|amqp):\/\/[^\s:@/]+:[^\s@/]+@[^\s"')]+/g,
  /\b(?:password|passwd|secret|access[_-]?token|auth[_-]?token|api[_-]?key)["']?\s*[:=]\s*["']?[^\s"',;]{8,}/gi
]

export const HIDDEN_SECRET = '[hidden: looks like a password or key]'

export function redactForCrm(text: string): { text: string; secrets: number } {
  let secrets = 0
  let out = text
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, () => {
      secrets += 1
      return HIDDEN_SECRET
    })
  }
  out = out
    // An attached file is named by its path here; the file itself does not go.
    .replace(
      /^@.*[\\/](?:agent-session-attachments|attachments)[\\/].*$/gm,
      '(file kept on the computer)'
    )
    .replace(/((?:\b[A-Za-z]:|\/[a-z])[\\/]+Users[\\/]+)[^\\/\r\n"']+/g, '$1…')
  return { text: out, secrets }
}
