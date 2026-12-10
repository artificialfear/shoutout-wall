# Raven Band Shoutout Wall

Students send positive, colorful shoutouts from their own devices after a concert. Mr. Graham approves each one, then reveals the wall on the viewboard and on students' devices.

- **Student page** (`index.html`): name + band, who it's for (person, section, band, narrator, someone else), message with sentence starters, card color, writing color, writing style, up to 3 stickers, optional drawing. Drafts are saved on the device.
- **Wall** (`wall.html`): sticky-note wall for the viewboard (auto-scroll, bigger/smaller cards, full screen) and a one-at-a-time Spotlight mode. Students can search for their name. Hidden until revealed.
- **Director page** (`admin.html`): Pending / Approved / Hidden queue, flags for words to double-check, approve-all-without-flags, edit, open/close shoutouts, reveal the wall, new wall per concert.

Every shoutout is saved to a Google Sheet the moment it is sent, so a crashed viewboard or Chromebook never loses messages.

## One-time setup

1. **Sheet + script** (personal Gmail account):
   - Make a new Google Sheet named *Raven Band Shoutout Wall Data*.
   - Extensions → Apps Script. Replace everything in `Code.gs` with `apps-script/Code.gs` from this repo. Save.
   - Back in the sheet, reload. Use the new menu **Shoutout Wall → Set up sheets**. Approve the authorization prompt. The alert shows your **director key**.
   - In Apps Script: **Deploy → New deployment → Web app**. Execute as: **Me**. Who has access: **Anyone**. Deploy and copy the URL that ends in `/exec`.
2. **Connect the site:** paste that URL into `config.js`, run `python3 tools/version.py`, commit, push.
3. **Test on a student Chromebook** before using it with a class.

Later code updates: paste the new `Code.gs`, then **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**. Never "New deployment" (that changes the URL).

## Each concert

1. Director page → *Links & new wall* → create e.g. "Spring Concert Shoutouts" (it becomes the active wall, open for shoutouts).
2. Post the student link in Brightspace or show it on the viewboard.
3. Approve shoutouts as they come in.
4. When ready: turn on **Wall revealed to student devices**, open the wall on the viewboard.

## Tests

```
node tests/backend.test.js     # Code.gs against an in-memory sheet
python3 tests/e2e.py           # full student → director → wall run in Chromium, screenshots in tests/shots/
```
