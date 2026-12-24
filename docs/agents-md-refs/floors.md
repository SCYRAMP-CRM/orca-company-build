# Floors

A **Floor** is the container that groups workspaces, their chats and the bots assigned to it. Older
versions of Orca call it a **Project**. This page records what changed, what did not, and how old
and new versions keep working together.

The **CRM Project** in SamCRM is a different record. It keeps its name, its ids and its storage.
A Floor and a CRM Project are never matched by name. Any link between them is a stored pair of
ids, owned on the CRM side.

## What stayed the same

- A Floor keeps its Project id. Ids are opaque strings (`repo:<repo id>`, `github:owner/repo`,
  `git:host/path` or a UUID) and are never derived from a name.
- Membership: a Floor lists its repositories and folders in `members` and `sourceRepoIds`. A workspace
  belongs to a Floor through its repository id (`projectMatchesRepo`). A bot is assigned by its
  `projectId`, which is a Floor id.
- Access: unchanged. There is no per-Floor permission and no new sign-in. Server sign-in, grants and
  hidden-floor visibility apply as before.
- Chats, drafts, history, links and object storage paths are not touched.

## Names and where each one lives

| Surface | Floor name | Legacy name | Today |
| --- | --- | --- | --- |
| Screens, help, docs | Floor, Floors | Project, Projects | Floor (English). Other languages use their own Floor term, awaiting native review. |
| Shared types | `Floor`, `FloorGroup`, `FloorId` in `src/shared/floor` | `Project`, `ProjectGroup` | Floor names are aliases of the Project types. |
| RPC methods | `floor.*`, `floorGroup.*`, `floorHostSetup.*` | `project.*`, `projectGroup.*`, `projectHostSetup.*` | Both are accepted; the Project ones are registered. |
| RPC keys | `floorId`, `floorGroupId`, `floorHostSetupId` | `projectId`, `projectGroupId`, `projectHostSetupId` | Either is read; a call naming two different ids is refused. |
| CLI | `orca floor …`, `--floor` | `orca project …`, `--project` | Both work. |
| Saved profile | `floors`, `floorGroups`, `floorHostSetups` and `floor*` keys inside repos, floor host setups, groups, workspaces, automations and bots | `projects`, `projectGroups`, `projectHostSetups`, `project*` keys | Read either; always saves the legacy spelling. |
| Terminal refusal text | `Floor runtime requires repair…` | `Project runtime requires repair…` | Read either; sends the Project one. |
| CRM chat-name copy | not changed | `project_name` column | Not changed. No SamCRM change. |
| Deep links, mobile relay (`mobileRelay.projectSections`), IPC channels, DOM data attributes | not changed | as before | Left as they are; same app version on both ends. |

Not renamed on purpose: GitHub Projects, Linear and Jira projects, Google Cloud and Gemini
projects, Composio and Supabase projects, `.claude/projects` style provider folders, `tsconfig`
projects, the word *projection*, user-typed names and workspace paths.

## Older and newer versions together

- An older client talking to a newer server works: the Project names are still registered.
- A newer client talking to an older server works: `createFloorRpc` in `src/shared/floor` sends the
  Project names and keys until the server is known to run Floor names.
- A profile written by a newer version is read by an older one, because the newer version saves the
  legacy spelling. A profile that was converted to the Floor spelling on purpose is read by the newer
  version only; roll it back first if an older build must open it.

## Moving a profile between spellings

Use an exported profile document, not the live database.

```
node config/scripts/floors/migrate-profile-floor-shape.mjs --in profile.json --to floor --check
node config/scripts/floors/migrate-profile-floor-shape.mjs --in profile.json --to floor --in-place
node config/scripts/floors/migrate-profile-floor-shape.mjs --in profile.json --to legacy --in-place
```

`--check` writes nothing and prints record counts. `--in-place` keeps `profile.json.pre-<to>.bak`
first and refuses if that backup exists. The script stops if a record count would change. Running it
twice gives the same bytes; converting to Floor and back gives the original bytes.

## Languages

English is the source. The ten other catalogs (German, Spanish, French, Japanese, Korean, Portuguese,
Russian, Turkish, Simplified and Traditional Chinese) carry their existing translations with the
language's Floor term in place of its word for Project:

