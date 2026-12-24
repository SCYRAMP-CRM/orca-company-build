# Orca plugins

Use an authorized Orca plugin tool on the exact host. Plugin inventory,
scaffolding, validation, loading, configuration, install, update, removal,
catalog management, development, and capture are separate operations. Use
their advertised schemas. If an operation is absent, report which one
cannot be done. For a build, use the `orca-plugin-authoring` guide.

## Choose and inspect the source

Resolve a catalog ID in the intended catalog, a repository and version,
a release/tag/tree URL, or an exact plugin folder on the Orca host.
Disambiguate duplicate catalog entries. An unversioned repository normally
takes the newest version tag or the default branch and pins its commit.
Check the returned publisher, repository, commit and version. For a private
repository, the execution host uses its own configured Git credentials.
It cannot prompt for credentials during installation. On
`git_auth_failed`, identify the execution host and transport. Keep
credentials out of repository URLs and tool input.

Before loading, installing, enabling or updating, inspect the declared
execution profile, new capabilities, commands, shortcuts, panels and
source. For a catalog addition, check its exact URL and branch because
a catalog controls future install and update sources.

## Approve exact access

Themes, icons, syntaxes and language packs that run no code can load
without execution approval. Code and access, including new capabilities
or a changed publisher, require the owner's permission. `approval_required`
returns the exact proposed grants and a fingerprint. Show those grants
and the source to the owner where approval is needed. Use only the
fingerprint returned for the same operation and artifact, with exact
authorization for that access. `approval_stale` requires fresh review.

Install and update check approval before changing the running version.
A pinned commit remains pinned. A tag-based install can advance to a
new release, and a branch-based install can advance to a new commit.
An update with no broadened access from the same repository can keep
approval. Report per-plugin results for bulk changes and handle each
pending fingerprint independently. Development code edits can use a
saved approval until capabilities, execution level, commands or
shortcuts change. Without approval a dev folder may be loaded but
cannot run. Catalog additions require review of their source.
Disabling, restarting, uninstalling, unloading and removing a catalog
still require user authorization for the specific operation.

When `plugin_system_disabled` is returned, the owner turns plugins on
in Settings. Turning them on grants no additional access. Use the exact
dev folder or plugin key when watching reloads or collecting logs. Keep
development capture hidden and select the intended panel, editor or
window only. Run plugin tests and checks on trusted code, since these
checks can execute it locally.

## Publish

Publish only at the user's request, under their authorized GitHub
identity. Validate the exact plugin, set its manifest version, commit,
push to the intended public owner repository, and publish the matching
`v<version>` tag. Add the `orca-plugin` topic and verify the listing.
A catalog entry's release corresponds to the committed HEAD, including
`source.path` for a plugin in a subdirectory. Obtain that entry from an
authorized release-entry tool and put it newest first in the intended
catalog. Report missing release-entry or publication capabilities
without claiming the listing shipped.
