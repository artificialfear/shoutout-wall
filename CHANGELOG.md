# Changelog

## 1.9.0 — Dec 13, 2026 (privacy/security audit)
- Walls stop being public after a set time: revealing a wall starts 14 days of public viewing ("Public until" on the director page, changeable from today to 90 days out). After that, student devices and anyone with the link see "This wall has been taken down"; the director preview still shows everything. Walls already revealed before this update get 14 days from the first request after it goes live.
- Spamming wrong director keys can no longer lock the director out: the right key always works. New random keys are 10 characters (custom keys need at least 10).
- Whole-wall limits on top of the per-name limit (which could be dodged by typing a new name): at most 60 shoutouts a minute and 300 waiting for review per wall.
- "Remember on this device" now lasts 30 days, and keys remembered by older versions are forgotten. Fixed a loop where a wall page kept retrying an old remembered key after the key was changed.
- Error replies no longer include internal details (they go to the Executions log).
- All pages ask search engines not to index them.

## 1.8.1 — Dec 10, 2026
- The tape on each note now shrinks and grows with the note, so it isn't oversized in Fit all.

## 1.8.0 — Dec 10, 2026
- Faster wall with lots of shoutouts (from the tested beta): notes are built once and kept, Spotlight opens over the wall, Fit all finds its size in a few steps, and the 10-second check downloads nothing when nothing changed. Same layout as before.

## 1.6.1 — Dec 10, 2026
- Went back to the 1.6.0 wall. The 1.7.0 speed changes made auto-scroll janky and Fit all miss notes on the viewboard.

## 1.6.0 — Dec 10, 2026
- About 3× more room for drawings: drawings are now saved in a compact format (same look, same limit bar, it just fills much more slowly). Up to 800 separate lines (was 300). Drawings already on the wall still work.

## 1.5.1 — Dec 10, 2026
- Fix: a student could get stuck zoomed in on their drawing. If an iPad never reported a finger lifting (like sliding off the screen edge), every later touch was treated as a pinch. A new touch now always starts fresh.

## 1.5.0 — Dec 10, 2026
- Drawing on iPads: holding a finger down no longer brings up the copy/paste menu, text selection or magnifier.
- Pinch with two fingers to zoom in (up to 400%) and move around the drawing. Two fingers never draw, and if one finger already started a line when the second lands, that line is thrown away. 🔍− / 🔍+ buttons and ⤢ Whole picture for Chromebooks and mice.

## 1.4.1 — Dec 10, 2026
- Fix: in Fit all, tiny slivers could show at the bottom of columns (mostly right after approving new shoutouts). They were the tape/stickers of notes, not missing notes. Each note now has its own space, new notes fade in instead of growing in Fit all, and the wall re-fits once they settle.
- Fit all leaves room for the ☰ Controls button in full screen.

## 1.4.0 — Dec 10, 2026
- Tap any note on the wall to see it big in the middle of the screen. Tap it again (or ✕ Close) to go back. Auto-scroll pauses while a note is open.

## 1.3.0 — Dec 10, 2026
- Full screen works on touch viewboards: tap anywhere (or ☰ Controls) to show a control bar with Exit full screen, Fit all, Auto-scroll, Spotlight, A−/A+ and QR. It hides itself after a few seconds.
- New **Fit all** mode shrinks every shoutout so the whole wall fits on one screen, and re-fits as new shoutouts arrive.

## 1.2.2 — Dec 10, 2026
- Fix: the wall's QR code could point back to the wall instead of the shoutout page when the wall was opened at .../wall (without .html). It now always points to the shoutout page.

## 1.2.1 — Dec 10, 2026
- Fix: student Chromebooks showed "Couldn't reach the wall." School devices block the page's background requests to Google, so the page now falls back to loading the wall like a normal page and sending shoutouts with a hidden form, then confirms they were saved.

## 1.2.0 — Dec 10, 2026
- Live wall: once the wall is revealed, each shoutout you approve pops onto the wall (newest first, with a gold glow and a "New shoutout!" note) within about 10 seconds, on the viewboard and students' devices. In Spotlight mode it jumps to the new one.
- Full screen button (or press F) hides the top bar so the board fills the viewboard. Esc exits.

## 1.1.0 — Dec 10, 2026
- The wall now shows a QR code for the shoutout page whenever shoutouts are open: big in the middle before the wall is revealed, and in the corner of the wall after. Tap ✕ or the 📱 QR button to hide or show it.

## 1.0.0 — Dec 10, 2026
- First version: students send shoutouts from their own devices, Mr. Graham approves them, then reveals the wall.
- Colorful cards: card color, writing color, three writing styles, stickers, and a drawing pad.
- Wall for the viewboard with auto-scroll, bigger/smaller cards, full screen, and Spotlight mode; students can search for their name.
- Every shoutout is saved to a Google Sheet right away, so nothing is lost if a device crashes. Drafts are saved on the student's device too.
