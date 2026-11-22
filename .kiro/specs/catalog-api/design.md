# Design Document

## Overview

The catalog API is one Cloudflare Worker that serves the app's static assets, a read-only JSON API, gated audio and a daily unlock job. D1 holds the catalog, the evidence and the latest gate results. A private R2 bucket holds originals and stems. Three Node scripts feed the system: `catalog:import`, `catalog:publish` and `catalog:queue`.

The central design choice is that every allow-or-refuse decision is made in one pure module, `src/catalog/policy.ts`. The Worker routes and the scripts only load data, call the Policy, and carry out what it decided. A route contains no `if (cleared)` or `if (rating === ...)` logic of its own.

The Policy never trusts a stored gate result. It re-runs the rights gate (`evaluate` and `evaluateDisc` from `src/rights/index.ts`) on the stored facts for the date it is given. The stored result in D1 is a cache for the unlock log and for display. It never opens a record. A stale or hand-edited result therefore cannot open anything.

### Decisions and rationale

| Decision | Rationale |
| --- | --- |
| One pure `policy.ts` that calls the gate itself | Property tests (P7, P11, P12) target one module. Routes cannot drift from the rules. |
| Re-run the gate on every request that lists or serves a record, not only on single-record requests | Requirement 8.14 asks for it on record requests. Doing it for listings too means a listing can never disagree with the record page. With about 80 sides the cost is negligible. |
| One uniform Refusal built by one function from constants | The status, headers and body cannot differ by reason, because there is no per-reason code path. |
| Scripts and tests talk to storage through small ports (`SqlPort`, `ObjectPort`) | The same importer, publisher and queue code runs against the real local D1 and R2 in workerd (tests), and against the `cf` CLI (scripts). |
| Hand-written validator, no schema library | It must report every error with a JSON path, check `confidence` case-sensitively, and add no dependency. The format is small. |
| SHA-256 through WebCrypto (`crypto.subtle`) | It works in Node 22 and in workerd, so publisher tests can run in workerd. |
| `cloudflare.config.ts` is the only deploy config | The tech steering file forbids Wrangler config files. |
| Worker tests run in workerd with `@cloudflare/vitest-plugin` (see Decisions, item 1) | Tests use real local D1 and R2 and make no network call. |

### Research findings

These come from the Cloudflare documentation. Details the documentation does not show are confirmed during the first implementation tasks, as recorded under Decisions.

