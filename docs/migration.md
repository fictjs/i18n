# Moving existing translations to Fict

Migrate one route and its shared namespace first. Keep the original resources under version control, leave pruning off, and render both implementations against the same fixtures until the results agree. Use the [compiler](compiler.md) to check keys, tags and argument contracts.

## From i18next

The following example converts two English plural variants into one ICU message.

```json
{
  "welcome": "Hello {{name}}",
  "items_one": "{{count}} item",
  "items_other": "{{count}} items"
}
```

Write the equivalent Fict catalog in `locales/en/common.json`.

```json
{
  "welcome": "Hello {name}",
  "items": "{count, plural, one {# item} other {# items}}"
}
```

- Move each namespace into its own JSON file. Replace a scoped lookup with `useTranslations('common')` and call the result in JSX.
- Review plural and context suffixes per language. Preserve a special exact zero string with `=0` when appropriate. ICU `zero` is a grammatical category and `#` applies localized number formatting.
- Use `select` for distinct context values, keeping the fallback `other` branch explicit. Translate whole sentences. Resolve nesting references and custom postprocessors as part of the migration.
- Replace translation HTML with named tags and application-owned `Trans` components. Remove HTML-specific escaping only once the destination is a text node. Review any other rendering sinks separately.
- Adapt a backend to a catalog loader. Emit versioned JSON before using `createHttpLoader`. Convert detection and persistence to application policy with the routing and browser helpers.

## From FormatJS or an ICU catalog

Preserve stable IDs as keys. Copy message strings into locale files, or represent literal descriptors with `msg({ id, message, description })`. Register custom formats in `formats`. Verify apostrophe quoting, date and number skeletons and rich tags with `check`. The compiler uses the FormatJS parser and emits Fict's own compact data format. Recompile from source strings when migrating a precompiled AST.

Set the intended time zone explicitly. The Fict default is UTC. Compare plural, ordinal, offset and time-zone cases against your current formatter. This repository's [differential tests](../test/compiler.test.ts) show one way to compare results after a JSON round trip.

## From Lingui or a source-first workflow

Map stable message identifiers to `msg` descriptors. Preserve translator comments in `description`. Use a separate namespace for IDs whose meaning depends on context. Replace macros with normal Fict readers, put source text in literal descriptors and run `fict-i18n extract`. The extraction output includes source locations, argument kinds and references. Import target translations as JSON keyed by namespace.

If a translation platform stores PO, XLIFF or another interchange format, perform the conversion in that integration. Keep the original identifiers and review how plural forms, context and tag names are mapped. The built-in compiler reads JSON and literal source descriptors.

## Cutover checks

1. Compare key counts, namespace membership and fallbacks. Treat intentional omissions separately from accidentally dropped translations.
2. Exercise 0, 1, 2, large counts, fractions, missing selectors, RTL text, punctuation, dates at midnight and each rich tag. Test user-supplied text in the real renderer.
3. Generate declarations, run `tsc`, then enable `fict-i18n check --strict`. Review dynamic references before turning on `compiler.treeShaking`.
4. Load resources at the route boundary and test network failure, retry, cancellation and rapid switches. Keep inputs and links focused while changing languages.
5. Verify SSR in two concurrent languages and hydrate under a different browser locale and time zone. Inspect the deployed chunks and snapshot for unwanted catalogs.
6. Remove old runtime dependencies after all entry points use the new catalogs. Recheck package sizes, page transfers and the single Fict runtime installation.
