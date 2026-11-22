# Gramophantom — Structure

```
gramophantom/
├── .github/
│   └── workflows/                # CI pipelines
├── .kiro/                        # Never gitignored
├── cloudflare.config.ts          # Cloudflare deploy config (no wrangler files)
├── package.json
├── tsconfig.json
│
├── migrations/                   # D1 schema migrations
│
├── scripts/                      # Build and dev tooling, run with tsx; never shipped
│   ├── check-licenses.ts         # npm run check:licenses (fails on GPL, LGPL, AGPL or empty licenses)
│   ├── check-bundle.ts           # Production bundle check
│   ├── make-fixture-stems.ts     # Generates small fixture stems
│   └── spike/                    # Dev-server-only spike page; never imported by the app or built
│
├── data/
│   └── catalog/                  # Launch catalog data
│       ├── launch-catalog.json
│       ├── bios/
│       ├── content/
│       └── research/
│
├── src/
│   ├── worker/                   # Cloudflare Worker (API, cron, asset serving)
│   │   ├── index.ts              # Worker entry point
│   │   ├── routes/               # Route handlers
│   │   └── cron/                 # January 1 unlock trigger
│   │
│   ├── app/                      # React + Vite frontend
│   │   ├── main.tsx
│   │   ├── engine/               # Only place that touches AudioContext, Tone, wavesurfer and the stretcher
│   │   ├── audio/                # Pure audio logic: no AudioContext, no DOM, no I/O
│   │   ├── screens/
│   │   │   ├── ShopFloor/
│   │   │   ├── Turntable/
│   │   │   ├── SeanceTable/
│   │   │   └── ExportSheet/
│   │   └── components/           # Shared UI components
│   │
│   ├── catalog/                  # Importer: runs the rights gate over data/catalog/
│   │
│   └── rights/                   # Pure rights-gate module — no I/O, no DB calls
│       ├── index.ts              # Public API: evaluate, evaluateDisc, usWideDate + all types
│       ├── gate.ts               # Evaluation pipeline; evaluate() and evaluateDisc()
│       ├── recording.ts          # Recording term formulas
│       ├── song.ts               # Song term formulas
│       ├── date.ts               # usWideDate(utcTimestamp) → CalendarDate
│       └── types.ts              # Shared types (GateResult, Confident<T>, CalendarDate…)
│
├── tests/                        # Mirrors src/
│   ├── rights/
│   │   ├── generators.ts         # Shared fast-check generators
│   │   ├── date.test.ts
│   │   ├── recording.test.ts
│   │   ├── song.test.ts
│   │   ├── gate.test.ts
│   │   ├── P<N>-<slug>.property.test.ts   # N from the rights-gate spec (P1–P5, P14…)
│   │   └── P24-song-term-boundary.property.test.ts
│   ├── worker/
│   │   └── routes.test.ts
│   ├── catalog/
│   │   └── importer.test.ts
│   ├── pipeline/                 # pytest + Hypothesis
│   └── app/
│       └── (component tests)
│
└── pipeline/                     # Python audio pipeline (overnight, never in request path)
    ├── .venv/                    # Repo-local virtual environment (.gitignore'd)
    ├── requirements.txt
    ├── __init__.py               # pipeline/ is the Python package itself
    ├── __main__.py
    └── night.py                  # Entry point, plus its modules alongside
```

Run from the repo root with `python -m pipeline.night`. Pipeline tests live in `tests/pipeline/`.

## Key conventions

- `src/rights/` is a pure TypeScript module: no file I/O, no database calls, no HTTP. It takes data in and returns a typed result. The Worker and `src/catalog/` import it; it imports nothing outside itself.
- `src/app/engine/` is the only place that touches `AudioContext`, Tone, wavesurfer and the stretcher. Screens call the engine; the engine calls the pure modules.
- `src/app/audio/` is pure: no `AudioContext`, no DOM, no I/O. It takes data in and returns data.
- `scripts/` holds tooling run with `tsx`. It typechecks under `tsconfig.cli.json` and is never part of the app bundle.
- The Python pipeline never decides rights. It only processes records the catalog already marks cleared. It cannot import `src/rights/`.
- All tests live under `tests/`, mirroring `src/`. One convention keeps hooks and CI simple.
- Property tests are named `P<N>-<slug>.property.test.ts`, where N is the property ID from the rights-gate spec. Shared fast-check generators live in `tests/rights/generators.ts`.
- `tests/rights/` is protected: a hook blocks edits there without explicit approval.
- The Night Shift Crew app lives in its own repo, `gramophantom-night-shift`, not here.
- `pipeline/.venv/` is listed in `.gitignore`. The audio pipeline always installs into that environment; never into any other Python environment.
