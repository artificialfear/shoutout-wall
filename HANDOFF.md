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
- Drawings: 600×400 space, ≤40,000 chars (one cell is 50,000 max), ≤800 strokes, ≤40,000 points, fixed palette, coordinates clamped, rendered as SVG. Stored in compact **v2** `{"v":2,"s":[[colorKey,size,"<points>"]]}`: first x,y as 2 base64url chars each, then per-coordinate deltas (−31..31 = 1 char, else `_`+2 chars) — ~2 chars/point vs ~8. Codec is duplicated in Code.gs (`encodePoints_`/`decodePoints_`) and common.js; keep them identical. Server still accepts the old `{"s":[[c,size,[x,y,...]]]}` and re-stores as v2; old rows already in the sheet render as-is.
- Flags (just for review, nothing is blocked): word list, same name as sender, all caps, has drawing.
- Rate limits: 12 shoutouts / name / 10 min; whole wall 60 / minute (CacheService `wallmin:`) and 300 Pending per wall (`pendingCount_` reads the Wall ID + Status columns). Duplicate sends within 5 min are ignored.
- Public time (1.9.0): Walls column G "Public Until". Revealing sets it to now + 14 days unless a later date is already set; director can pick today..+90 days (`parsePublicUntil_`, end of day, script time zone America/New_York). Public wall/`?wall=ID` only serves cards while `isPublic_` (revealed AND not past Public Until); after that it returns `revealed:false, expired:true`. adminPreview ignores it. Old sheets get the column added by `migratePublicUntil_` on the first request (already-revealed walls get 14 days from then). `now_()` exists so tests can move the clock.
- Director key: the right key always works; wrong guesses are counted globally (10 → "too many" for wrong guesses only). New keys: RAVEN- + 10 chars from SHA-256 of a UUID. Custom keys ≥ 10 chars.
- Errors: doGet/doPost send a generic message; the real error goes to console.error (Executions log).
- Front end: `assets/common.js` (palettes — must match Code.gs — API, card renderer), `student.js`, `wall.js`, `admin.js`. Fonts (Patrick Hand, Permanent Marker, OFL) bundled in `assets/fonts`. No CDNs.
- Requests use `Content-Type: text/plain` POSTs to avoid CORS preflight against Apps Script.
- `?api=` URL param overrides the API (only script.google.com or localhost) — used by tests.
- Director key: `SW.savedKey/saveKey/clearKey` in common.js. sessionStorage by default; "Remember on this device" also stores it in localStorage with `sw-key-exp` (30 days). A remembered key without an expiry (pre-1.9.0) is deleted. If the key is present, wall.html shows a director preview; a rejected key is cleared everywhere (no retry loop).
- QR code: `assets/qrcode.js` (qrcode-generator, MIT, bundled). wall.html shows a big QR in the closed view and a corner badge on the revealed wall while the wall is open for submissions; 📱 QR button toggles it.
- Live wall: wall.js polls every 10–13 s (skips while the tab is hidden) and only redraws when cards were added/removed; new cards render first with `.new`. Server caches the public wall JSON for 5 s (CacheService key `pubwall`), cleared on any director change.
- Full screen: `body.is-fs` hides the top bar (fullscreenchange), F key toggles, fallback if requestFullscreen is refused.
- Full-screen control bar (`#fsBar`, buttons proxy-click the top-bar buttons via `data-proxy`) shows on any pointerdown for 6 s; `#fsHandle` is always visible. Touch viewboards have no Esc/hover — don't rely on either.
- Fit all (`body.fit-all`): binary-searches `--wall-scale` until the grid fits the viewport; re-fits after each render, resize and full-screen change. Doesn't save to localStorage; A−/A+, Auto-scroll and Spotlight turn it off.
- Wall cards are wrapped in `.card-slot` (padding-top holds the tape/stickers) — some viewboard browsers draw overhang above a column-top note at the bottom of the previous column. In Fit all, new notes use a fade (no scale >1) and the wall re-fits 1.2 s after each render.
- Run `python3 tools/version.py` before committing (content-hash `?v=` on assets).

