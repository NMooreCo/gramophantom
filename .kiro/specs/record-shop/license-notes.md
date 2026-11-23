# License notes

## signalsmith-stretch 1.3.2

- The license is MIT, read from the `license` field of the package's `package.json`. The npm tarball has no LICENSE file.
- The upstream C++ library's `LICENSE.txt` ([Signalsmith-Audio/signalsmith-stretch](https://github.com/Signalsmith-Audio/signalsmith-stretch/blob/main/LICENSE.txt)) is also MIT, Copyright (c) 2022 Geraint Luff / Signalsmith Audio Ltd. Read with `web_fetch` during task 5.2.

## tone 15.1.22

- MIT, from its `package.json`.

## `npm run check:licenses` result (task 5.2)

Exit code 1, with two findings. Both are the prebuilt `sharp` image binaries that ship with the Cloudflare dev tooling:

| Package | License field |
| --- | --- |
| `@img/sharp-win32-x64@0.35.5` | `Apache-2.0 AND LGPL-3.0-or-later` |
| `@img/sharp-wasm32@0.35.5` | `Apache-2.0 AND LGPL-3.0-or-later AND MIT` |

Path: `@cloudflare/vite-plugin@2.0.0-rc.3` > `miniflare@5.20261119.0-beta` > `sharp@0.35.5` > `@img/sharp-*`.

These are dev-time dependencies of the Cloudflare local runtime. They are not imported by `src/` and not part of the Vite production bundle. The check is deliberately not loosened to hide them. `tone` and `signalsmith-stretch` pass. The owner needs to decide whether to accept these two as a documented exception (for example an allowlist in `check-licenses.ts`) or handle them another way.

## Accepted by the owner: sharp exception in `check-licenses.ts`

The owner has accepted the sharp packages as a documented exception. `scripts/check-licenses.ts` exports `ALLOWED_EXCEPTIONS`, which allows exactly these two packages while their license field is exactly the recorded string:

| Package | Recorded license | Reason |
| --- | --- | --- |
| `@img/sharp-win32-x64` | `Apache-2.0 AND LGPL-3.0-or-later` | accepted by owner: dev-time tooling via miniflare; not in the browser bundle |
| `@img/sharp-wasm32` | `Apache-2.0 AND LGPL-3.0-or-later AND MIT` | accepted by owner: dev-time tooling via miniflare; not in the browser bundle |

The script prints each allowed exception with its reason. If either license string changes, the package fails again. Any other package with GPL, LGPL or AGPL (including `tone` or `signalsmith-stretch` if they changed) still fails.
