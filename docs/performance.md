# Performance and measurement

The following is one local reference run at commit `fcd24e6` on an Apple M1 Max, Node 24.16.0, ICU 78.3 and TypeScript 5.9.3. The lockfile pins the tools. Timing varies with the machine, locale data, process warmup and workload. Use the scripts to measure a change on the same machine.

```sh
pnpm build
pnpm size
pnpm bench
pnpm bench:scale
SINGLE_NAMESPACE=1 pnpm bench:scale 100000
pnpm bench:rebuild
```

## Package entry sizes

[The size check](../scripts/size.mjs) bundles each selection independently with esbuild, minified ES2022 ESM, external Fict peers, gzip level 9 and Brotli. These selections overlap. Each excludes application code and locale data. CI checks the gzip budgets and rejects build-tool imports in client code.

| Selection                                           | Raw bytes | Gzip bytes | Brotli bytes | Gzip budget |
| --------------------------------------------------- | --------: | ---------: | -----------: | ----------: |
| `createDictionary`                                  |     1,574 |        797 |          708 |       1,024 |
| `useDictionary`                                     |     2,710 |      1,332 |        1,209 |       2,048 |
| `createTranslator`                                  |     7,530 |      3,063 |        2,775 |       3,584 |
| All of `/core`                                      |    10,094 |      3,977 |        3,608 |       5,120 |
| Instance, provider and translation readers          |    18,500 |      6,864 |        6,268 |       8,192 |
| Above plus rich, format, clock and document helpers |    20,773 |      7,533 |        6,848 |       8,192 |
| Above plus hydration                                |    22,576 |      8,074 |        7,370 | Report only |
| HTTP loader alone                                   |     3,841 |      1,689 |        1,517 | Report only |

## Application sizes

The same script separately builds four HTML entry points using Vite 8.4.6 and the Fict 0.40 plugin. These figures include Fict, the example code and a single English label. They measure the combined generated JavaScript. Real transfers also depend on chunk boundaries, HTML, styles, HTTP compression and caches.

| Application              | Gzip bytes | Brotli bytes | Gzip increase over static Fict |
| ------------------------ | ---------: | -----------: | -----------------------------: |
| Static heading           |     22,148 |       20,102 |                              0 |
| Reactive signal          |     23,573 |       21,407 |                          1,425 |
| Reactive lite dictionary |     24,620 |       22,323 |                          2,472 |
| Application provider     |     30,316 |       27,532 |                          8,168 |

The lite widget added 1,047 gzip bytes over the signal control in this build. `pnpm size --packages-only` skips the application builds. `pnpm size --library-mode` is a separate diagnostic for Vite library output. Avoid using a library build as an estimate of HTML page size.

## Synchronous translation

[The runtime benchmark](../scripts/bench.mjs) prepares each implementation once, verifies matching text for 100 inputs per case, warms each reader and records seven samples of 30,000 calls. Values below are median nanoseconds per call for English. This measures text production only. The dictionary supports simple placeholders, the instance additionally resolves the active locale and namespace, and the comparison libraries have different feature sets.

| Operation          | Dictionary | Core translator | Instance | intl-messageformat 13.1.0 | i18next 27.2.17 |
| ------------------ | ---------: | --------------: | -------: | ------------------------: | --------------: |
| Label              |         11 |              11 |       99 |                        25 |           2,073 |
| Name interpolation |         41 |              90 |      173 |                       155 |           2,688 |
| Plural             |          — |             952 |    1,068 |                     1,802 |           2,385 |
| USD currency       |          — |             661 |      801 |                       997 |               — |

The script also measures creation of four compiled messages, a one-label SSR root plus serialized snapshot, client instance creation with replay and a switch between already loaded languages. The latter averaged 5.64 microseconds across 2,000 switches. It excludes DOM updates and network I/O. [The browser tests](../scripts/browser.mjs) check DOM identity, focus and data requests separately.

## Catalog scale and rebuilds

[The scale test](../scripts/scale.mjs) creates synthetic text, placeholders, plural and rich messages. It performs one project compile and checks a consumer with `tsc --extendedDiagnostics`. The consumer includes negative type assertions for invalid keys and arguments. The compiler time includes output writes. The TypeScript column comes from its own total-time diagnostic, and memory is the TypeScript process's reported usage.

| Messages | Namespaces | Compile ms | TypeScript seconds | TS MiB |
| -------: | ---------: | ---------: | -----------------: | -----: |
|    1,000 |         10 |         52 |               0.64 |    128 |
|   10,000 |         10 |         97 |               0.68 |    148 |
|   50,000 |         10 |        406 |               0.91 |    265 |
|  100,000 |         10 |        684 |               1.20 |    366 |
|  100,000 |          1 |        843 |               1.70 |    434 |

[The rebuild test](../scripts/rebuild.mjs) alternates fresh and incremental compilers in one process. It uses 400 TSX files and 20,000 messages across two locales. Each edit changes one French namespace. The script checks the updated message, reference count and single output rewrite. After the first build, six edits had median times of 287.5 ms for fresh builds and 74 ms for reused parsing. This excludes file watcher debounce, Vite propagation and browser rendering.

## Practical tuning

- Split by what a route needs. Bundle frequently co-loaded namespaces. Keep large administration catalogs out of public routes.
- Check the network waterfall before adding preloads. Complete generated catalogs already skip fallback downloads. Keep the hot set within `maxCatalogs` if you enable eviction.
- For fixed-language deployments, compare a static locale build with named message imports. For interactive switching, keep the dynamic catalog map.
- Measure the serialized snapshot and translation payloads separately from JavaScript. Pass only needed namespaces and evaluate the cost of captured Intl results.
- For release comparisons, use clean checkouts, the same Node version and the same consumer inputs. Record exact revisions and run more than one sample.
