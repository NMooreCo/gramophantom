# Tooling Notes: Catalog API

## Versions

Recorded 2026-11-20 from `npm ls` and `npm view`.

Installed before this spec: `fast-check` 4.10.2, `typescript` 7.0.2, `vitest` 5.1.0.

| Package | Version | Notes |
| --- | --- | --- |
| `vitest` | 5.1.0 | Unchanged. |
| `@cloudflare/vitest-plugin` | 1.9.0, exact pin | Peer range `vitest: ^4.1.0 \|\| ^5.0.0`, which accepts 5.1.0. |
| `cf` | 1.0.0-rc.2, exact pin | `npm view cf version` and the `latest` dist-tag both give this release candidate. It is the only published tag. |
| `@cloudflare/vite-plugin` | 2.0.0-rc.3, exact pin (changed in task 7.7 from 1.70.1) | Peer range `vite: ^7.0.0 \|\| ^8.0.0`; no Wrangler peer. Version 1.70.1 loads only Wrangler config files and does not read `cloudflare.config.ts`; only 2.x does. See "Task 7 notes". |
| `vite` | 8.3.8 | Inside the Cloudflare plugin's range. |
| `@vitejs/plugin-react` | 6.3.0 | Peer `vite: ^8.0.0`, so it needs Vite 8. |
| `react` | 19.3.1 | |
| `react-dom` | 19.3.1 | |
| `tsx` | 4.23.15 | Runs the Node scripts. |

All of these are installed with exact versions (no caret or tilde).

Wrangler note: `@cloudflare/vite-plugin` lists `wrangler` as a peer dependency. A peer package is a library, not a Wrangler config file, so the rule "no Wrangler config file" still holds. Task 1.4 records whether npm installs it automatically.

### `@cloudflare/vitest-plugin` configuration API

