export type HomeDisplay = { ordinal: number; prefix: string }

export const HOME_PREFIX_LIMIT = 120

/** Single line, NFC, bounded by code points so non-BMP letters cost one each. */
export function normalizeHomePrefix(raw: string): string | null {
  if (raw.length > 1024) {
    return null
  }
  const value = raw.trim().normalize('NFC')
  if (!value) {
    return ''
  }
  if (
    /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(value) ||
    !/[^\p{Default_Ignorable_Code_Point}\p{White_Space}\p{M}]/u.test(value) ||
    Array.from(value).length > HOME_PREFIX_LIMIT
  ) {
    return null
  }
  return value
}

export function homeNumber(ordinal: number): string {
  return `Home ${ordinal}`
}

export function homeDisplayName(home: HomeDisplay | undefined, fallback: string): string {
  return home?.prefix ? `${home.prefix} · ${homeNumber(home.ordinal)}` : fallback
}
