// Other stores that live in the bots items file (Agents) register here, so closing the bots stores closes them too.
const closers = new Set<() => void>()

export function runBotsDbClosersOnClose(close: () => void): void {
  closers.add(close)
}

export function runBotsDbClosers(): void {
  for (const close of closers) {
    close()
  }
}