Source: [Vitest integration configuration](https://developers.cloudflare.com/workers/testing/vitest-integration/configuration/) (last updated 18 November 2026).

- `cloudflareTest(options)` is a Vite plugin placed in the `plugins` array of a `vitest/config` `defineConfig`. It also accepts an optionally async function returning options, and that function receives `{ inject }`.
- `config: true` loads the entry point, compatibility settings, bindings, triggers and exports from `cloudflare.config.ts` at the project root. A string is a path relative to the root. It cannot be combined with `wrangler`. The mode is `test` unless `vitest --mode` says otherwise.
- `main` overrides the entry point. `miniflare` is merged over the config file, and its values win. Without a compatibility date in the config, tests use the latest locally available date.
- `readD1Migrations(path)` returns the migrations ordered by number, each split into single queries. The documented pattern passes them through `miniflare.bindings.TEST_MIGRATIONS` and applies them in a setup file with `applyD1Migrations()`.
- Tests that need workerd use `cloudflareTest` in a project's own `plugins`; a Node-only project does not use it.

## CLI help

Captured from `cf` 1.0.0-rc.2 with `npx cf <command> --help`. Every command prints the same banner and the same "Global flags" block, shown once here and left out of the per-command text below:

```
Global flags
  -q, --quiet       Suppress non-essential output     [boolean] [default: false]
  -z, --zone        Zone ID or domain name (overrides CLOUDFLARE_ZONE_ID)
      --profile     Use a specific auth profile
  -m, --mode        Mode used to evaluate project configuration
      --local       Use local resource simulations    [boolean] [default: false]
      --persist-to  Directory holding local persisted state (default:
                    .cloudflare/state next to cloudflare.config.ts)
  -h, --help        Show help
  -v, --version     Show version number
```

### `cf d1 raw <database-id>`

```
Execute a SQL query against a D1 database and return result rows as arrays
rather than objects. This is a performance-optimized version of the /query
endpoint.
Positionals
  database-id  D1 database identifier (UUID).                [string] [required]
Options
      --params   The params field                                        [array]
      --sql      Your SQL query. Supports multiple statements, joined by
                 semicolons, which will be executed as a batch.         [string]
      --batch    The batch field. Provide as a JSON array of objects or
                 @path/to/file.json. Shape: [{"sql": string, "params"?:
                 [string]}]. ? marks optional keys.                     [string]
      --dry-run  Validate and show what would happen without executing
      --body     A single query object or a batch query object          [string]
```

### `cf d1 migrations apply <database>`

```
Apply any unapplied D1 migrations
Positionals
  database  D1 database ID                                   [string] [required]
Options
      --dry-run  Parse arguments and show the command without executing it
      --dir      Directory containing migration files (default: ./migrations)
      --pattern  Glob for discovering migration files under --dir. Defaults to
                 "<dir>/*.sql"; Drizzle's nested layout uses
                 "<dir>/*/migration.sql"
      --table    Table recording applied migrations
                                             [string] [default: "d1_migrations"]
```

### `cf r2 objects put <object-key>`

```
Uploads an object to an R2 bucket. The object body is provided as the request
body. Returns metadata about the uploaded object. The maximum upload size for
this endpoint is 300 MB.
Positionals
  object-key  The key (name) to assign to the object. May contain slashes for
              path-like keys. ...                            [string] [required]
Options
      --bucket-name          Name of the bucket.             [string] [required]
      --cf-r2-jurisdiction   Jurisdiction where objects in this bucket are
                             guaranteed to be stored.                   [string]
      --content-type         The MIME type of the object being uploaded.[string]
      --content-length       The size of the object body in bytes.      [string]
      --cf-r2-storage-class  Storage class for this object. Overrides the bucket
                             default.                                   [string]
      --dry-run              Validate and show what would happen without
                             executing
      --body                 The object body to upload.                 [string]
      --file                 Path to a file to upload as the request body
                                                                        [string]
```

### `cf r2 objects get <object-key>`

```
Retrieves an object from an R2 bucket. Returns the object body along with
metadata headers.
Positionals
  object-key  The key (name) of the object to retrieve. ...  [string] [required]
Options
      --bucket-name         Name of the bucket.              [string] [required]
      --cf-r2-jurisdiction  Jurisdiction where objects in this bucket are
                            guaranteed to be stored.                    [string]
      --if-none-match       Returns the object only if its ETag does not match
                            the given value.                            [string]
      --if-modified-since   Returns the object only if it has been modified
                            since the specified time. (HTTP-date)       [string]
      --dry-run             Validate and show what would happen without
                            executing
      --text                Decode the response body as UTF-8 text instead of
                            writing raw bytes         [boolean] [default: false]
```

### `cf r2 objects list`

```
Lists objects in an R2 bucket. Returns object metadata including key, size,
etag, last modified date, HTTP metadata, and custom metadata.
Options
      --bucket-name         Name of the bucket.              [string] [required]
      --per-page            Maximum number of objects to return per page.
      --prefix              Restricts results to only those objects whose keys
                            begin with the specified prefix.
      --delimiter           A single character used to group keys. ...
      --cursor              Pagination cursor received from a previous List
                            Objects call.
      --start-after         Returns objects with keys that come after the
                            specified key in lexicographic order.
      --cf-r2-jurisdiction  Jurisdiction where objects in this bucket are
                            guaranteed to be stored.
      --dry-run             Validate and show what would happen without
                            executing
```

### `cf workers types`

```
Generate types from cloudflare.config.ts
Options
      --dry-run          Parse arguments and show the command without executing it
      --include-runtime  Include Cloudflare Workers runtime types
                                                       [boolean] [default: true]
```

### `cf dev [implArgs..]`

```
Run the project's Cloudflare dev server
Positionals
  implArgs  Arguments forwarded to the selected development server
                                                           [array] [default: []]
Options
      --dry-run  Parse arguments and show the command without executing it
cf dev starts the appropriate development server for your project. It runs your
framework's dev command when available, falling back to an installed Cloudflare
dev server. Arguments are forwarded to the selected development server. ...
```

### `cf build`

```
Build a project for Cloudflare
Options
      --dry-run  Parse arguments and show the command without executing it
```

## Confirmed config shape

Confirmed from the installed type declarations (`node_modules/@cloudflare/config/dist/public-DruYIaQj.d.mts`, re-exported by `cf/config`), the [programmatic configuration page](https://developers.cloudflare.com/cf/projects/cloudflare-config/), and a successful `cf workers types` run against the file written in task 1.3.

| Field | Confirmed form |
| --- | --- |
| Import | `import { bindings, defineConfig, triggers } from "cf/config"` |
| Default export | `defineConfig({ worker: { ... } })` |
| `worker.name` | string, required |
| `worker.compatibilityDate` | `yyyy-mm-dd` string, required |
| `worker.entrypoint` | path string (or a module imported with the `cf-worker` attribute) |
| `worker.assets` | `{ htmlHandling?, notFoundHandling?: "single-page-application" \| "404-page" \| "none", basePath?, runWorkerFirst?: string[] \| boolean }`. There is no directory field: in a Vite project the assets are Vite's client build. |
| `worker.env` | `Record<string, Binding>`; each key becomes the binding name |
| `bindings.assets()` | no arguments |
| `bindings.d1(options?)` | `{ id?, name?, jurisdiction?, dev? }` |
| `bindings.r2(options?)` | `{ name?, jurisdiction?, dev? }` |
| `worker.triggers` | array; `triggers.scheduled({ schedule: "<cron>" })` |
| `worker.domains` | exists, left out on purpose |

Design check: the design's names match. One refinement: the design says "`assets` and its run-worker-first key". The key is `runWorkerFirst` (an array of route patterns) and the single-page-app fallback is `notFoundHandling: "single-page-application"`.

## Findings from local runs

All run with `--local` against the file from task 1.3. No `--remote`, no deploy, no resource created.

- **`cf d1 raw`** accepts bound parameters (`--params`, or `params` inside `--batch`) and a JSON file (`--batch "@path.json"`). Both are string-only: a JSON number in `params` gives `[10001] Invalid input`, and `null` is not allowed. Strings arrive as text (`typeof` is `text`).
- **`sql-literal.ts` decision:** by the design's rule (drop it if `d1 raw` accepts a file or bound parameters), it is not written. Because params are strings only, `cf-ports.ts` has to bind text through `params`, and write `NULL` and integers into the SQL text itself from values it has already checked (safe integers, fixed keywords). Superseded by owner decision 3 below: integers are also bound as text and cast in the SQL, so no value is ever written into SQL text.
- **`--local` works** for `d1 raw`, `d1 migrations apply` and `r2 objects get|put|list`. `d1 raw --local` accepted the database name; `d1 migrations apply` refuses names and needs a UUID (`11111111-1111-4111-8111-111111111111` was accepted locally).
- **Local D1 state is keyed by the identifier given.** The probe table created through the UUID was not visible when the same `d1 raw` call used the name `gramophantom-catalog`. Scripts must therefore use one fixed identifier for both migration and queries. Whether `cf dev` and the Vitest plugin read the same local database is not yet known. Task 1.4 checks the Vitest side; the `cf dev` side is untested because starting a dev server is outside these tasks.
- **`cf r2 objects put`** has no custom-metadata option. The design (Publisher step 3) says the skip check compares a SHA-256 "recorded in the object's custom metadata". Superseded by owner decision 5 below: the check uses the stem row's hash and byte count plus the object's size.
- **`cf r2 objects get`** writes raw bytes to standard output (or text with `--text`); it has no output-file option.
- **`cf r2 objects put`** works with `--file`, and `list` returns key, size, etag and custom metadata.
- **`cf workers types`** ran with no login and no credentials and wrote `.cloudflare/types/index.d.ts` (runtime types for workerd 1.20261117.1, plus an `Env` type built from the config). The runtime types ship inside the `cf` package's dependencies. I could not cut the network to prove it is offline, but it needs no authenticated call. The CLI prints a telemetry notice.
- **Compatibility date** 2026-11-20 was accepted by `cf workers types`.

## Task 1.4 results

- A throwaway test in the `workerd` Vitest project (since deleted) read `env.DB`, wrote and read `env.AUDIO`, and called `exports.default.fetch` on the stub Worker, which returned 404. So `cloudflareTest({ config: true })` loads the bindings from `cloudflare.config.ts` and runs with no network.
- `vitest.config.ts` splits `tests/catalog/**` by an explicit list (`WORKERD_CATALOG_TESTS`), because the property tests keep their `P<N>-<slug>.property.test.ts` names. Add a file to that list when it needs D1 or R2.
- `readD1Migrations` is called only when `migrations/` exists (it arrives in task 5.1).
- `test:catalog` carries `--passWithNoTests` because no catalog test exists yet; without it Vitest exits 1. Remove the flag once task 3.4 adds the first catalog test.
- `npm install` also installed `wrangler` 4.164.0 as a peer of `@cloudflare/vite-plugin`. It is a library only; no Wrangler config file exists.
- Not checked: whether the Vitest plugin's local D1 and `cf d1 raw --local` share a database. They do not need to for the tests, which build their own state.

## Owner decisions after checkpoint 2 (2026-11-20)

1. `--passWithNoTests` on `test:catalog` stayed until task 3.4. It is now removed from `package.json`, because `tests/catalog/d1-mapping.test.ts` exists.
2. The explicit `WORKERD_CATALOG_TESTS` list in `vitest.config.ts` stays.
3. **No `sql-literal.ts`, and no data value in SQL text** (replaces the earlier note that integers and `NULL` would be written into the SQL). `cf-ports.ts` binds every value as a text parameter and converts it in the SQL, for example `CAST(?3 AS INTEGER)`. For a null it writes the fixed keyword `NULL` in place of the placeholder.
4. **Local database identity.** The scripts use one fixed identifier for both migrations and queries. Before `cf-ports.ts` is written (task 9.1), find which local database `cf dev` binds `DB` to and use that one. If that needs an `id` in `cloudflare.config.ts`, stop and ask the owner.
5. **Publisher skip check.** Compare the stem row's SHA-256 and byte count with the manifest, plus the object's size from R2. No custom metadata, no ETag.
6. **Commits.** One local commit per checkpoint, never pushed. The commit for tasks 1 and 2 is "catalog-api: tooling, config and Vitest projects".

## Task 3 notes (pure core)

- `tsconfig.worker.json` gained `resolveJsonModule`, so tests can import `data/catalog/launch-catalog.json` (needed again by task 10.1).
- No `@types/node` is installed. The Policy source check reads `policy.ts` with Vite's `?raw` import, declared in `tests/catalog/raw.d.ts`, instead of `node:fs`.
- `SideAssessment` carries the `date` it was evaluated for, so `decideUnlock(a, stored)` can compare it with the stored result's date without a date argument.
- `Decoded<T>` failure carries optional `sideIds`, so a disc that fails to decode still yields one refused assessment per side.
- `listing.ts` also exports `assessedSides` (runs the Policy over decoded discs) and `toListItem`.
- The manifest checker accepts `model` and `version` as `null` or a string; the Policy decides that a `published` file needs both, non-blank. A missing key is `bad-file-field`.

## Task 5 notes (storage, importer, publisher, queue, unlock)

- `ImportPlan` carries `groups: SqlStatement[][]` instead of the design's flat `statements`. Statements keep their order (disc, sides, results, withdrawals) and are split greedily into groups under 20,000 characters (SQL text plus JSON parameters). One statement over the limit throws at plan time, before any write.
- All SQL uses anonymous `?` placeholders and every value is a bound parameter, so `cf-ports.ts` (task 9.1) can rewrite each `?` to `CAST(? AS INTEGER)` for a number, or to `NULL` for a null, without parsing SQL.
- New module `src/catalog/store.ts` holds the D1 reads (`loadDiscs`, `loadDiscBySideId`, `loadStem`, `loadStemsBySide`, `loadResults`). The design put reads in `src/worker/d1-store.ts`, but `src/catalog/` may not import `src/worker/`, and the publisher, unlock job, queue writer and scripts all need them. `src/worker/d1-store.ts` keeps only `d1SqlPort` and `r2ObjectPort`.
- Publisher skip check, as decided: the bytes are not uploaded again when the row's SHA-256 and byte count match the manifest and R2 holds an object of that size. One addition: if only metadata (model, version, settings, quality, status, kbps, source URL) changed, the stem row is rewritten and the object is left alone. A second run with the same manifest writes nothing.
- `tests/catalog/helpers.ts` gained `seedState` (writes a Store state through the importer's row encoders; used by P6, P12, P15, P19), `buildPublishRun` and `dumpStorage`. D1's CHECK constraint allows only the four ratings, so a side generated with an invalid rating is seeded as `pending`. Invalid ratings are covered at the Policy and decoder level, not through D1.
- `tests/catalog/builders.ts` has small hand-built catalog values for example tests.
- The unlock job also treats a side with no stored result as needing evaluation, and counts a disc that does not decode as failed (its sides are listed in `failed_sides_json`).
- `src/worker/index.ts` is still the stub, but its `scheduled` handler now calls `scheduledUnlock`. Task 7.6 replaces the rest.
- Generators build some objects with a null prototype, so P25 compares against a JSON round trip of the expected value.

## Task 7 notes (Worker routes, placeholder app)

- **Vite plugin 2.x.** `@cloudflare/vite-plugin` 1.70.1 (the `latest` tag) loads `wrangler.*` files only; a grep of its `dist/` finds no mention of `cloudflare.config.ts`. Cloudflare's [v2 beta page](https://developers.cloudflare.com/workers/vite-plugin/v2-beta/) says v2 reads `cloudflare.config.ts`, does not load Wrangler files and no longer needs Wrangler. `cf` documents support for the 2.0 plugin. So task 7.7 installed `@cloudflare/vite-plugin` 2.0.0-rc.3 (the `rc` and `beta` tag) with an exact pin, replacing 1.70.1. The Wrangler package that 1.70.1 pulled in as a peer is gone from the lock file. `vite build` was not run (no dev server or build in this stage), so the plugin's use of `cloudflare.config.ts` is not yet exercised.
- **React types.** `@types/react` and `@types/react-dom` 19.3.0 are installed with exact pins, because `src/app/main.tsx` is JSX and TypeScript strict mode needs the declarations. `tsconfig.json` gained `"jsx": "react-jsx"`.
- **HEAD `Content-Length`.** workerd keeps an explicit `Content-Length` on a bodiless HEAD `Response`, both for the Refusal (21) and for an allowed stem. The Refusal therefore keeps its `Content-Length` for GET and HEAD, and no header was removed. Pinned in `tests/worker/response.test.ts` (the `Response` object) and `tests/worker/audio-provenance.test.ts` (through `createWorker().fetch`). Both run in-process; neither goes through workerd's HTTP server, which this stage does not start.
- **Response shapes the design left open.** `GET /api/crates` returns `{ crates }`; `GET /api/crates/:crate` returns `{ crate, name, records }`; `GET /api/search` returns `{ query, records }`; `GET /api/arrivals` returns `{ year, records }`. A 400 body is `{ error: "bad-request", message }` and names no record.
- **Config smoke test runs in node.** `tests/worker/config.test.ts` imports `cloudflare.config.ts` (which needs the `cf/config` package) and scans files as text, so `vitest.config.ts` lists it in `NODE_WORKER_TESTS` and the workerd project excludes it.
- **Shared route-test files.** `tests/worker/harness.ts` (fixed clock, `call`, `expectRefusal`, stem seeding) and `tests/worker/shop.ts` (one record in each state the routes must tell apart).
- **New store read.** `loadSideStems(db, sideId)` in `src/catalog/store.ts`, for the record and provenance routes.
- **P12 cost.** The property runs 100 iterations in about 39 seconds, because each closed side gets 48 audio requests and 4 provenance requests. Invalid ratings are stored as `pending` by `seedState` (D1's CHECK allows four ratings), so the invalid-rating path is covered at the Policy level, not through D1.

## Task 9 notes (scripts and cf ports)

- **Local D1 identity.** `cf dev` binds `DB` to the local D1 keyed `DB-gramophantom` (binding name, hyphen, Worker name). Miniflare names the state file from that id, and `cf d1 raw DB-gramophantom --local` opens the file `cf dev` created. The ids `DB` and `gramophantom-catalog` are different databases. `cf-ports.ts` builds the id as one constant, with `GP_LOCAL_D1_ID` as an override. No id is in `cloudflare.config.ts`; a real one arrives at launch. The `probe_x` table in the `DB` probe database was dropped.
- **Migrations.** `src/catalog/cli/schema.ts` applies `migrations/*.sql` through `cf d1 raw --batch` (one call per file), with `IF NOT EXISTS` added to each CREATE, so it is safe to run twice. `cf d1 migrations apply` is not used (it needs a UUID and prompts). The scripts apply it before a local run. It records nothing in `d1_migrations`.
- **R2 identity settled (owner, local run).** Local R2 is addressed by the bucket name `gramophantom-audio` (`GP_LOCAL_R2_BUCKET` overrides it), not by a binding-worker id. `catalog:publish` put 46 files there, and with `cf dev` running, `GET /audio/columbia-14093-d-down-home-blues/original` returned 200 with the manifest's SHA-256, and a Range request returned 206. So `cf dev` reads the bucket that `cf r2 objects put --bucket-name gramophantom-audio --local` writes.
- **ObjectPort.get** is not supported over the `cf` CLI: `cf r2 objects get` has no output-file option and prints progress text on standard output beside the bytes. No script needs it. `head` uses `cf r2 objects list --prefix <key>`, `put` writes a temp file and uses `--file`.
- **Batch call.** `cf d1 raw --batch` takes a JSON array of `{sql, params}` with text-only params, run as one transaction. Every SqlPort call (run, all, batch) is one such call, about 1 to 2 seconds each.
- **`@types/node`** 22.20.5 (exact pin) was installed as a dev dependency, and `tsconfig.worker.json` lists `node` in `types`, so the scripts typecheck. The Worker code still typechecks beside it.
