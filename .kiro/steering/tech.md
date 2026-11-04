# Gramophantom — Tech

## Infrastructure

One Cloudflare Worker serves the React app (Vite) as static assets, plus the API and the audio. R2 holds originals and stems, because static assets are capped at 25 MiB a file. D1 (SQLite) holds the catalog, rights evidence and provenance. A Cron Trigger on the Worker runs the January 1 unlock at 12:00 UTC.

Deploy with Cloudflare's cf CLI and a `cloudflare.config.ts`; never add Wrangler config files. The cf CLI is newer than the model's training data, so look up its commands in Cloudflare's documentation instead of guessing. `gramophantom.com` and `www.gramophantom.com` are custom domains, currently on a holding-page Worker called `gramophantom-holding`; this project's Worker takes both over at launch.

## Development environment

Windows 11, PowerShell 7, Node 22 with npm, Python 3.13. Every command and package.json script must run in PowerShell, with no bash-only syntax. The audio pipeline gets its own virtual environment inside the repo; never install packages into any other Python environment.

## Frontend

The Web Audio API with Tone.js runs the seance table; wavesurfer.js draws waveforms.

## Language and tests

TypeScript in strict mode for the app and the Worker. Tests use Vitest, with fast-check for property-based tests.

## Audio pipeline

Python 3.13 on a Windows PC with an RTX 5090 (PyTorch with CUDA, ffmpeg, audio-separator, SAM Audio, librosa), tested with pytest and Hypothesis. It runs overnight from a Kiro Crew app and never sits in the request path: the web app only streams finished files.

Every published stem records the model, version and settings that made it.
