# iPolutWise

Household pollution monitoring with AI: photograph a room to find plastics and fabrics, estimate how
many microplastic particles an item releases, and check radon readings against WHO and EPA levels.

| Step | What it does | Where |
|---|---|---|
| Sense | Phone camera, user answers, Arduino water sensors | `public/`, `sensors/` |
| Identify | Material map of the photo, item and plastic type | `server.py`, `public/app.js` |
| Describe | Temperature, time, contact area, frequency | `public/flow.js` |
| Estimate | Microplastic release regression, radon flags | `public/flow.js`, `public/data.js` |
| Act | Home dashboard, tips, chat helper | `public/` |

The radon readings in the app are samples, and the release estimates come from a small set of
published measurements, so treat them as order-of-magnitude figures. Quantum sensing is not defined yet.

## What is in this repo
- **Repo root**: the live web app (`server.py`, `public/`, `Dockerfile`, `render.yaml`). It stays at the
  root because Render builds from there. The live site currently deploys from a separate repo, so merging here does not change it.
- **[sensors/](sensors/)**: Arduino sketches, Python loggers, notebooks and recorded runs.
- **[offline-scanner/](offline-scanner/)**: earlier material scanner that runs a model in the browser, with no Claude API.

Videos, model weights and API keys are deliberately not stored here.

# Web app (proof of concept)

Four screens: **Detect** (photo colour-coded by material), **Variables** (how an item is used),
**Estimate** (microplastic release from a regression on sample study data) and **Home**
(sample radon readings with WHO/EPA flags, quantum sensing placeholder, tips, chat helper).

`server.py` serves `public/` and calls Claude (`claude-opus-5-5`) for the photo analysis and the chat.
The API key stays on the server; the phone never sees it.

## Credentials
The server needs Claude API access. On your own Mac, either run `ant auth login`
(browser sign-in to a Claude Console account, no key to copy), or put an API key from
https://platform.claude.com into a `.env` file (copy `.env.example`). On a host, set
`ANTHROPIC_API_KEY` in the host's environment settings. API calls are billed to that Console account.

## Run on your Mac
Double-click `run.command`. It sets itself up on first run (Python 3 needed), then prints
two addresses: one for the Mac, one for your phone on the same Wi-Fi.

## Put it online (works anywhere, HTTPS)
- **Render** (free tier): push this folder to a GitHub repo, then in Render choose
  New > Blueprint and pick the repo; `render.yaml` sets it up. Add `ANTHROPIC_API_KEY` when asked.
- **Any Docker host** (Fly.io, Railway, Google Cloud Run, a VPS): `docker build -t ipolutwise .`
  then run with `-e ANTHROPIC_API_KEY=... -p 8080:8080`.

On a public address anyone with the link can use your API credit. The server limits each
IP to 40 Claude calls per 10 minutes (`RATE_LIMIT_PER_10_MIN`); add a login before sharing widely.

## Your own data
Screen 3 > "Use your own data" takes CSV (item, polymer, use, tempC, minutes, areaCm2, particles, source)
and retrains in the browser. To change the built-in sample, edit `public/data.js`.
