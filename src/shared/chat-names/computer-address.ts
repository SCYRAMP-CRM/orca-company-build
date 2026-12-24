/** The address where another computer's own Orca web page can be opened, for example
 *  `https://laptop.example.ts.net:16788`. Only the origin is kept: no path, no sign-in data. */
export function normalizeComputerAddress(input: string): string | null {
  const text = input.trim()
  if (!text) {
    return null
  }
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return null
  }
  if (url.username || url.password || !url.hostname) {
    return null
  }
  return url.origin
}

/** The page of that computer's Orca. */
export function computerOrcaUrl(address: string): string {
  return `${address}/orca`
}