| Language | Floor term | Note |
| --- | --- | --- |
| German, French, Spanish, Portuguese | Floor / floor, plural Floors / floors | Kept as the product term, like Worktree; German compounds are hyphenated (Floor-Einstellungen). |
| Turkish | Floor with Turkish suffixes (Floorlar, Floor'u) | Product term, like Worktree. |
| Russian | этаж (same gender as проект, so adjectives still agree) | All cases and plurals mapped. |
| Japanese | フロア | |
| Korean | 플로어 | |
| Simplified Chinese | 楼层 | |
| Traditional Chinese | 樓層 | |

A test (`src/renderer/src/i18n/floor-locales.test.ts`) checks that every translated Floor string keeps
its placeholders and tags, names a Floor, and leaves no old Project word, and renders German, Japanese
and Russian (with plurals) through the real translator. Strings about CRM Projects and other products'
projects were not touched.

Awaiting native review: the terms above are a mechanical swap inside the earlier human translations,
not a fresh translation. 41 Floor strings (33 old keys that were never translated, mostly the web Features and Moving Parts text, and 8 newer
keys) have no translation in any language and show English. A handful per language is translated with a
different word and was left as it was (German 7, Portuguese 5, Russian 4, French, Spanish, Turkish,
Japanese, Korean and Simplified Chinese 3 each, Traditional Chinese none). The English-keyed lookup
tables under `config/scripts/locale-catalog` still hold the old English sentences and need the
translators' pass.

### Counts

English changed 647 catalog keys (including `_one` and `_other` plural forms). 614 of them were translated in
every language, so 614 entries per language were restored. Spanish, French and Portuguese carry 14 more plural
siblings (`_many`), and Russian 28 more (`_few`, `_many`); those were dropped and restored with the others, so a
language's restored total is 614 plus its extra plurals. No language lost or gained a key: entries before and now
are equal.

| Language | Entries before | Entries now | Floor strings translated | Plural siblings restored | Values that changed |
| --- | --- | --- | --- | --- | --- |
| de | 27443 | 27443 | 614 | 0 | 607 |
| es | 28027 | 28027 | 614 | 14 | 625 |
| fr | 28027 | 28027 | 614 | 14 | 625 |
| ja | 27446 | 27446 | 614 | 0 | 611 |
| ko | 27446 | 27446 | 614 | 0 | 611 |
| pt | 28027 | 28027 | 614 | 14 | 623 |
| ru | 28608 | 28608 | 614 | 28 | 638 |
| tr | 27446 | 27446 | 614 | 0 | 611 |
| zh | 27446 | 27446 | 614 | 0 | 611 |
| zh-Hant | 27446 | 27446 | 614 | 0 | 614 |

"Values that changed" is lower than the restored total where a translation had no Project word to swap.

### Catalog generation keeps them

`sync:localization-catalog`, `sync:localization-runtime-catalog` and `sync:mobile-localization` change nothing
in a copy of this tree. The whole-catalog repair (`config/scripts/locale-catalog/repair-locale-catalog.mjs`, run
for Spanish, Japanese, Korean and Chinese on a private copy) keeps every Floor string's Floor term, placeholders and
plural keys, apart from one Korean string it already rewrote before Floors existed. The English-keyed override
tables and the catalog-key override tables were re-keyed to the Floor wording so the repair does not bring the old
Project words back. `config/scripts/locale-catalog/locale-floor-repair.test.mjs` checks this. Two Korean bootstrap
tests in the same folder fail on the untouched base as well.

### The three key sets

- **647 changed English keys**: catalog keys whose English text changed from Project to Floor.
- **614 previously translated**: the part of those 647 that every language had translated. All ten languages have the
  same 614, so 614 entries per language were restored (plus the extra plural siblings above).
- **33 changed but never translated**: 647 minus 614. No language had them before, so they show English both before
  and now; nothing was dropped for them.
- **654 English entries now contain the word Floor**: 646 from the 647 (one changed entry no longer contains the word)
  plus 8 keys that did not exist at the base.
- **41 absent in every language**: the 33 above plus those 8 new keys (Agents status, the Floors and CRM Projects
  comparison, the sidebar grouping caption and the Floors line). None of the 41 is an old key that was translated
  before, and none was removed by this work.

The one Korean string that a catalog repair rewrites (`SidebarWorkspaceOptionsMenu.activeRuntimeHost`, from
"새 프로젝트 기본값" to "활성 서버") is the same rewrite the repair makes on the untouched base. It is a known
rewrite, not a Floors regression, and the repair test lists it by key.