## School Chromebook transport (Dec 10, 2026)
- Student Chromebooks could open the /exec URL directly but fetch() from github.io failed ("Couldn't reach the wall"). Fallback in common.js: reads → JSONP (`callback` param, Code.gs returns JAVASCRIPT); student submits → hidden form POST (`payload` field) + JSONP `?action=status&cid=` poll (CacheService `cid:` key, 6 h). Once fetch fails, sessionStorage `sw-transport=jsonp` skips fetch. Force with `?transport=jsonp`.
- Director page and wall preview still use fetch (they run on Mat's devices).
- `tests/e2e_nocors.py` simulates the blocked fetch (API server without CORS headers on a different origin).

## Drawing pad (iPads)
- `view {z,x,y}`: drawing point d shows at (d − off)·z; strokes are always stored in the 600×400 drawing space. One pointer draws; a second pointer cancels the live stroke and starts a pinch (zoom 1–4×, pans with the midpoint); no drawing until every finger is lifted.
- iOS selection/callout blocked with CSS (`-webkit-touch-callout`, `user-select`) plus preventDefault on canvas touchstart/touchmove and contextmenu/selectstart/gesture* on the draw area.
- `tests/touch_test.py` drives multi-touch through CDP.

## Tests
- `node tests/frontend.test.js` — key storage/expiry, noindex on every page.
- `node tests/backend.test.js` — 24 tests, Code.gs in a vm with Apps Script mocks (`tests/gas-mock.js`).
- `python3 tests/e2e.py` — starts `tests/server.js` (static site + fake /exec running the real Code.gs), drives student → director → wall in Chromium, screenshots in `tests/shots/`.
- Fictional students only.

## Live setup (Dec 10, 2026)
- Sheet: "Raven Band Shoutout Wall Data" (personal Gmail) — https://docs.google.com/spreadsheets/d/1hG9On7mHMfrLrVWJyqEMhOcxgVTy9UAXMO0pV2rVGWk/edit
- Apps Script project: "Shoutout Wall Backend" (bound) — deployment "Shoutout Wall v1", Execute as Me, Anyone. URL is in config.js. Update by editing that deployment to a new version, never a new deployment.
- Director key lives in Script Properties (Sheet menu → Shoutout Wall → Show director key). Not stored in the repo.

## Reverted: v1.7 "faster wall" (Dec 10, 2026)
- Tried a JS-masonry wall (notes built once, positioned with transforms, scaled container, content-visibility, ResizeObserver). Fast in headless Chromium, but on the real viewboard Mat found auto-scroll very janky and Fit all not showing every note. Reverted to the 1.6.0 wall the same day. Don't re-ship that approach without testing on the actual ViewSonic viewboard browser first.
- Likely culprits on the viewboard: content-visibility:auto on scaled/transformed content (re-render during scroll), scaling a 145-note layer with transform (re-rasterizing), and the viewboard's older browser measuring heights differently.
- The backend "rev" check (WALL_REV / unchanged) is still in Code.gs (deployment v6) and is harmless: the 1.6.0 wall doesn't send rev.

## Test version of the wall: beta/wall.html (Dec 10, 2026) — promoted to live as 1.8.0 the same day
- beta/ is kept as a place to try future wall changes on the viewboard before they go live (copy assets/wall.js into beta/wall.js first).
- Lives at /shoutout-wall/beta/wall.html, uses the same backend, assets and config (`../`). Live wall.html is untouched until Mat OKs it on the viewboard.
- Keeps the live CSS-columns layout (works on the viewboard). Changes: notes built once and kept (slots by id; new ones inserted at top, removed ones dropped, search toggles display), Spotlight as a fixed overlay, Fit all starts from the current scale and uses height ∝ scale² estimates (≈3–4 layouts instead of ~10), sticker text-shadow instead of filter, `rev` sent so unchanged polls download nothing.
- Bench (150 notes, 4× CPU throttle): Fit all 1.88 s → 0.97 s; Back to wall 0.31 s → 0.04 s; Fit coverage 150/150 notes, 90/90 drawings; scroll p95 17 ms on both.
- To promote: copy beta/wall.js over assets/wall.js and fold beta/beta.css into assets/app.css (keep the appDir() QR fix only for beta), run tools/version.py, test with `python3 tests/e2e.py` and `WALL=beta/wall.html python3 tests/e2e.py`.
- Backend: `WALL_REV` unchanged-check is back in Code.gs (live wall ignores it).

## Audit (Dec 13, 2026)
- Repo + full history checked: no student data, keys or school emails. Data sheet is owner-only (verified with Drive permissions), so the sheet link in this file is harmless.
- Fixed in 1.9.0: public-forever walls, global director lockout, name-swap spam, remembered keys never expiring, internal error text. See CHANGELOG.

## Open items
- Deploy 1.9.0 backend: edit deployment "Shoutout Wall v1" → New version (never a new deployment). Front end goes live when main is pushed (GitHub Pages).
- Confirm student Chromebooks can reach script.google.com / script.googleusercontent.com on the school network (the reflection form works, but Apps Script web apps haven't been tested on student devices).
- First wall is created by setup as "Winterlude Shoutouts".
