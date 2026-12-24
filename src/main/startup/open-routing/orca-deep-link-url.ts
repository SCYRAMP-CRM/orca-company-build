import { isPluginInstallLinkArgument } from '../../../shared/plugins/catalog/plugin-install-link'
import { parseSkillShareId } from '../../../shared/skills/sharing/skill-share-link'

/** macOS open-url: claim only links Orca routes, so other schemes keep their default handling. */
export function isRoutedOrcaDeepLink(url: string): boolean {
  return parseSkillShareId(url) !== null || isPluginInstallLinkArgument(url)
}

/** Company registers `orca-company://` with the OS; the parsers read the same links as `orca://`. */
export function withOrcaLinkScheme(argv: readonly string[]): string[] {
  return argv.map((value) => value.replace(/^orca-company:/i, 'orca:'))
}