- The Cloudflare CLI `cf` is in beta. `cloudflare.config.ts` uses `defineConfig` from `cf/config`. The default export has a `worker` object with `name`, `compatibilityDate`, `entrypoint`, `assets`, `env` (bindings built with `bindings.*`, such as `d1`, `r2` and `assets`), `triggers` (built with `triggers.fetch` and `triggers.scheduled`) and `domains`. There is no `assets.directory` field: in a Vite project the assets are the output of Vite's client build. Source: [Programmatic configuration](https://developers.cloudflare.com/cf/projects/cloudflare-config/).
- `cf dev`, `cf build` and `cf deploy` hand the work to the Vite plugin when the project uses Vite. `cf deploy --dry-run` sends no API requests. `--local` runs a command against a local simulation for `cf d1 raw`, `cf d1 migrations list|apply` and `cf r2 objects get|put|list|bulk-delete`. Local data lives in `.cloudflare/state/v3` unless `--persist-to` is given. `cf d1 query` has no local form. Without `--local`, these commands call the Cloudflare API. Source: [Develop, build, and deploy](https://developers.cloudflare.com/cf/projects/).
- Static assets are served first by default. The `run_worker_first` setting (`runWorkerFirst` in `cloudflare.config.ts`, named by the migration table as a camelCase key under `worker.assets`) accepts an array of route patterns, so the Worker runs first only for those routes. Source: [Worker script routing](https://developers.cloudflare.com/workers/static-assets/routing/worker-script) and [the CLI migration reference](https://developers.cloudflare.com/cf/wrangler/reference/).
- Cron Triggers run on UTC time. For `cf` projects they are declared with `triggers.scheduled()` in `worker.triggers`, and the Worker exports a `scheduled(controller, env, ctx)` handler. Local development does not run them automatically; `/cdn-cgi/local/scheduled` invokes the handler by hand. Source: [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/).
- Cloudflare's Vitest integration is now the package `@cloudflare/vitest-plugin` (renamed in version 1.0, 19 August 2026); the package it replaced will not receive updates. The plugin (version 1.9.0 per `npm view`) has the peer range `"vitest": "^4.1.0 || ^5.0.0"`, so it accepts the repo's Vitest 5.1.0. It exports `cloudflareTest()` and `readD1Migrations()`, and accepts `config: true` to read bindings from `cloudflare.config.ts`. Sources: [Migrate to Vitest plugin](https://developers.cloudflare.com/workers/testing/vitest-integration/migration-guides/migrate-to-vitest-plugin/), [Configuration](https://developers.cloudflare.com/workers/testing/vitest-integration/configuration/), [changelog](https://developers.cloudflare.com/changelog/post/2026-08-19-vitest-plugin/). The design uses the new package.
- `@cloudflare/workers-types` is deprecated in favour of generated types. `cf workers types` writes `.cloudflare/types/index.d.ts` with an `Env` type for the bindings and the runtime types. Source: [Programmatic configuration](https://developers.cloudflare.com/cf/projects/cloudflare-config/).

Content was rephrased for compliance with licensing restrictions.

### The rights gate needs no change

The design reads `src/rights/index.ts`, `types.ts`, `gate.ts` and `date.ts`. Everything this spec needs is there: `evaluate`, `evaluateDisc`, `usWideDate`, the `GateInput`, `DiscInput` and `GateResult` types, and a `freeOn` that is present exactly when the gate knows the complete answer (cleared, or `recording-term-running` / `song-term-running`). That is the same condition as Known_Free_On. `evaluate` and `evaluateDisc` never throw. No change to `src/rights/` or `tests/rights/` is proposed. If implementation finds one is needed, work stops and the owner is told.

## Architecture

### Runtime shape

```mermaid
flowchart LR
  Browser -->|/api/*, /audio/*, /mcp| Worker
  Browser -->|everything else| Assets[Static assets: Vite client build]
  Worker -->|re-run gate per request| Policy[policy.ts - pure]
  Policy --> Gate[src/rights - pure]
  Worker --> D1[(D1: catalog, evidence, stems, log)]
  Worker --> R2[(R2: originals and stems, private)]
  Cron[Cron 0 12 * * * UTC] --> Worker
  subgraph Scripts - Node, PowerShell
    Imp[catalog:import] --> Policy
    Pub[catalog:publish] --> Policy
    Que[catalog:queue] --> Policy
  end
  Imp --> Port1[SqlPort]
  Pub --> Port1
  Pub --> Port2[ObjectPort]
  Que --> Port1
  Port1 -.local: cf d1 raw --local.-> LocalState[.cloudflare/state/v3]
  Port2 -.local: cf r2 objects put --local.-> LocalState
```

`runWorkerFirst` lists `/api/*`, `/audio/*`, `/mcp` and `/mcp/*`, so those paths reach the Worker before any asset can match. Every other path is served from static assets with single-page-app fallback. The Worker's `fetch` also falls back to `env.ASSETS.fetch(request)` for any other path, in case the patterns change.

### Module layout

```
cloudflare.config.ts              Worker, assets, D1, R2 and cron bindings; no domains
vite.config.ts                    React + Cloudflare Vite plugin (placeholder page for now)
vitest.config.ts                  two projects: node (rights) and workerd (catalog, worker)
index.html, src/app/main.tsx      placeholder page until the record-shop spec
migrations/0001_catalog.sql       D1 schema

src/catalog/                      pure, or pure given a port; no Worker globals
  types.ts                        domain types, enums, Decision, RefusalReason
  policy.ts                       THE decision module (pure, no I/O, no clock)
  gate-input.ts                   StoredDisc -> DiscInput / GateInput (pure)
  listing.ts                      crate lists, search, arrivals over assessments (pure)
  validator.ts                    Catalog_Validator
  d1-mapping.ts                   rows <-> domain, boolean/null mapping, date text
  ports.ts                        SqlPort, ObjectPort, BlobSource
  importer.ts                     planImport (pure) and applyImport (SqlPort)
  bios.ts                         strict front matter parser
  manifest.ts                     Manifest shape and field validation helpers
  publisher.ts                    publish(manifest, io, ports)
  queue.ts                        buildQueue (pure) and renderQueue
  provenance.ts                   buildProvenance, renderProvenanceText (pure)
  unlock.ts                       planUnlock (pure)
  clock.ts                        currentUsWideDate(now) -> CalendarDate | null
  cli/
    import.ts  publish.ts  queue.ts      script entry points (flag parsing, exit codes)
    cf-ports.ts                          SqlPort and ObjectPort over the cf CLI

src/worker/
  index.ts                        createWorker(deps) and default export { fetch, scheduled }
  env.ts                          Env aliases (from `cf workers types`)
  router.ts                       method and path dispatch
  response.ts                     refusal(), methodNotAllowed(), json(), header constants
  d1-store.ts                     D1 reads and writes behind SqlPort
  routes/api.ts  audio.ts  provenance.ts  mcp.ts
  range.ts                        parseRange (pure)
  cron/unlock.ts                  scheduled handler: runUnlock

tests/catalog/                    policy, validator, importer, publisher, queue, provenance, properties, fixture
tests/worker/                     routes, cron, config smoke tests
```

`src/rights/` is imported only through `src/rights/index.js`. Nothing under `src/rights/` imports from `src/catalog/`.

### Dependency rules

- `policy.ts` imports `src/rights/index.js`, `types.ts`, `gate-input.ts` and `manifest.ts`. It does not import `d1-mapping.ts`, any port, `Date.now`, `fetch`, `crypto` or any `node:` module. A test greps the file for these.
- Routes and scripts receive `deps = { policy, now }`. The default `policy` is the real module. Tests can pass a recording or denying stand-in (see the integration tests).
- `src/catalog/` does not import Worker globals. `src/worker/` imports `src/catalog/`. Scripts import `src/catalog/` and `node:` modules.

### Scripts and how they reach D1 and R2

Scripts run under Node 22 through `tsx` (the `.js` import suffixes used in `src/rights/` do not resolve under Node's own type stripping). They are started with `npm run catalog:import -- --withdraw-missing`.

```
"catalog:import":  "tsx src/catalog/cli/import.ts",
"catalog:publish": "tsx src/catalog/cli/publish.ts",
"catalog:queue":   "tsx src/catalog/cli/queue.ts",
"test:catalog":    "vitest --run tests/catalog tests/worker"
```

Local is the default. The scripts parse `--remote` as a boolean, and `cf-ports.ts` adds `--local` to every `cf` call unless `--remote` was given:

```ts
interface Target { remote: boolean }               // remote === false => pass --local
function cfArgs(target: Target, base: string[]): string[] {
  return target.remote ? base : [...base, "--local"];
}
```

`cf-ports.ts` starts `cf` without a shell. It resolves the `cf` package's bin script and runs it with `process.execPath`, so there is no `.cmd` shim and no PowerShell quoting. It builds arguments as an array and passes SQL as one argument. The commands it relies on, all documented for `--local`, are `cf d1 migrations apply`, `cf d1 raw` and `cf r2 objects get|put|list`. Before `cf-ports.ts` is written, each command and argument is checked against the installed CLI's own help output (`npx cf <command> --help`). All arguments live in one function, `buildCfCommand`, with a unit test that pins them. If the cf local commands cannot do a required job, work stops and the owner is told; Miniflare is not substituted.

`cf d1 raw` accepts bound parameters, so `SqlPort.run(sql, params)` uses them and `sql-literal.ts` is not written. The parameters are text only, so `cf-ports.ts` never puts a data value into SQL text: it binds every value as a text parameter and converts it in the SQL (`CAST(?n AS INTEGER)` for integers). For a null it writes the fixed keyword `NULL` in place of that placeholder. The Worker and tests use D1's `prepare().bind()` directly.

The scripts use one fixed local database identifier for both `cf d1 migrations apply` and `cf d1 raw`, because local state is keyed by the identifier. Before `cf-ports.ts` is written, the identifier is matched to the local database `cf dev` binds `DB` to (Decisions, item 15).

Windows allows about 32,000 characters on a command line, and the catalog's evidence text is large. `cf-ports.ts` therefore sends one statement group per `cf` call and keeps each call under 20,000 characters. A group is one disc with its sides and results. Because every write is an upsert, a failed import is fixed by running it again. Validation and the withdraw check happen before the first write, so a bad file never writes.

## Components and Interfaces

### Policy (`src/catalog/policy.ts`)

```ts
export type Rating = "none" | "mild" | "serious" | "pending";
export type Crate = "blues" | "hot-jazz" | "dance-band" | "old-time" | "stage-and-parlor";
export type StemFormat = "wav" | "mp3";
export type StemKind = "original" | "clean" | "dust" | "voice" | "band" | `instrument-${string}`;
export type StemStatus = "published" | "withheld";

export type Decision<T = undefined> =
  | { allow: true; value: T }
  | { allow: false; reason: RefusalReason };

/** Internal only. Never sent to a client. Logged as a category. */
export type RefusalReason =
  | "unknown"            // no such side
  | "malformed"          // row or input failed to decode, or the Policy itself failed
  | "withdrawn"
  | "rating-serious"
  | "rating-pending"
  | "rating-invalid"
  | "locked"             // gate status locked, and the request needs cleared
  | "locked-no-date"     // locked with no Known_Free_On
  | "bad-kind" | "bad-format"
  | "stem-missing" | "stem-withheld"
  | "bad-manifest" | "bad-file-field"
  | "checksum-mismatch" | "unreadable-file"
  | "missing-model" | "missing-version";

export interface SideAssessment {
  sideId: string;
  discId: string;
  visibility: Decision<{ rating: "none" | "mild" }>;   // Visible or not
  gate: GateResult | null;                              // null when the disc did not decode
  listing: Decision<ListEntry>;                         // Listable or not
}
export interface ListEntry { status: "cleared" | "arriving"; freeOn: CalendarDate }
export interface DiscAssessment { discId: string; sides: SideAssessment[] }

export interface Policy {
  assessDisc(disc: Decoded<StoredDisc>, date: CalendarDate): DiscAssessment;
  decideRecordPage(a: SideAssessment): Decision<ListEntry>;
  parseStemRequest(kind: unknown, format: unknown): Decision<{ kind: StemKind; format: StemFormat }>;
  decideAudio(a: SideAssessment, stem: StemRow | null): Decision<StemRow>;
  decideProvenance(a: SideAssessment): Decision<{ gate: GateResult; rating: "none" | "mild" }>;
  decidePublish(input: PublishInput): Decision<StemRow>;
  decideQueue(a: SideAssessment, side: StoredSide, stems: StemRow[]): QueueDecision;
  decideUnlock(a: SideAssessment, stored: StoredResult | null): UnlockDecision;
}
```

Rules, all computed inside the module:

- **Visible**: `withdrawn === false` and rating is exactly `"none"` or `"mild"`. `serious`, `pending` and any other value refuse, with the reasons above (Requirements 4.8, 4.9, 5.1, 5.3, 5.4).
- **Known_Free_On**: `gate.status === "locked"`, `lockReason` is `recording-term-running` or `song-term-running`, and `gate.freeOn` is present.
- **Listable**: Visible, and either `cleared` or locked with Known_Free_On. Listing status is `cleared` or `arriving`, and `freeOn` is `gate.freeOn`. A locked side with no Known_Free_On gets `locked-no-date`.
- **Audio**: `parseStemRequest` accepts only the stem kinds `original`, `clean`, `dust`, `voice`, `band`, `instrument-<name>` (`<name>` matches `[a-z0-9]+(-[a-z0-9]+)*`, up to 40 characters) and formats `wav` and `mp3`. `decideAudio` allows only when the side is Visible and `gate.status === "cleared"`, the stem row exists, its status is `published`, and its key equals `<sideId>/<kind>.<format>`.
- **Provenance**: allowed only when the side is Visible and `gate.status === "cleared"`. The `us=confirmed` check is not in the Policy. It is a request-shape check made by the route after the Policy has allowed the request (see the provenance flow).
- **Publish** (`PublishInput = { file: unknown; observed: { sha256: string; bytes: number } | null; assessment: SideAssessment | null }`): refuses unless the file has the 13 required manifest fields and at most the four optional fields `tempoMap`, `musicalKey`, `loopPoints` and `durationSec` (any other field is refused with `bad-file-field`; bounds in Requirement 6.1, amended by pipeline Requirement 16), all with valid values, the observed hash and byte count equal the manifest's, the side is known and Visible, and the gate is `cleared` or locked with Known_Free_On. A `published` file needs a non-empty `model` and `version`. An `original` accepts `settings: {}` and `quality: null`.
- **Queue**: `separate` when the side is Visible, `cleared`, and has no `voice` or `band` stem row in any status. `transcript` when the side is not withdrawn, `vocal` is true and rating is `pending`. Otherwise `skip`. A side can match both only if it is both Visible and pending, which cannot happen, so the two lists never overlap.
- **Unlock**: `{ action: "skip" }` for a `cleared` stored side or a side whose stored result already carries the same date. Otherwise `{ action: "update", result, becameCleared }`.

Every exported function wraps its body in `try { ... } catch { return refusal("malformed") }`, so the Policy cannot throw (Requirement 4.7 is also met in the callers, which treat a throw as a refusal). The module takes the date as an argument and reads no clock.

### Refusal (`src/worker/response.ts`)

```ts
const REFUSAL_BODY = '{"error":"not-found"}';
const REFUSAL_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "content-length": String(new TextEncoder().encode(REFUSAL_BODY).length),
} as const;

export function refusal(method: "GET" | "HEAD" = "GET"): Response {
  return new Response(method === "HEAD" ? null : REFUSAL_BODY, { status: 404, headers: REFUSAL_HEADERS });
}
```

Nothing is passed in except the method, so no reason can reach the status, headers or body. The reason goes only to `logRefusal(reason, id)`. This single function serves `/api/*`, `/audio/*` and `/mcp`. HEAD sends the same status and headers with no body. Whether workerd keeps an explicit `Content-Length` on a bodiless HEAD response is checked by a test that pins the behaviour. If workerd drops it, the refusal's `Content-Length` is removed for both GET and HEAD so they stay identical.

Other statuses are never decided by a record's state. `405` (with `Allow` and `Cache-Control: no-store`) depends on the method only. `400` for `q`, `year` and `us` depends on the request only, and for `us` only after the Policy has allowed the record. `416` is returned only for a stem the Policy has already allowed.

### Validator (`src/catalog/validator.ts`)

`validateCatalogFile(input: unknown): ValidationResult`, where the result is `{ ok: true; file: CatalogFile; warnings: string[] }` or `{ ok: false; errors: { path: string; message: string }[] }`. It collects every error and never stops at the first. Paths look like `$.discs[3].sides[1].song.rightsYear.confidence`.

- `format` must equal `"gramophantom-catalog/1"`.
- `id` (disc and side) matches `^[a-z0-9][a-z0-9-]{0,99}$`, because ids appear in URLs and R2 keys. Ids are unique across discs and sides together (Requirement 1.7).
- Each disc has one or two sides.
- A fact is `null` ("not researched") or `{ value, confidence }` where `confidence` is exactly `"high"`, `"medium"` or `"low"` (case-sensitive). `versionRegistration` is `null` or `{ value: null | { year }, confidence }`.
- Every year (issue year, song rights year, registration year) is a whole number from 1800 to 2100. `isUSIssue.value` and `isTraditional.value` are booleans.
- `crate` is one of the five Crates. `content.rating` is one of the four Ratings.
- All keys the importer reads must be present. Unknown keys are ignored and reported as warnings, so a research file with extra notes still imports.

### D1 mapping (`src/catalog/d1-mapping.ts`)

All conversion between rows and domain objects is here, and it is explicit.

```ts
type Decoded<T> = { ok: true; value: T } | { ok: false; id: string };

encodeBool(v: boolean | null): 0 | 1 | null      // true -> 1, false -> 0, null -> NULL; anything else throws
decodeBool(x: unknown): boolean | null | typeof BAD   // 1 -> true, 0 -> false, null -> null, else BAD
encodeFact<T>(f: Confident<T> | null): { value: T | null; conf: ConfidenceLevel | null }
decodeFact<T>(value: unknown, conf: unknown, isT: (x: unknown) => x is T): Confident<T> | null | typeof BAD
encodeVersionRegistration(vr): { state: "unchecked" | "none" | "registered"; year: number | null; conf: ConfidenceLevel | null }
decodeVersionRegistration(state, year, conf): Confident<{ year: number } | null> | null | typeof BAD
calendarToText(d: CalendarDate): string          // "YYYY-MM-DD"
textToCalendar(s: unknown): CalendarDate | typeof BAD   // strict regex, month 1-12, day 1-31
decodeDisc(row, sideRows): Decoded<StoredDisc>
decodeStem(row): Decoded<StemRow>
```

- The code never uses truthiness (`!!x`, `Boolean(x)`, `x ? 1 : 0`) for a fact. A `false` is stored as `0`, a missing fact as `NULL`, and the decoder maps `0` back to `false` and `NULL` back to `null`.
- A confidence outside the three values, a boolean column outside `0`/`1`/`NULL`, a year that is not an integer, a rating outside the four values, a crate outside the five, unparseable JSON in an evidence column, or a fact whose value and confidence columns are not both `NULL` or both set, makes the decode fail for that disc. `decodeDisc` returns `{ ok: false }` for the whole disc, so the Policy refuses both sides (Requirements 3.7 and 13.1).
- `decodeDisc` returns the rating as a decoded `Rating | "invalid"` so the Policy sees the bad value and returns `rating-invalid`.
- `rowToResult` omits `lockReason` and `freeOn` when the column is `NULL`, so a stored result has the same shape as a gate result.

### Importer (`src/catalog/importer.ts`)

```ts
interface ImportOptions { withdrawMissing: boolean }
interface ImportPlan {
  statements: SqlStatement[];            // empty when blocked
  blocked: { wouldWithdraw: string[] } | null;
  counts: { inserted: number; updated: number; unchanged: number; withdrawn: number; cleared: number; locked: number };
}
function planImport(file: CatalogFile, bios: Map<string, Bio>, existing: ExistingState, date: CalendarDate, opts: ImportOptions): ImportPlan;
async function applyImport(db: SqlPort, plan: ImportPlan): Promise<void>;
async function importCatalog(db: SqlPort, file: CatalogFile, bios, date, opts): Promise<ImportPlan>;
```

Flow of `catalog:import`:

1. Read and parse the file. A JSON syntax error is reported and the script exits 1.
2. `validateCatalogFile`. Any error is printed with its path, nothing is written, exit 1 (Requirements 1.1, 1.2).
3. Read `data/catalog/bios/<side id>.md` for each side (`bios.ts`). The bio rule is strict: front matter must contain `approved: true` and at least one `sources` URL, or the Side imports with its credit alone (Requirements 2.10 to 2.12).
4. Read existing state with `SELECT` through the `SqlPort`: all side ids with their stored rows and `withdrawn` flag.
5. `date = currentUsWideDate(Date.now())`. If it is `null`, exit 1.
6. `planImport` evaluates each disc: two sides with `evaluateDisc`, one side with `evaluate`, both through `policy.assessDisc` so the importer has no gate logic of its own. It maps each side to a row, compares it with the existing row to classify inserted, updated or unchanged, and computes `wouldWithdraw` (existing, not withdrawn, not in the file).
7. If `wouldWithdraw` is not empty and `--withdraw-missing` was not given, print the ids, write nothing, exit 1 (Requirement 2.15). With the flag, add `UPDATE sides SET withdrawn = 1` for each.
8. A Side that is in the file always gets `withdrawn = 0` (Requirement 2.9).
9. `applyImport` sends one group per disc. Disc, sides and results are upserts (`INSERT ... ON CONFLICT(id) DO UPDATE`). The importer writes no timestamps, so a second import on the same date writes identical values and reports every side as unchanged (Requirement 2.7).
10. Print the counts. Exit 0.

`rating` is taken only from the file. No other script or route writes `rating` (Requirement 5.7); a test greps `src/` for `UPDATE sides SET rating` and `rating =` outside `importer.ts`.

### Publisher (`src/catalog/publisher.ts`)

```ts
interface PublishIO { readFile(path: string): Promise<Uint8Array | null> }
interface PublishReport { accepted: string[]; refused: { side: string; kind: string; reason: RefusalReason }[] }
async function publish(manifest: unknown, io: PublishIO, db: SqlPort, bucket: ObjectPort, date: CalendarDate, deps): Promise<PublishReport>;
```

1. The manifest `format` must be `gramophantom-manifest/1` and `files` must be an array, or the whole manifest is refused (Requirement 6.2).
2. For each file, in order: read the bytes at `path` (a failed read gives `observed: null`), compute SHA-256 with WebCrypto and the byte count, load the side's disc and run `policy.assessDisc`, then call `policy.decidePublish`.
3. On `allow`, check whether the stem row and the R2 object already match (the stem row's SHA-256 and byte count equal the manifest's, and the object's size in R2 equals that byte count; no custom metadata is used, Decisions, item 16). If so, skip. Otherwise upload the unchanged bytes to `<side>/<kind>.<format>`, then upsert the stem row with the SHA-256, byte count, source URL, model, version, settings and quality. Upload comes first, so a failure after upload leaves an object with no row, which is never served (Requirements 6.4, 6.8, 6.15).
4. A refused file is added to the report and the loop continues (Requirement 6.12). After the loop the script prints each refused file with its reason and exits 1 if any were refused (Requirements 6.13, 6.14).
5. Both `published` and `withheld` files are uploaded when accepted. `withheld` rows are never served (Requirement 9.3).

The manifest shape and exact field names are in Data Models.

### Queue writer (`src/catalog/queue.ts`)

`buildQueue(discs, stemsBySide, date)` assesses every disc with the Policy and calls `decideQueue` for each side. It sorts both lists by side id in code-point order and `renderQueue` writes JSON with two-space indent, a fixed key order and `\n` line endings. The output has no timestamp and no date, so two runs on unchanged data produce identical bytes (Requirement 7.5). The Queue_Writer reads D1 through the `SqlPort` (local unless `--remote`) and writes `pipeline/queue.json`. The format is in Data Models.

### Catalog API (`src/worker/routes/api.ts`)

Each handler does the same steps: check method, decode the request, load discs from D1, call `policy.assessDisc(disc, date)` for every disc involved, ask the Policy about each side, and shape the response.

| Route | Behaviour |
| --- | --- |
| `GET /api/crates` | The five Crates with `{ crate, name, count }`, where `count` is the number of Listable sides. |
| `GET /api/crates/:crate` | Unknown crate gives a Refusal. Otherwise the Listable sides of that Crate as `ListItem`s. |
| `GET /api/records/:id` | `policy.decideRecordPage`. Hidden, unknown and malformed all give the same Refusal. Cleared gives the full record with Published_Stems. Arriving gives the record with `status: "arriving"`, `freeOn`, no audio and no `stems`. |
| `GET /api/records/:id/provenance` | See the provenance flow. |
| `GET /api/search?q=` | `q` missing, empty after trimming, or longer than 100 characters gives 400. Otherwise Listable sides whose title, performers or personnel contain `q`, compared after `toLowerCase()`. |
| `GET /api/arrivals?year=` | `year` not an integer from 1800 to 2100 gives 400. Otherwise Listable sides whose `freeOn` is January 1 of that year. |
| any other method on `/api/*` | 405 with `Allow: GET` and `Cache-Control: no-store`. |
| unknown `/api/*` path | Refusal. |

Crate display names: `blues` "Blues", `hot-jazz` "Hot Jazz", `dance-band` "Dance Band", `old-time` "Old-Time", `stage-and-parlor` "Stage and Parlor" (Requirements 8.4, 8.17). The `listing.ts` functions (`crateCounts`, `crateList`, `search`, `arrivals`) take assessments and sides and return list items. They contain no rule of their own: each one filters on `policy`'s `listing` decision. Because they are pure, P7 runs against them without a Worker.

A `ListItem` is `{ id, artist, title, year, style, status, freeOn? }`. `artist` is the side's `performers`. `year` is the disc's issue year. Mild records add `contentNote`. Every Visible record includes `credit` and `archiveCredit: { text: "UCSB Library, Discography of American Historical Recordings", url: sourceUrl }`, and `bio: { text, sources }` only when an approved bio is stored (Requirements 5.5 to 5.10).

### Audio flow (`src/worker/routes/audio.ts`)

```mermaid
flowchart TD
  A[request /audio/:id/:kind?format=] --> B{method GET or HEAD?}
  B -- no --> M[405 + Allow + no-store, no D1, no R2]
  B -- yes --> C[policy.parseStemRequest kind, format default mp3]
  C -- refuse --> R[Refusal]
  C -- ok --> D[date = currentUsWideDate; null -> Refusal]
  D --> E[load disc by side id; missing or undecodable -> Refusal]
  E --> F[policy.assessDisc -> policy.decideAudio with stem row]
  F -- refuse --> R
  F -- allow --> G[R2 head key; missing or size != stem.bytes -> Refusal]
  G --> H{Range header?}
  H -- none or ignorable --> I[200 full]
  H -- satisfiable --> J[206 + Content-Range, R2 get with range]
  H -- unsatisfiable --> K[416 + Content-Range bytes */size]
  I --> L[HEAD: headers only. GET: stream body]
  J --> L
```

- The whole handler is inside one `try`. Any throw, from D1, R2 or the Policy, returns the Refusal (Requirements 9.11, 9.12).
- The method check runs first and touches neither D1 nor R2 (Requirement 9.15). The `405` response carries `Cache-Control: no-store` whatever the side's state.
- `Content-Type` is `audio/mpeg` for `mp3` and `audio/wav` for `wav`. Every success carries `Accept-Ranges: bytes`, `Cache-Control: no-store`, `Content-Length` and `X-Content-Type-Options: nosniff`.
- `parseRange(header, size)` (pure, `range.ts`) returns `full`, `{ start, end }` or `unsatisfiable`. It handles `bytes=a-b`, `bytes=a-` and `bytes=-n`. A header that is not valid `bytes=` syntax, or that holds more than one range, is ignored and the full body is sent with 200 (RFC 9110 permits this). `start >= size` gives `unsatisfiable`.
- The size comes from the R2 `head` call and must equal the `bytes` stored in D1. A mismatch is a Refusal, which keeps the served bytes tied to the published file.
- HEAD runs every check above and the `head` call, then returns the same status and headers as GET without a body (Requirements 9.16, 9.17). A refused HEAD returns `refusal("HEAD")` (Requirement 9.18).

### Provenance flow (`src/worker/routes/provenance.ts`)

The order of the checks is fixed so that a `400` can never reveal a hidden record:

1. Method must be GET, otherwise 405.
2. Compute the date. A failure gives the Refusal.
3. Load the disc and call `policy.assessDisc`. Unknown, undecodable, withdrawn, `serious`, `pending` and invalid ratings all give the same Refusal, whatever the `us` parameter says (Requirement 10.10).
4. `policy.decideProvenance`. A locked record gives the Refusal (Requirement 10.9).
5. Only now: if `us` is not exactly `confirmed`, return `400` (Requirement 10.8).
6. Load the Published_Stems, call `buildProvenance`, and return `text/plain; charset=utf-8`, or JSON when `Accept` names `application/json`. Both carry `Cache-Control: no-store`.

For an unknown id, a hidden id and a locked id the response is identical regardless of `us`, so the `400` appears only for records that are already public in the listings.

`buildProvenance` is pure. The text form has these lines in this order: title; artist; players; label and catalog number; recorded date; issue year with each evidence item (link, quote, kind) and the issue notes; composers with each song evidence item and the song notes; recording rule (label, plain-language sentence, end date); song rule (same); the gate's reason; date evaluated; content note when the rating is `mild`; the stem list (kind, format, model, version, settings); the transfer credit "UCSB Library, Discography of American Historical Recordings" with the side's source link; the artist credit; and the closing note, exactly: `Public domain in the United States as of <date> under the rules above. Other countries may still protect the song. This is our reading of US law, not legal advice.` Names and notes are written as stored. The builder never emits an image link, a photo or a label logo.

### Unlock job (`src/worker/cron/unlock.ts`, `src/catalog/unlock.ts`)

`scheduled(controller, env, ctx)` computes `date = usWideDate(controller.scheduledTime)` (a late run still evaluates the nominal 12:00 UTC date) and calls `runUnlock(db, date, deps)`.

1. Load every side whose stored status is `locked`, including Hidden and withdrawn sides, together with its disc and sibling sides.
2. For each disc, run `policy.assessDisc` and then `policy.decideUnlock` for each locked side. A two-sided disc is evaluated with `evaluateDisc`, so both sides keep the disc's shared facts. The cleared sibling's stored result is left alone (Requirement 11.8).
3. `decideUnlock` skips a side whose stored `evaluated_on` already equals the date, so a second run for the same date finds nothing to do.
4. For `update`, write the new result row for the locked side. The writes for one disc go in one `db.batch([...])`, which D1 runs as a transaction.
5. A thrown error on one disc leaves that disc's rows unchanged, adds the side ids to the run's `failed` list, logs the failure with the side id and a category, and continues (Requirement 11.7).
6. Write the log row last: `INSERT ... ON CONFLICT(run_date) DO UPDATE SET evaluated = evaluated + ?, became_cleared = became_cleared + ?, stayed_locked = stayed_locked + ?, failed = ?, failed_sides_json = ?`. When a run has nothing to evaluate and a row already exists, no write happens.

Idempotency: a side is evaluated at most once per date, and the counts only grow by the sides evaluated in that run, so running twice leaves results and log unchanged. A run that failed on some sides is completed by running it again, which evaluates only the sides that failed.

### Configuration (`cloudflare.config.ts`)

```ts
import { defineConfig, bindings, triggers } from "cf/config";   // shape from the docs; every name and argument below is a sketch until checked

export default defineConfig({
  worker: {
    name: "gramophantom",
    compatibilityDate: "<today's date at implementation>",
    entrypoint: "./src/worker/index.ts",
    assets: {
      runWorkerFirst: ["/api/*", "/audio/*", "/mcp", "/mcp/*"],   // sketch: key name and pattern syntax to be checked
      notFoundHandling: "single-page-application",
    },
    env: {
      ASSETS: bindings.assets(),                                  // sketch: arguments to be checked
      DB: bindings.d1({ /* database name only; no id */ }),       // sketch: arguments to be checked
      AUDIO: bindings.r2({ /* bucket name only */ }),             // sketch: arguments to be checked
    },
    triggers: [triggers.scheduled("0 12 * * *")],                 // sketch: arguments to be checked
    // no `domains`: gramophantom.com stays on gramophantom-holding until launch
  },
});
```

Before `cloudflare.config.ts` is written, the first implementation tasks confirm every field, the binding helpers' arguments, the run-first key and pattern syntax, and the `triggers.scheduled` arguments against the installed CLI's help output (`npx cf <command> --help`) and its own documentation. The sketch above is replaced by what the CLI accepts. The file is checked with `cf build` and by loading it in the Vitest project, never with `cf deploy`.

The file has no `domains`, no `r2.dev` setting, no custom domain on the bucket and no presigned-URL code (Requirements 12.5, 12.8). The Worker's name is not `gramophantom-holding`. A smoke test loads the file and checks the binding names, the cron expression, the run-first patterns and the absence of `domains`. Another smoke test checks that the repo has no `wrangler.*` file, that `public/` does not exist or holds no catalog or audio file, and that nothing under `src/app/` mentions `data/catalog`.

## Data Models

### D1 schema (`migrations/0001_catalog.sql`)

D1 keeps foreign keys on. Tables use CHECK constraints instead of `STRICT` because `STRICT` support in D1 is unconfirmed. Dates are `TEXT` in `YYYY-MM-DD`. Booleans are `INTEGER` 0 or 1. A fact that was not researched has both its value and confidence columns `NULL`.

```sql
CREATE TABLE discs (
  id               TEXT PRIMARY KEY
                   CHECK (length(id) BETWEEN 1 AND 100 AND id NOT GLOB '*[^a-z0-9-]*'),
  label            TEXT,
  catalog_number   TEXT,
  issue_year       INTEGER CHECK (issue_year IS NULL OR (typeof(issue_year) = 'integer' AND issue_year BETWEEN 1800 AND 2100)),
  issue_year_conf  TEXT    CHECK (issue_year_conf IS NULL OR issue_year_conf IN ('high','medium','low')),
  is_us_issue      INTEGER CHECK (is_us_issue IS NULL OR is_us_issue IN (0,1)),
  is_us_issue_conf TEXT    CHECK (is_us_issue_conf IS NULL OR is_us_issue_conf IN ('high','medium','low')),
  issue_evidence_json TEXT NOT NULL,
  issue_notes      TEXT,
  us_issue_notes   TEXT,
  CHECK ((issue_year IS NULL) = (issue_year_conf IS NULL)),
  CHECK ((is_us_issue IS NULL) = (is_us_issue_conf IS NULL))
);

CREATE TABLE sides (
  id               TEXT PRIMARY KEY
                   CHECK (length(id) BETWEEN 1 AND 100 AND id NOT GLOB '*[^a-z0-9-]*'),
  disc_id          TEXT NOT NULL REFERENCES discs(id) ON DELETE CASCADE,
  position         INTEGER NOT NULL CHECK (position IN (0,1)),
  title            TEXT NOT NULL,
  performers       TEXT NOT NULL,
  personnel_json   TEXT NOT NULL,
  matrix           TEXT,
  recorded         TEXT,
  crate            TEXT NOT NULL CHECK (crate IN ('blues','hot-jazz','dance-band','old-time','stage-and-parlor')),
  vocal            INTEGER NOT NULL CHECK (vocal IN (0,1)),
  source_url       TEXT,
  source_url_conf  TEXT CHECK (source_url_conf IS NULL OR source_url_conf IN ('high','medium','low')),
  composers_json   TEXT NOT NULL,
  rights_year      INTEGER CHECK (rights_year IS NULL OR (typeof(rights_year) = 'integer' AND rights_year BETWEEN 1800 AND 2100)),
  rights_year_conf TEXT CHECK (rights_year_conf IS NULL OR rights_year_conf IN ('high','medium','low')),
  is_traditional      INTEGER CHECK (is_traditional IS NULL OR is_traditional IN (0,1)),
  is_traditional_conf TEXT CHECK (is_traditional_conf IS NULL OR is_traditional_conf IN ('high','medium','low')),
  vr_state         TEXT NOT NULL CHECK (vr_state IN ('unchecked','none','registered')),
  vr_year          INTEGER CHECK (vr_year IS NULL OR (typeof(vr_year) = 'integer' AND vr_year BETWEEN 1800 AND 2100)),
  vr_conf          TEXT CHECK (vr_conf IS NULL OR vr_conf IN ('high','medium','low')),
  song_evidence_json TEXT NOT NULL,
  song_notes       TEXT,
  rating           TEXT NOT NULL CHECK (rating IN ('none','mild','serious','pending')),
  content_note     TEXT,
  credit           TEXT NOT NULL,
  bio_text         TEXT,
  bio_sources_json TEXT,
  withdrawn        INTEGER NOT NULL DEFAULT 0 CHECK (withdrawn IN (0,1)),
  UNIQUE (disc_id, position),
  CHECK ((source_url IS NULL) = (source_url_conf IS NULL)),
  CHECK ((rights_year IS NULL) = (rights_year_conf IS NULL)),
  CHECK ((is_traditional IS NULL) = (is_traditional_conf IS NULL)),
  CHECK ((vr_state = 'unchecked') = (vr_conf IS NULL)),
  CHECK ((vr_state = 'registered') = (vr_year IS NOT NULL)),
  CHECK ((bio_text IS NULL) = (bio_sources_json IS NULL))
);
CREATE INDEX sides_disc  ON sides(disc_id);
CREATE INDEX sides_crate ON sides(crate);

CREATE TABLE gate_results (               -- Stored_Result: a cache, never an authority
  side_id            TEXT PRIMARY KEY REFERENCES sides(id) ON DELETE CASCADE,
  status             TEXT NOT NULL CHECK (status IN ('cleared','locked')),
  recording_rule     TEXT,
  recording_free_on  TEXT,
  song_rule          TEXT,
  song_free_on       TEXT,
  lock_reason        TEXT,
  free_on            TEXT,
  reason             TEXT NOT NULL,
  evaluated_on       TEXT NOT NULL,
  CHECK ((status = 'cleared') = (lock_reason IS NULL))
);

CREATE TABLE stems (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  side_id       TEXT NOT NULL REFERENCES sides(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('original','clean','dust','voice','band')
                                     OR (kind GLOB 'instrument-*' AND kind NOT GLOB '*[^a-z0-9-]*')),
  format        TEXT NOT NULL CHECK (format IN ('wav','mp3')),
  r2_key        TEXT NOT NULL UNIQUE,
  bytes         INTEGER NOT NULL CHECK (bytes >= 0),
  sha256        TEXT NOT NULL CHECK (length(sha256) = 64 AND sha256 NOT GLOB '*[^0-9a-f]*'),
  duration_sec  REAL,
  kbps          INTEGER,
  source_url    TEXT NOT NULL,
  model         TEXT,
  model_version TEXT,
  settings_json TEXT NOT NULL,
  quality_json  TEXT,
  status        TEXT NOT NULL CHECK (status IN ('published','withheld')),
  tempo_map_json   TEXT,                 -- empty until the pipeline fills them
  musical_key      TEXT,
  loop_points_json TEXT,
  UNIQUE (side_id, kind, format),
  CHECK (r2_key = side_id || '/' || kind || '.' || format),
  CHECK (status <> 'published' OR (model IS NOT NULL AND model <> '' AND model_version IS NOT NULL AND model_version <> ''))
);
CREATE INDEX stems_side ON stems(side_id);

CREATE TABLE unlock_runs (
  run_date          TEXT PRIMARY KEY,    -- the US_Wide_Date evaluated
  evaluated         INTEGER NOT NULL,
  became_cleared    INTEGER NOT NULL,
  stayed_locked     INTEGER NOT NULL,
  failed            INTEGER NOT NULL,
  failed_sides_json TEXT NOT NULL
);
```

Stored explicit mapping for `versionRegistration` (the one fact with an inner null):

| In the catalog file | `vr_state` | `vr_year` | `vr_conf` |
| --- | --- | --- | --- |
| `null` (not checked) | `unchecked` | `NULL` | `NULL` |
| `{ value: null, confidence }` (checked, none found) | `none` | `NULL` | the confidence |
| `{ value: { year }, confidence }` | `registered` | the year | the confidence |

### Domain types (`src/catalog/types.ts`)

```ts
interface Evidence { url: string; quote: string; kind: string }

interface StoredSide {
  id: string; discId: string; position: 0 | 1;
  title: string; performers: string; personnel: string[];
  matrix: string | null; recorded: string | null;
  crate: Crate; vocal: boolean;
  sourceUrl: Confident<string> | null;
  song: SongInput & { composers: string[] };              // SongInput from src/rights
  songEvidence: Evidence[]; songNotes: string | null;
  rating: Rating | "invalid"; contentNote: string | null; credit: string;
  bio: { text: string; sources: string[] } | null;
  withdrawn: boolean;
}

interface StoredDisc {
  id: string; label: string | null; catalogNumber: string | null;
  issueYear: Confident<number> | null; isUSIssue: Confident<boolean> | null;
  issueEvidence: Evidence[]; issueNotes: string | null; usIssueNotes: string | null;
  sides: [StoredSide] | [StoredSide, StoredSide];
}

interface StemRow {
  sideId: string; kind: StemKind; format: StemFormat; r2Key: string;
  bytes: number; sha256: string; durationSec: number | null; kbps: number | null; sourceUrl: string;
  model: string | null; modelVersion: string | null;
  settings: unknown; quality: unknown | null; status: StemStatus;
}

interface StoredResult {
  sideId: string; status: "cleared" | "locked";
  recordingRule: RecordingRuleLabel | null; recordingFreeOn: CalendarDate | null;
  songRule: SongRuleLabel | null; songFreeOn: CalendarDate | null;
  lockReason?: LockReason; freeOn?: CalendarDate; reason: string; evaluatedOn: CalendarDate;
}
```

`gate-input.ts` turns a `StoredDisc` into a `DiscInput` (two sides) or a `GateInput` (one side). It copies the disc's `issueYear`, `catalogNumber` and `isUSIssue` and each side's `sourceUrl` and `song`, and it passes `null` through untouched.

### Manifest (`gramophantom-manifest/1`)

```json
{
  "format": "gramophantom-manifest/1",
  "files": [
    {
      "side": "columbia-14093-d-down-home-blues",
      "kind": "voice", "format": "wav",
      "path": "pipeline/work/columbia-14093-d-down-home-blues/voice.wav",
      "sha256": "<64 hex>", "bytes": 1234567, "kbps": null,
      "sourceUrl": "https://adp.library.ucsb.edu/...",
      "model": "<model name>", "version": "<model version>",
      "settings": {}, "quality": { "snr": 0 },
      "status": "published"
    }
  ]
}
```

Each file has the 13 required keys and may add the four optional keys `tempoMap`, `musicalKey`, `loopPoints` and `durationSec`; any other key is refused with `bad-file-field`. This amendment comes from the pipeline spec (Requirement 16). Bounds: `tempoMap` is an object with `medianBpm` (finite, > 0, <= 400) and `beats` (2 to 20,000 finite, non-negative, strictly increasing numbers); `musicalKey` is a string of 1 to 64 characters, not only whitespace; `loopPoints` is 1 to 16 objects with finite 0 <= `startSec` < `endSec`; `durationSec` is finite, > 0, <= 3600. A `null` or wrong-type optional value is refused. `kbps` is a positive integer or `null`. `quality` is an object, or `null` only for `kind: "original"`. `path` is read from disk by the script and never reaches R2 or D1.

### `pipeline/queue.json` (`gramophantom-queue/1`)

```json
{
  "format": "gramophantom-queue/1",
  "separate": [
    { "side": "<id>", "credit": "<credit>", "sourceUrl": "<url>", "originalKey": "<id>/original.wav" }
  ],
  "transcripts": [
    { "side": "<id>", "credit": "<credit>", "sourceUrl": "<url>", "originalKey": null, "purpose": "content-screen" }
  ]
}
```

Both lists are sorted by `side`. `originalKey` is the R2 key of the side's published `original` (WAV preferred over MP3), or `null` when none is published yet.

### API shapes

```ts
interface ListItem { id: string; artist: string; title: string; year: number; style: string;
                     status: "cleared" | "arriving"; freeOn?: string /* YYYY-MM-DD, arriving only */ }
interface CrateSummary { crate: Crate; name: string; count: number }
interface RecordResponse extends ListItem {
  sleeve: { title: string; performers: string; personnel: string[]; year: number;
            label: string | null; catalogNumber: string | null; recorded: string | null; crate: Crate };
  credit: string;
  archiveCredit: { text: "UCSB Library, Discography of American Historical Recordings"; url: string | null };
  contentNote?: string;                                   // mild only
  bio?: { text: string; sources: string[] };              // approved bio only
  evidence: {
    issue: { items: Evidence[]; notes: string | null; usIssueNotes: string | null };
    song:  { composers: string[]; items: Evidence[]; notes: string | null };
  };
  rights: { rule: { recording: string | null; song: string | null }; freeOn: string | null;
            reason: string; evaluatedOn: string };
  stems?: { kind: string; format: string; bytes: number; url: string /* /audio/<id>/<kind>?format= */ }[];  // cleared only
}
```

An `arriving` record has no `stems` key. A `cleared` record lists only Published_Stems.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Reflection on the set: the eight properties below are kept separate because each fails for a different cause. P7 (listings) and P12 (direct audio and provenance requests) both rest on the Policy but exercise different code. P6 (bytes and hashes) and P15 (provenance of a stem: model, version, settings) both use the publisher harness but fail on different bugs. P18 (import twice) and P25 (round trip) both import a catalog, but P18 compares whole tables and P25 compares facts and gate results, so a mapping slip that is stable across two imports is caught only by P25. Criteria that are not listed here (validator errors, Range parsing, queue membership, HTTP status codes for bad parameters, configuration) are covered by example tests and edge-case tests in the Testing Strategy.

Shared generators live in `tests/catalog/generators.ts`: **Catalog generator** (`catalogFile`), **Date generator** (`usWideDate`), **Stem generator** (`manifestFile`, `stemRow`) and **Store state generator** (`storeState`). Each property test runs at least 100 iterations and carries a comment of the form `// Feature: catalog-api, Property N: <text>`.

### Property 1: P6 - The stored SHA-256 matches the file bytes

For any manifest file, any file bytes and any claimed hash and byte count, if the Publisher accepts the file, then the SHA-256 stored in the stem row equals the SHA-256 of the file's bytes and equals the SHA-256 of the object read back from R2, and the bytes in R2 are identical to the file's bytes. If the claimed hash or byte count differs from the file's, the Publisher refuses the file and neither D1 nor R2 holds anything for it. Publishing the same manifest a second time leaves D1 and R2 unchanged.

**Validates: Requirements 6.3, 6.4, 6.5, 6.15**

**Requirement tags:** R2.1

**Runs against:** the Worker test environment (workerd) with local D1 and R2. The publisher core runs with an in-memory `PublishIO` and the test's `env.DB` and `env.AUDIO` behind `SqlPort` and `ObjectPort`. It is not a policy-only test, because the claim is about what reaches storage.

**Generators:** Stem generator (manifest files with random kinds, formats and statuses, and a flag that corrupts the claimed hash or byte count) and Store state generator (supplies visible, cleared sides to publish for).

### Property 2: P7 - Hidden, pending and withdrawn records never appear

For any Store state and any US-wide date, no crate list, crate count, search result or arrivals result contains a side that is Withdrawn, has rating `serious` or `pending`, has a rating outside the four allowed values, or is locked with no Known_Free_On. Every side that is Visible and either cleared or locked with a Known_Free_On appears in its Crate's list. Any search query built from a hidden side's title or performers returns none of the hidden sides.

**Validates: Requirements 4.8, 4.9, 5.2, 5.3, 5.4, 8.3, 8.4, 8.8, 8.10, 8.12**

**Requirement tags:** R2.2, R2.6

**Runs against:** `policy.ts` and `listing.ts` only (pure, no bindings). The test builds `StoredDisc` values from the generated state, calls `policy.assessDisc` and the `listing.ts` functions, and compares with an oracle: the generator labels each side with its intended visibility, and the test checks the result against that label, not against the Policy's own output. The route wiring is covered by integration tests IT-1 and IT-2, not by this property.

**Generators:** Store state generator (Visible, `serious`, `pending`, invalid rating, Withdrawn, cleared, locked with and without a free-on date) and Date generator.

### Property 3: P11 - A cleared, visible record's provenance file names its facts

For any cleared, Visible side and any date on which it is cleared, the provenance text contains the artist, the title, the issue year, the side's source URL, the rule applied to the recording with its end date, the rule applied to the song with its end date, the transfer credit "UCSB Library, Discography of American Historical Recordings", the artist credit, and the closing note `Public domain in the United States as of <date> under the rules above. Other countries may still protect the song. This is our reading of US law, not legal advice.` with the date evaluated. When the rating is `mild` the text contains the content note. The text contains no image link. Every stored name and note appears exactly as stored. The JSON form carries the same facts.

**Validates: Requirements 10.3, 10.5, 10.6, 10.7, 10.12**

**Requirement tags:** R5.1, R2.4

**Runs against:** `provenance.ts` and `policy.ts` only (pure, no bindings). The test assesses a generated disc with the Policy, takes the gate result for a side that is cleared and Visible, builds the provenance data and renders it. The route that serves the file is covered by an example test in workerd.

**Generators:** Catalog generator (names and notes with arbitrary Unicode text, so verbatim output is tested) filtered to cleared, Visible sides at the generated date, and Date generator.

### Property 4: P12 - Locked, hidden, pending and withdrawn records are refused

For any Store state and date, and for every side that is locked, Withdrawn, rated `serious`, `pending` or invalid, and for every unknown id, every audio request (GET and HEAD, every kind and format, with and without a Range header) and every provenance request (with and without `us=confirmed`) returns a response whose status, headers and body are identical to the single Refusal (for HEAD, identical status and headers and no body). The same holds for a requested stem whose row is `withheld`.

**Validates: Requirements 9.1, 9.2, 9.3, 9.10, 9.13, 9.18, 10.9, 10.10**

**Requirement tags:** R5.2, R5.4

**Runs against:** the Worker with local D1 and R2 (workerd). The test seeds the generated state straight into D1 and R2 through the row encoders (so Withdrawn and every rating can be set, which the importer alone could not do in one step), then calls `createWorker(deps).fetch` with an injected clock.

**Generators:** Store state generator and Date generator (converted to a 12:00 UTC timestamp for the injected clock).

### Property 5: P15 - A published stem names its model, version and settings

For any manifest file that the Publisher accepts with status `published`, the stored stem row has a non-empty model, a non-empty version, and settings and quality that are deep-equal to the manifest's. For any manifest file with status `published` and a missing or empty model or version, the Publisher refuses the file and stores no row.

**Validates: Requirements 3.3, 6.7, 6.8**

**Requirement tags:** R3.5

**Runs against:** the Worker test environment (workerd) with local D1 and R2, using the same harness as P6.

**Generators:** Stem generator (includes missing model, missing version, empty strings, `{}` settings for originals, and nested settings) and Store state generator.

### Property 6: P18 - Importing a catalog twice equals importing it once

For any valid catalog file and any US-wide date, importing the file twice on that date leaves every table (`discs`, `sides`, `gate_results`) with the same rows as importing it once, and the second import reports every side as unchanged.

**Validates: Requirements 2.6, 2.7**

**Requirement tags:** R1.1

**Runs against:** the Worker test environment (workerd) with local D1. The test calls `importCatalog` with `env.DB` behind `SqlPort`, dumps the three tables after the first and second import and compares the dumps.

**Generators:** Catalog generator and Date generator.

### Property 7: P19 - Running the unlock twice equals running it once

For any catalog imported on one date and any later US-wide date, running the Unlock_Job twice for the later date leaves `gate_results` and `unlock_runs` with the same rows as running it once. After one run, every side that was locked has a stored result equal to a fresh evaluation for the later date (with `evaluateDisc` for two-sided discs), and every side that was cleared before the run is unchanged.

**Validates: Requirements 11.2, 11.3, 11.4, 11.5, 11.6, 11.8**

**Requirement tags:** R1.5

**Runs against:** the Worker test environment (workerd) with local D1. The test imports the catalog at the earlier date, calls `runUnlock` (the function the `scheduled` handler calls) once or twice for the later date, and dumps the tables.

**Generators:** Store state generator (provides the catalog and its import date) and Date generator (dates clustered around every December 31 and January 1, so some sides change state and some do not).

### Property 8: P25 - Stored gate facts round-trip exactly

For any valid catalog file, after the importer stores it in D1, the facts read back for every side and disc (issue year, catalog number, US-issue flag, source URL, rights year, traditional flag, version registration, with every confidence, and the evidence, notes, sleeve details, credit, rating and content note) deep-equal the facts in the file, including `null`, `false` and `0`. For any US-wide date, the gate result computed from the stored facts equals the gate result computed straight from the file.

**Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.16, 3.2**

**Requirement tags:** R1.1

**Runs against:** the Worker test environment (workerd) with local D1. It cannot run against `policy.ts` alone, because the risk it guards against is in SQLite storage and the row mapping. The read-back goes through `decodeDisc`, and the gate result for the stored side comes from `policy.assessDisc`, compared with `evaluate` or `evaluateDisc` called directly on the file's facts.

**Generators:** Catalog generator (null and non-null facts, `false` values, all three confidences, the three `versionRegistration` forms, one-sided and two-sided discs) and Date generator.

## Error Handling

The system fails closed: an error, a missing row or an unexpected value ends in a refusal, never in an allow.

| Situation | Result |
| --- | --- |
| Row missing, undecodable, or holds a value outside its allowed set (confidence, rating, crate, boolean, JSON) | `decodeDisc` fails for the whole disc. The Policy returns `malformed` or `rating-invalid`. Routes return the Refusal. Listings leave the disc out. |
| D1 call fails or times out | The request ends in the Refusal. The error is logged with a category, not its text. |
| R2 `head` or `get` fails, the object is missing, or its size differs from the stored `bytes` | Refusal. |
| Clock gives a non-finite number or a date outside 1800 to 2100 (`currentUsWideDate` returns `null`) | Refusal. The importer and the queue writer exit 1. |
| `policy` throws | The route's outer `try`/`catch` returns the Refusal. The scripts treat it as a refusal of that item. The Policy functions also catch their own errors and return `malformed`. |
| Any exception inside a route | Refusal. No message, stack or id reaches the response. |
| Wrong method | `405` with `Allow` and `Cache-Control: no-store`. Audio returns it before touching D1 or R2. |
| Bad `q`, `year` or missing `us=confirmed` | `400`. The Provenance_Route reaches the `us` check only after the Policy has allowed the record. |
| Unsatisfiable Range on an allowed stem | `416` with `Content-Range: bytes */<size>`. |
| Unlock fails on one disc | That disc's rows stay as they were. The failure is logged and counted in `unlock_runs.failed`. Other discs continue. |
| Import validation error | Nothing is written. Every error is printed with its JSON path. Exit 1. |
| Import would withdraw sides without `--withdraw-missing` | The ids are printed, nothing is written, exit 1. |
| A `cf` call fails partway through an import or a publish | The script prints the failure and exits 1. Running it again completes the work, because every write is an upsert. |
| Publisher refuses a file | The file is skipped, listed with its reason at the end, and the exit code is 1. |

Logging: `logRefusal(reason, id)` writes `{ "event": "refusal", "reason": "<category>", "id": "<id>" }`. The id is logged only when it matches `^[a-z0-9][a-z0-9-]{0,99}$`, so request text cannot inject log lines. No title, performer, note or evidence is logged (Requirement 13.4). Timing differences between refusal paths are not hidden; the design protects status, headers and body only.

## Testing Strategy

### Layers and environments

| Layer | Runs in | Library |
| --- | --- | --- |
| `tests/rights/**` (existing, unedited) | Node (Vitest project `node`) | Vitest 5.1.0, fast-check |
| `tests/catalog/**`, `tests/worker/**` | workerd (Vitest project `workerd`) with local D1 and R2 | `@cloudflare/vitest-plugin`, fast-check |
| CLI adapter tests (`tests/catalog/cli/**`) | Node | Vitest |

`vitest.config.ts` defines two projects. The `workerd` project uses `cloudflareTest({ config: true, miniflare: { bindings: { TEST_MIGRATIONS } } })`, where `TEST_MIGRATIONS` comes from `readD1Migrations("migrations")`, and a setup file that calls `applyD1Migrations(env.DB, env.TEST_MIGRATIONS)`. `config: true` loads the bindings from `cloudflare.config.ts`, so tests use the same names as production (`DB`, `AUDIO`). The plugin's actual configuration API, including how to attach `cloudflareTest()` to one project and leave the rights project in Node, is checked against the installed package's own documentation and types before `vitest.config.ts` is written; nothing is guessed. The plugin is assumed not to isolate D1 and R2 state per test, so tests reset tables in a helper. No test calls Cloudflare's network (Requirement 14.6).

The launch catalog is loaded in tests with a Vite JSON import, because workerd has no file system. Tests that need a clean database delete rows from `unlock_runs`, `stems`, `gate_results`, `sides` and `discs` in a helper before each case or each property run.

### Property-based tests

All eight properties above use fast-check with `numRuns` of at least 100, one `fc.assert` per property, one file per property named `tests/catalog/P<N>-<slug>.property.test.ts`. Generators are only in `tests/catalog/generators.ts`.

| Property | File | Runs against | Generators |
| --- | --- | --- | --- |
| P6 | `P6-sha256-matches-bytes.property.test.ts` | Worker, local D1 and R2 | Stem, Store state |
| P7 | `P7-hidden-never-appear.property.test.ts` | `policy.ts` + `listing.ts` (pure) | Store state, Date |
| P11 | `P11-provenance-names-facts.property.test.ts` | `provenance.ts` + `policy.ts` (pure) | Catalog, Date |
| P12 | `P12-refused-identical.property.test.ts` | Worker, local D1 and R2 | Store state, Date |
| P15 | `P15-published-stem-names-model.property.test.ts` | Worker, local D1 and R2 | Stem, Store state |
| P18 | `P18-import-twice-equals-once.property.test.ts` | Worker, local D1 | Catalog, Date |
| P19 | `P19-unlock-twice-equals-once.property.test.ts` | Worker, local D1 | Store state, Date |
| P25 | `P25-stored-facts-round-trip.property.test.ts` | Worker, local D1 | Catalog, Date |

The Catalog generator also exports `invalidCatalogFile`, which mutates a valid file at a chosen path (bad confidence case, year of 1799 or 2101, a `versionRegistration` of the wrong shape, an unknown crate or rating, a duplicate id, zero or three sides, a wrong `format`). It feeds the validator unit tests only.

### Integration tests: the routes call the Policy

`createWorker({ policy, now })` takes the Policy as a dependency, with the real module as the default. Each test seeds a record that the real Policy would serve and passes a stand-in `policy` built by spreading the real one and replacing one function.

| Test | Stand-in | Assertion |
| --- | --- | --- |
| IT-1 Catalog_API | `assessDisc` wrapped to record its calls; `decideRecordPage` returns refuse | `GET /api/records/:id` returns the Refusal although the record is servable; `assessDisc` was called with the stored disc and the injected date. Repeated for `/api/crates/:crate`, `/api/search` and `/api/arrivals`, where a refusing `listing` decision makes the list empty. |
| IT-2 Catalog_API, hidden | real Policy | A record rated `pending` is absent from every route and returns the unknown-id Refusal. |
| IT-3 Audio_Route | `decideAudio` returns refuse | `GET` and `HEAD /audio/:id/:kind` return the Refusal, and R2 `get` was never called. |
| IT-4 Provenance_Route | `decideProvenance` returns refuse | The Refusal comes back for `us=confirmed` and for no `us`, and no 400 appears. |
| IT-5 Unlock_Job | `decideUnlock` returns skip | `runUnlock` writes no `gate_results` row and logs zero evaluated sides; with `update` it writes the Policy's result. |
| IT-6 Policy throws | `decideAudio`, `decideProvenance`, `assessDisc` throw | Every route returns the Refusal (Requirement 4.7). |
| IT-7 Scripts | stand-in passed to `importCatalog`, `publish` and `buildQueue` | A refusing `decidePublish` stores nothing; a refusing `decideQueue` yields empty lists; the importer's counts come from `assessDisc`. |

### Fixture cross-check (`tests/catalog/fixture-verdicts.test.ts`)

1. Import `data/catalog/launch-catalog.json` and `tests/catalog/fixtures/expected-verdicts.json` with Vite JSON imports. Neither file is opened for writing and the test has no update or snapshot mode.
2. Validate the catalog and run `importCatalog` into local D1 once for `2026-11-14` and once for `2027-01-01`, passed as `CalendarDate` values. A separate example checks that `usWideDate(Date.UTC(2027, 0, 1, 12))` is `2027-01-01` and `usWideDate(Date.UTC(2027, 0, 1, 11, 59))` is `2026-12-31`.
3. For each date, read `gate_results` and normalise each side to `{ status, lockReason, freeOn, shop }`, where a missing lock reason is `null` and `freeOn` is `YYYY-MM-DD` or `null`. The fixture's `lockReason: null` means cleared (Requirement 14.9).
4. Collect every difference (field `status`, `lockReason`, `freeOn` or `shop`) as `{ side, date, field, expected, actual }`. A side in the catalog but not the fixture, and a side in the fixture but not the catalog, are differences too. The test does not stop at the first one.
5. When the list is not empty, print all of it as a table with the line "Both the rights rules and the fixture can be wrong. The owner decides which reading is right; this test changes neither." and then fail with `expect(differences).toEqual([])` (Requirements 14.7 and 14.8).

The comparison also covers the fixture's `shop` field on both dates (Requirement 14.10), through the Policy: "in the shop" means cleared and Visible; "arriving YYYY-MM-DD" means Arriving with that free-on date on the date compared; "pending review" means rating `pending`; "hidden" means rating `serious`; "not listed (<reason>)" means Visible and locked with no Known_Free_On, with that lock reason. Step 3 therefore also derives a `shop` value for each side from `policy.assessDisc`, and step 4 records a `shop` difference like any other. Differences are printed the same way, and neither the rules nor the fixture is changed by the test.

### Unit and example tests

- Validator: one test per criterion in Requirement 1, using `invalidCatalogFile`; every mutated path appears in the error list; a valid file produces no errors.
- `d1-mapping`: `encodeBool`/`decodeBool`, `encodeFact`/`decodeFact`, the three `versionRegistration` forms, and decoding synthetic bad rows (confidence `"HIGH"`, rating `"Pending"`, boolean `2`, year `1799`, broken JSON). Every bad row decodes to a failure and the Policy refuses it (Requirement 3.7).
- Policy: garbage input to every function never returns `allow` and never throws. A source check confirms `policy.ts` imports nothing from `node:`, D1, R2, `crypto` or a clock.
- `parseRange`: `a-b`, `a-`, `-n`, a start past the end, `bytes=-0`, malformed headers and multiple ranges.
- `refusal()`: GET and HEAD produce the same status and headers, and the body is empty only for HEAD. Every path in the Worker that refuses is compared with `refusal()`.
- Routes: crate names, arriving shape (no `stems`), mild note, bio present and absent, 400s, 405s with `Cache-Control: no-store`, default format `mp3`, 206 with `Content-Range`, 416, allowed HEAD parity with GET, R2 failure, size mismatch.
- A stale stored result: set `gate_results.status` to `cleared` for a locked side and check that no route serves it (Requirement 8.14).
- Provenance route: the order of checks (hidden with no `us` gives the Refusal, not 400; cleared with no `us` gives 400).
- Bios: strict parser, with a small fast-check test that a bio is stored only when `approved` is exactly `true` and at least one `sources` URL exists.
- Queue: membership against an oracle from the Store state generator, and two runs on the same data give identical bytes.
- Publisher: 6.9 (original), 6.10 (locked with free-on date), 6.11 (out-of-set values), 6.12 to 6.14 (skip, report, exit code).
- Unlock: fault injection makes one disc's write fail, and the other discs update (Requirement 11.7).
- `cf-ports.ts`: `buildCfCommand` appends `--local` unless `--remote`, and never builds a command with `--remote` by default (Requirements 2.14, 6.16, 7.6).
- Smoke tests: `cloudflare.config.ts` bindings, cron `0 12 * * *`, run-first patterns, no `domains`; no `wrangler.*` file; no `rating =` write outside the importer; no `data/catalog` mention under `src/app/`; migration applies; a duplicate `(side_id, kind, format)` is rejected; `cf deploy` appears in no script.

### Tooling and CI changes

- `package.json`: Vitest stays at 5.1.0 and its version is not changed. `@cloudflare/vitest-plugin` (1.9.0, peer range `"vitest": "^4.1.0 || ^5.0.0"`) is pinned exactly, with no caret or tilde. The rights tests must pass unedited (Requirements 14.12 to 14.14). If any rights test would need a change, work stops and the owner is told. New pinned dev dependencies: `@cloudflare/vitest-plugin`, `cf`, `@cloudflare/vite-plugin`, `vite`, `@vitejs/plugin-react`, `react`, `react-dom`, `tsx`. New scripts: `catalog:import`, `catalog:publish`, `catalog:queue`, `test:catalog`. The existing `test:rights` is unchanged. `typecheck` runs `cf workers types` before `tsc` (see Decisions, item 4). All scripts run in PowerShell 7 and in npm's default shell, with no bash-only syntax.
- `tsconfig.json` keeps `src/rights`, `src/app` and `tests/rights`. A new `tsconfig.worker.json` covers `src/catalog`, `src/worker`, `tests/catalog`, `tests/worker`, `cloudflare.config.ts` and `.cloudflare/types`, with the Workers runtime types and `@cloudflare/vitest-plugin/types`. The split avoids a clash between the DOM types and the Workers types.
- `.gitignore` gains `.cloudflare/`, which holds the local D1 and R2 state, including audio files.
- A new workflow `.github/workflows/catalog-tests.yml` runs on every push and pull request with the same setup as `rights-tests.yml` (checkout, Node 22, `npm ci`), then `npm run typecheck` and `npm run test:catalog`. `rights-tests.yml` is not changed, so the rights check keeps its name and its results.
- No step runs `cf deploy` (with or without `--dry-run`), any `--remote` command, or any command that needs credentials.

## Decisions

The owner answered every question raised in earlier drafts. These answers are final.

1. **Test package.** Use `@cloudflare/vitest-plugin`, pinned exactly. `npm view` shows version 1.9.0 with the peer range `"vitest": "^4.1.0 || ^5.0.0"`, so it accepts Vitest 5.1.0. Vitest stays at 5.1.0 and nothing about Vitest changes. The rights tests must pass unedited; if one would need a change, work stops and the owner is told. Tooling tasks check the plugin's actual configuration API against its own documentation and package, with no guessing.
2. **`cloudflare.config.ts` fields.** The first implementation tasks confirm every field and argument against the installed CLI's help output (`npx cf <command> --help`) before the file is written.
3. **`cf` local commands.** The same tasks confirm every command and argument before `cf-ports.ts` is written. If `cf d1 raw` can take a file or bound parameters, that is used and `sql-literal.ts` is dropped. If the cf local commands cannot do the job, work stops and the owner is told. Miniflare is not substituted.
4. **`cf workers types` in CI.** Accepted as written: assumed to run offline; otherwise the `Env` interface is written by hand in `src/worker/env.ts`.
5. **Placeholder app.** Accepted as written: a one-page React placeholder proves asset serving.
6. **Originals.** The originals manifest already names a model ("original transfer") and a version ("UCSB DAHR access copy") on every file, so the rule stands: published files need a model and a version.
7. **HEAD `Content-Length`.** Accepted as written: a test pins the behaviour, and if workerd drops the header it is removed for both GET and HEAD.
8. **Ambiguous requirements.** Accepted as written: (a) arrivals for a year include every Listable record whose free-on date is that January 1; (b) the gate is re-run for listings as well as record pages; (c) `q` is trimmed before the empty check and the 100-character limit applies to the trimmed text; (d) both `published` and `withheld` files are uploaded when accepted; (e) the transcript list includes pending vocal sides that are still locked; (f) unknown keys in a catalog file are ignored with a warning; (g) `kbps` is a positive integer or `null`, and `quality` may be `null` only for an `original`.
9. **Vitest project syntax.** Accepted as written, checked against the plugin's own documentation before `vitest.config.ts` is written.
10. **Test isolation.** Accepted as written: the design assumes no per-test isolation and resets tables in a helper.
11. **Bio format.** As designed: a leading `---` block with `approved: true` and a `sources:` list of `- <url>` lines, then the text. Anything else yields no bio.
12. **Windows command-line length.** Accepted as written: at most 20,000 characters per `cf` call.
13. **`STRICT` tables.** Accepted as written: not used; CHECK constraints and decode-time validation do the same work.
14. **Fixture `shop` field.** The fixture cross-check compares `shop` on both dates, as described under Fixture cross-check. Neither the rules nor the fixture is changed by the test.
15. **Compatibility date.** Accepted as written: the day implementation starts. The Worker name `gramophantom` differs from `gramophantom-holding`, which keeps the domains until launch.

Standing constraints for all implementation work:

- No `cf deploy` (with or without `--dry-run`) and no command with `--remote`.
- No Cloudflare resource is created.
- No Wrangler config file is added.
- Nothing is downloaded with `Invoke-WebRequest` or `curl`; documentation is read only through `web_fetch` or the cloudflare-docs MCP search.
- Every checkpoint runs `npm run typecheck`, `npm run test:rights` and `npm run test:catalog` from PowerShell.
15. **Local database and parameters (owner, after checkpoint 2).** No `sql-literal.ts`. `cf-ports.ts` binds every value as a text parameter and casts in the SQL; a null is the fixed keyword `NULL`. The scripts use one fixed identifier for migrations and queries, matched to the database `cf dev` binds `DB` to. If that needs an `id` in `cloudflare.config.ts`, work stops and the owner is asked.
16. **Publisher skip check (owner).** Compare the stem row's SHA-256 and byte count with the manifest, plus the object's size from R2. No custom metadata.
17. **Commits (owner).** One local commit per checkpoint, never pushed.
