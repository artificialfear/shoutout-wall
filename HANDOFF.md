# HANDOFF — Shoutout Wall

## What it is
Post-concert shoutout wall for Raven Band. GitHub Pages front end (artificialfear/shoutout-wall) + Apps Script web app bound to a Google Sheet on Mat's **personal Gmail** (same pattern as the Band Ninja admin script). Replaces the old walk-up-to-the-viewboard shoutout wall, which crashed and lost messages.

## Decisions Mat made (Dec 10, 2026)
- Every shoutout needs his approval before it shows (status Pending → Approved/Hidden).
- Signed: sender name + band shown on the card.
- Wall is viewed both on the viewboard in class and on students' devices — devices only after he turns on "revealed".
- Repo under artificialfear.
- Students style their cards: card color, writing color, font (handwritten / marker / neat), up to 3 stickers, optional drawing.
- No photo uploads (privacy/photo opt-outs, moderation burden). Raise again only if Mat asks.

## Architecture
- `apps-script/Code.gs` — `doGet` (config, public wall) / `doPost` (submit, admin*). Sheets: `Shoutouts`, `Walls`. Director key in Script Properties (`DIRECTOR_KEY`), menu to show/change it. 10 wrong keys → 10-minute lockout (CacheService).
- Text that starts with `= + - @` is stored with a leading apostrophe so it can't become a formula.
- Drawings are stored as stroke JSON in a 600×400 space (`{"s":[[colorKey,size,[x,y,...]]]}`), ≤40,000 chars (one cell is 50,000 max), colors/sizes from a fixed palette, coordinates clamped. Rendered as SVG so they're sharp on the viewboard.
- Flags (just for review, nothing is blocked): word list, same name as sender, all caps, has drawing.
- Rate limit 12 shoutouts / name / 10 min; duplicate sends within 5 min are ignored.
- Front end: `assets/common.js` (palettes — must match Code.gs — API, card renderer), `student.js`, `wall.js`, `admin.js`. Fonts (Patrick Hand, Permanent Marker, OFL) bundled in `assets/fonts`. No CDNs.
- Requests use `Content-Type: text/plain` POSTs to avoid CORS preflight against Apps Script.
- `?api=` URL param overrides the API (only script.google.com or localhost) — used by tests.
- Director key: sessionStorage by default, localStorage if "Remember on this device". If the key is present, wall.html shows a director preview before reveal.
- Run `python3 tools/version.py` before committing (content-hash `?v=` on assets).

## Tests
- `node tests/backend.test.js` — 14 tests, Code.gs in a vm with Apps Script mocks (`tests/gas-mock.js`).
- `python3 tests/e2e.py` — starts `tests/server.js` (static site + fake /exec running the real Code.gs), drives student → director → wall in Chromium, screenshots in `tests/shots/`.
- Fictional students only.

## Open items
- Mat to: create the repo + Pages, create the Sheet, paste Code.gs, run Set up sheets, deploy web app, send the /exec URL (goes in config.js).
- Confirm student Chromebooks can reach script.google.com / script.googleusercontent.com on the school network (the reflection form works, but Apps Script web apps haven't been tested on student devices).
- First wall is created by setup as "Winterlude Shoutouts".
