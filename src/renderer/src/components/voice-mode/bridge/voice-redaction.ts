// The one redaction every text leaving the bridge passes through (shared brief 3.5).

export const VOICE_REDACTED = '[redacted]'

const SECRET_PATTERNS: readonly RegExp[] = [
  /orca:\/\/pair\S*/gi,
  /#pairing=\S*/gi,
  /\bsk-ant-[A-Za-z0-9_-]+/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\bdcap_[A-Za-z0-9_-]+/g
]

// Base64 (standard and URL-safe) or hex alphabet, unbroken.
const LONG_RUN = /[A-Za-z0-9+/_=-]{40,}/g
const HEX_ONLY = /^[0-9a-fA-F]+$/

/** A long run is a token when it is hex, or mixes letters and digits: a long word or a slash path
 *  of plain names is not. */
function looksLikeToken(run: string): boolean {
  return HEX_ONLY.test(run) || (/\d/.test(run) && /[A-Za-z]/.test(run))
}

export function redactVoiceText(text: string): string {
  let out = text
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, VOICE_REDACTED)
  }
  return out.replace(LONG_RUN, (run) => (looksLikeToken(run) ? VOICE_REDACTED : run))
}
