# Orca Features

Orca Dev lists public product capabilities at `/?page=features`. The catalog reads the
same declarations as Search pages, the app rail, Settings navigation, the command
palette, the product tour, and the bot connector and app pickers. Settings entries use
the built-in panes and their search terms with empty project and bot lists.

Register changes in their owning catalog. For a capability without a registry,
declare it in a `*.feature.ts` module beside its implementation in `src/renderer/src`.
Export a default function that takes `Translate` and returns `FeatureDefinition` entries with a stable ID, public title
and description, category, and availability. Add the UI location or search terms where
they help someone find the feature. Use **Available** for a supported capability,
**Setup required** for a prerequisite, **Preview** for a trial or experimental capability,
and **Planned** for an explicitly announced capability. Update or remove that declaration
with the capability.

The ordinary web build discovers feature modules. The Dev watcher also watches
for additions and removals, and a fresh Dev generation includes the changed catalog.
During development, check coverage and URL round-trips with
`pnpm exec vitest run --config config/vitest.config.ts src/renderer/src/web/routes/web-feature-catalog.test.ts`.
