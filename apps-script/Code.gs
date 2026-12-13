/**
 * Raven Band Shoutout Wall — Apps Script backend
 * --------------------------------------------------------------
 * Bound to a Google Sheet ("Shoutout Wall Data"). Deployed as a web app:
 *   Execute as: Me   |   Who has access: Anyone
 * The GitHub Pages front end (artificialfear/shoutout-wall) calls this with
 *   GET  ?action=config            -> active wall info (for the student page)
 *   GET  ?action=wall[&wall=ID]    -> approved shoutouts, only once a wall is revealed
 *   POST {action:"submit", ...}    -> new shoutout (always lands as Pending)
 *   POST {action:"admin...", key}  -> director tools (need the director key)
 *
 * Every shoutout is written to the sheet the moment it is sent, so a crashed
 * viewboard or Chromebook never loses messages.
 */

var SHEET_SHOUTOUTS = 'Shoutouts';
var SHEET_WALLS = 'Walls';

var HEAD_SHOUTOUTS = ['ID', 'Submitted', 'Wall ID', 'From', 'From Band', 'Category', 'To', 'Message',
  'Card Color', 'Ink Color', 'Font', 'Stickers', 'Drawing', 'Status', 'Flags', 'Reviewed'];
var HEAD_WALLS = ['Wall ID', 'Title', 'Created', 'Active', 'Submissions Open', 'Revealed', 'Public Until'];

// Column indexes (0-based) for the Shoutouts sheet
var C = { id: 0, ts: 1, wall: 2, from: 3, fromBand: 4, cat: 5, to: 6, msg: 7, card: 8, ink: 9,
  font: 10, stickers: 11, drawing: 12, status: 13, flags: 14, reviewed: 15 };
// Column indexes for the Walls sheet
var W = { id: 0, title: 1, created: 2, active: 3, open: 4, revealed: 5, publicUntil: 6 };

// Must match assets/common.js
var BANDS = ['8th Grade Band', '7th Grade Band', '6th Grade Intermediate Band', '6th Grade Beginning Band'];
var CATEGORIES = ['person', 'section', 'band', 'narrator', 'other'];
var CARD_COLORS = ['yellow', 'pink', 'mint', 'sky', 'lavender', 'peach', 'lime', 'white'];
var INK_COLORS = ['black', 'navy', 'purple', 'crimson', 'forest', 'teal', 'brown', 'magenta'];
var FONTS = ['hand', 'marker', 'neat'];
var DRAW_COLORS = ['black', 'red', 'orange', 'gold', 'green', 'blue', 'purple', 'pink', 'brown', 'gray', 'white'];
var DRAW_SIZES = [4, 8, 16];
var DRAW_W = 600, DRAW_H = 400;
var STICKERS = ['🎺', '🎷', '🥁', '🎶', '🎵', '🎼', '⭐', '🌟', '🔥', '👏', '🙌', '💜', '💙', '🏆', '🎉', '😎', '🤩', '💯', '❄️', '🪶'];

var LIMITS = { from: 40, to: 60, msg: 300, drawingChars: 40000, maxStrokes: 800, maxPoints: 40000, perNamePer10Min: 12,
  pendingPerWall: 300, perWallPerMinute: 60 };

// How long a revealed wall stays readable on student devices (and to anyone with the link).
// After that only the director preview shows it. The director can pick another date, up to PUBLIC_MAX_DAYS ahead.
var PUBLIC_DAYS = 14;
var PUBLIC_MAX_DAYS = 90;
var DAY_MS = 24 * 60 * 60 * 1000;
var MIN_KEY_LENGTH = 10;

/** The current time. Tests replace this to move the clock. */
function now_() { return new Date(); }

/** A sheet cell, ISO string or Date -> Date, or null. Works across realms (no instanceof). */
function toDate_(v) {
  if (v === '' || v == null) return null;
  var d = Object.prototype.toString.call(v) === '[object Date]' ? new Date(v.getTime()) : new Date(String(v));
  return isNaN(d.getTime()) ? null : d;
}

// Words that get a shoutout flagged for a closer look (you approve everything anyway).
var FLAG_WORDS = ['fuck', 'shit', 'bitch', 'damn', 'hell', 'ass', 'crap', 'dick', 'sexy', 'sex', 'kill', 'die',
  'stupid', 'dumb', 'ugly', 'fat', 'loser', 'hate', 'sucks', 'suck', 'worst', 'trash', 'cringe', 'gay', 'retard',
  'lol', 'lmao', 'jk', 'bad', 'messed', 'squeak', 'squeaked', 'squeaky', 'fell', 'cracked', 'tripped'];

/* ============================== Sheet menu ============================== */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Shoutout Wall')
    .addItem('Set up sheets', 'setup')
    .addItem('Show director key', 'showDirectorKey')
    .addItem('Change director key', 'changeDirectorKey')
    .addToUi();
}

/** Creates the tabs (safe to run again) and makes a director key if none exists. */
function setup() {
  ensureSheets_();
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('DIRECTOR_KEY')) props.setProperty('DIRECTOR_KEY', makeKey_());
  if (listWalls_().length === 0) {
    createWall_('Winterlude Shoutouts');
  }
  try {
    SpreadsheetApp.getUi().alert('Shoutout Wall is set up.\n\nDirector key: ' + props.getProperty('DIRECTOR_KEY') +
      '\n\nNext: Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).');
  } catch (e) { Logger.log('Director key: ' + props.getProperty('DIRECTOR_KEY')); }
  return props.getProperty('DIRECTOR_KEY');
}

function showDirectorKey() {
  var key = PropertiesService.getScriptProperties().getProperty('DIRECTOR_KEY') || '(none yet — run Set up sheets)';
  SpreadsheetApp.getUi().alert('Director key: ' + key);
}

function changeDirectorKey() {
  var ui = SpreadsheetApp.getUi();
  var res = ui.prompt('New director key', 'At least ' + MIN_KEY_LENGTH + ' characters. Leave blank to generate a random one.', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  var key = String(res.getResponseText() || '').trim();
  if (key && key.length < MIN_KEY_LENGTH) { ui.alert('Too short — use at least ' + MIN_KEY_LENGTH + ' characters.'); return; }
  if (!key) key = makeKey_();
  PropertiesService.getScriptProperties().setProperty('DIRECTOR_KEY', key);
  ui.alert('Director key changed to: ' + key + '\nYou will need to sign in again on the director page.');
}

/** RAVEN- + 10 characters (~49 bits), from a SHA-256 of a random UUID (Math.random isn't meant for secrets). */
function makeKey_() {
  var chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + '|' + now_().getTime(), Utilities.Charset.UTF_8);
  var out = '';
  for (var i = 0; i < 10; i++) out += chars.charAt(((bytes[i] % 256) + 256) % 256 % chars.length);
  return 'RAVEN-' + out;
}

/* ============================== Web app ============================== */

function doGet(e) {
  var p = (e && e.parameter) || {};
  var cb = p.callback;
  try {
    if (p.action === 'config') return json_(getConfig_(), cb);
    if (p.action === 'wall') return json_(getPublicWall_(p.wall, p.rev), cb);
    if (p.action === 'status') return json_(submitStatus_(p.cid), cb);
    return json_({ ok: true, app: 'Raven Band Shoutout Wall' }, cb);
  } catch (err) {
    console.error('doGet: ' + (err && err.stack || err));
    return json_({ ok: false, error: GENERIC_ERROR }, cb);
  }
}

/**
 * Accepts JSON (fetch with text/plain) or a normal form post with a "payload" field.
 * School Chromebooks can block background fetches to Google, so students' pages fall back to a
 * hidden form post and then check ?action=status&cid=... to confirm the shoutout was saved.
 */
function doPost(e) {
  var body;
  try {
    var p = (e && e.parameter) || {};
    body = JSON.parse(p.payload ? p.payload : ((e && e.postData && e.postData.contents) || '{}'));
  } catch (err) {
    return json_({ ok: false, error: 'Bad request.' });
  }
  try {
    if (body.action === 'submit') {
      var result = submit_(body);
      rememberStatus_(body.cid, result);
      return json_(result);
    }
    if (String(body.action || '').indexOf('admin') === 0) return json_(admin_(body));
    return json_({ ok: false, error: 'Unknown action.' });
  } catch (err) {
    console.error('doPost: ' + (err && err.stack || err));
    var bad = { ok: false, error: GENERIC_ERROR };
    if (body && body.action === 'submit') rememberStatus_(body.cid, bad);
    return json_(bad);
  }
}

// Internal error details go to the Executions log, not to whoever sent the request.
var GENERIC_ERROR = 'Something went wrong on the wall. Wait a few seconds and try again.';

function cleanCid_(cid) { return String(cid || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40); }

function rememberStatus_(cid, result) {
  cid = cleanCid_(cid);
  if (!cid) return;
  try { CacheService.getScriptCache().put('cid:' + cid, JSON.stringify(result), 21600); } catch (e) { /* ignore */ }
}

function submitStatus_(cid) {
  cid = cleanCid_(cid);
  if (!cid) return { ok: false, error: 'Missing id.' };
  var v = CacheService.getScriptCache().get('cid:' + cid);
  return v ? { ok: true, found: true, result: JSON.parse(v) } : { ok: true, found: false };
}

function json_(obj, callback) {
  var text = JSON.stringify(obj);
  if (callback && /^[A-Za-z_$][A-Za-z0-9_$.]{0,60}$/.test(callback)) {
    return ContentService.createTextOutput(callback + '(' + text + ');').setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
}

/* ============================== Sheets ============================== */

function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }

function ensureSheets_() {
  var ss = ss_();
  var s = ss.getSheetByName(SHEET_SHOUTOUTS);
  if (!s) {
    s = ss.insertSheet(SHEET_SHOUTOUTS);
    s.getRange(1, 1, 1, HEAD_SHOUTOUTS.length).setValues([HEAD_SHOUTOUTS]).setFontWeight('bold');
    s.setFrozenRows(1);
  }
  var w = ss.getSheetByName(SHEET_WALLS);
  if (!w) {
    w = ss.insertSheet(SHEET_WALLS);
    w.getRange(1, 1, 1, HEAD_WALLS.length).setValues([HEAD_WALLS]).setFontWeight('bold');
    w.setFrozenRows(1);
  } else if (String(w.getRange(1, W.publicUntil + 1).getValue()) !== HEAD_WALLS[W.publicUntil]) {
    migratePublicUntil_(w);
  }
  return { shoutouts: s, walls: w };
}

/** Sheets made before "Public Until" existed: add the column, and give walls that are already
 *  revealed the normal public time starting now (instead of staying public forever). */
function migratePublicUntil_(w) {
  w.getRange(1, W.publicUntil + 1).setValue(HEAD_WALLS[W.publicUntil]).setFontWeight('bold');
  var last = w.getLastRow();
  if (last < 2) return;
  var vals = w.getRange(2, 1, last - 1, HEAD_WALLS.length).getValues();
  var until = new Date(now_().getTime() + PUBLIC_DAYS * DAY_MS);
  vals.forEach(function (r, i) {
    if (r[W.id] && bool_(r[W.revealed]) && !toDate_(r[W.publicUntil])) w.getRange(i + 2, W.publicUntil + 1).setValue(until);
  });
}

function rows_(sheet, width) {
  var last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, width).getValues();
}

/** Text a student typed must never become a formula in the sheet. */
function safeText_(v) {
  var s = String(v == null ? '' : v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function bool_(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }

/* ============================== Walls ============================== */

function listWalls_() {
  var w = ensureSheets_().walls;
  return rows_(w, HEAD_WALLS.length).map(function (r, i) {
    return { row: i + 2, id: String(r[W.id]), title: String(r[W.title]), created: r[W.created],
      active: bool_(r[W.active]), open: bool_(r[W.open]), revealed: bool_(r[W.revealed]),
      publicUntil: toDate_(r[W.publicUntil]) };
  }).filter(function (x) { return x.id; });
}

function activeWall_() {
  var walls = listWalls_();
  for (var i = 0; i < walls.length; i++) if (walls[i].active) return walls[i];
  return walls.length ? walls[walls.length - 1] : null;
}

function findWall_(id) {
  var walls = listWalls_();
  for (var i = 0; i < walls.length; i++) if (walls[i].id === String(id)) return walls[i];
  return null;
}

function createWall_(title) {
  var w = ensureSheets_().walls;
  var id = 'W' + new Date().getTime().toString(36).toUpperCase() + Math.floor(Math.random() * 1296).toString(36).toUpperCase();
  while (findWall_(id)) id += Math.floor(Math.random() * 36).toString(36).toUpperCase();
  // Only one active wall at a time
  listWalls_().forEach(function (x) { if (x.active) w.getRange(x.row, W.active + 1).setValue(false); });
  w.appendRow([id, safeText_(title), now_(), true, true, false, '']);
  return id;
}

/** Revealed and its public time hasn't run out. */
function isPublic_(x) {
  return !!(x && x.revealed && x.publicUntil && now_().getTime() <= x.publicUntil.getTime());
}

function wallOut_(x) {
  return x ? { id: x.id, title: x.title, open: x.open, revealed: x.revealed, active: x.active,
    publicUntil: x.publicUntil ? x.publicUntil.toISOString() : '', isPublic: isPublic_(x) } : null;
}

function getConfig_() {
  var w = activeWall_();
  return { ok: true, wall: wallOut_(w) };
}

/* ============================== Shoutouts ============================== */

function allShoutouts_() {
  var s = ensureSheets_().shoutouts;
  return rows_(s, HEAD_SHOUTOUTS.length).map(function (r, i) {
    return {
      row: i + 2, id: String(r[C.id]), ts: r[C.ts], wall: String(r[C.wall]), from: String(r[C.from]),
      fromBand: String(r[C.fromBand]), category: String(r[C.cat]), to: String(r[C.to]), message: String(r[C.msg]),
      card: String(r[C.card]), ink: String(r[C.ink]), font: String(r[C.font]),
      stickers: String(r[C.stickers] || '').split(' ').filter(function (x) { return x; }),
      drawing: String(r[C.drawing] || ''), status: String(r[C.status]), flags: String(r[C.flags] || ''),
      reviewed: r[C.reviewed]
    };
  }).filter(function (x) { return x.id; });
}

function publicCard_(x) {
  return { id: x.id, from: x.from, fromBand: x.fromBand, category: x.category, to: x.to, message: x.message,
    card: x.card, ink: x.ink, font: x.font, stickers: x.stickers, drawing: x.drawing };
}

// Every open wall/device asks for updates every ~10 seconds, so the public wall is cached briefly.
var PUBLIC_CACHE_SECONDS = 5;

function clearPublicCache_() {
  try { CacheService.getScriptCache().remove('pubwall'); } catch (e) { /* ignore */ }
  // New version number: walls that ask "anything new since <rev>?" will now download again.
  PropertiesService.getScriptProperties().setProperty('WALL_REV', new Date().getTime().toString(36) + Math.floor(Math.random() * 1679616).toString(36));
}

function wallRev_() {
  return PropertiesService.getScriptProperties().getProperty('WALL_REV') || '0';
}

function getPublicWall_(wallId, sinceRev) {
  var rev = wallRev_();
  // Nothing approved/hidden/edited since this screen last loaded: don't send all the notes again.
  if (sinceRev && sinceRev === rev) return { ok: true, unchanged: true, rev: rev };
  var cache = CacheService.getScriptCache();
  var cacheKey = 'pubwall';
  var cached = cache.get(cacheKey);
  if (cached) {
    var all = JSON.parse(cached);
    var hit = all[wallId || '_active'];
    if (hit) return hit;
  }
  var w = wallId ? findWall_(wallId) : activeWall_();
  if (!w) return { ok: false, error: 'No wall found.' };
  var out;
  if (!isPublic_(w)) {
    out = { ok: true, wall: wallOut_(w), revealed: false, cards: [] };
    if (w.revealed) out.expired = true; // its public time ran out
  } else {
    var cards = allShoutouts_().filter(function (x) { return x.wall === w.id && x.status === 'Approved'; })
      .map(publicCard_);
    out = { ok: true, wall: wallOut_(w), revealed: true, cards: cards };
  }
  out.rev = rev;
  try {
    var store = cached ? JSON.parse(cached) : {};
    store[wallId || '_active'] = out;
    var str = JSON.stringify(store);
    if (str.length < 90000) cache.put(cacheKey, str, PUBLIC_CACHE_SECONDS);
  } catch (e) { /* too big to cache: fine */ }
  return out;
}

function clean_(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanMessage_(v, max) {
  // Keep line breaks in messages (max 3 in a row), collapse other whitespace.
  return String(v == null ? '' : v).replace(/\r/g, '').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
    .replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
}

/* ---- Compact drawing format (v2) ----
 * {"v":2,"s":[[colorKey,size,"<points>"], ...]}
 * <points>: first x,y as 2 chars each (0..4095), then each move as a pair of deltas.
 * A delta of -31..31 is 1 char; anything else is "_" + 2 chars. About 2 chars per point
 * instead of ~8, so students get several times more drawing room in the same space.
 * Must match assets/common.js.
 */
var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function enc12_(n) { return B64.charAt((n >> 6) & 63) + B64.charAt(n & 63); }
function encodePoints_(pts) {
  var out = enc12_(pts[0]) + enc12_(pts[1]);
  for (var i = 2; i < pts.length; i++) {
    var d = pts[i] - pts[i - 2];
    out += (d >= -31 && d <= 31) ? B64.charAt(d + 31) : '_' + enc12_(d + 2048);
  }
  return out;
}
function decodePoints_(str) {
  str = String(str);
  var pos = 0;
  function c() { var k = B64.indexOf(str.charAt(pos++)); if (k < 0) throw new Error('Drawing could not be read.'); return k; }
  function n12() { return (c() << 6) | c(); }
  if (str.length < 4) throw new Error('Drawing could not be read.');
  var pts = [n12(), n12()];
  while (pos < str.length) {
    var k = c();
    var d = k === 63 ? n12() - 2048 : k - 31;
    pts.push(pts[pts.length - 2] + d);
  }
  if (pts.length % 2) throw new Error('Drawing could not be read.');
  return pts;
}

/** Validates a drawing in a 600x400 space. Accepts the compact v2 format or the original
 *  {"s":[[colorKey,size,[x,y,...]]]} and always stores v2. Returns '' for none. */
function validateDrawing_(raw) {
  if (raw == null || raw === '') return '';
  var str = typeof raw === 'string' ? raw : JSON.stringify(raw);
  if (str.length > LIMITS.drawingChars) throw new Error('That drawing is too big. Try fewer scribbles.');
  var d;
  try { d = JSON.parse(str); } catch (e) { throw new Error('Drawing could not be read.'); }
  if (!d || !Array.isArray(d.s)) throw new Error('Drawing could not be read.');
  if (d.s.length === 0) return '';
  if (d.s.length > LIMITS.maxStrokes) throw new Error('Too many lines in the drawing.');
  var total = 0;
  var strokes = d.s.map(function (st) {
    if (!Array.isArray(st) || st.length !== 3) throw new Error('Drawing could not be read.');
    var color = String(st[0]), size = Number(st[1]);
    if (DRAW_COLORS.indexOf(color) < 0 || DRAW_SIZES.indexOf(size) < 0) throw new Error('Drawing could not be read.');
    var pts = typeof st[2] === 'string' ? decodePoints_(st[2]) : st[2];
    if (!Array.isArray(pts) || pts.length < 2 || pts.length % 2) throw new Error('Drawing could not be read.');
    total += pts.length / 2;
    if (total > LIMITS.maxPoints) throw new Error('That drawing is too big. Try fewer scribbles.');
    var clean = pts.map(function (n, i) {
      n = Math.round(Number(n));
      if (!isFinite(n)) throw new Error('Drawing could not be read.');
      return Math.max(0, Math.min(i % 2 ? DRAW_H : DRAW_W, n));
    });
    return [color, size, encodePoints_(clean)];
  });
  return JSON.stringify({ v: 2, s: strokes });
}

function flagsFor_(from, category, to, message, drawing) {
  var flags = [];
  var text = (to + ' ' + message).toLowerCase();
  var words = text.replace(/[^a-z' ]/g, ' ').split(/\s+/);
  var hit = FLAG_WORDS.filter(function (w) { return words.indexOf(w) >= 0; });
  if (hit.length) flags.push('words: ' + hit.join(', '));
  var first = from.toLowerCase().split(' ')[0];
  if (first.length > 1 && (category === 'person' || category === 'narrator') &&
      to.toLowerCase().split(/[^a-z]+/).indexOf(first) >= 0) flags.push('same name as sender');
  var letters = message.replace(/[^A-Za-z]/g, '');
  if (letters.length >= 15 && letters === letters.toUpperCase()) flags.push('all caps');
  if (drawing) flags.push('has drawing');
  return flags.join('; ');
}

function submit_(b) {
  var wall = b.wall ? findWall_(b.wall) : activeWall_();
  if (!wall) return { ok: false, error: 'There is no shoutout wall set up yet.' };
  if (!wall.open) return { ok: false, error: 'Shoutouts are closed for "' + wall.title + '".' };

  var from = clean_(b.from, LIMITS.from);
  var fromBand = clean_(b.fromBand, 60);
  var category = clean_(b.category, 20);
  var to = clean_(b.to, LIMITS.to);
  var message = cleanMessage_(b.message, LIMITS.msg);
  var card = clean_(b.card, 20), ink = clean_(b.ink, 20), font = clean_(b.font, 20);
  var stickers = Array.isArray(b.stickers) ? b.stickers.map(String) : [];

  if (from.length < 2) return { ok: false, error: 'Type your name (first name and last initial).' };
  if (BANDS.indexOf(fromBand) < 0) return { ok: false, error: 'Pick your band.' };
  if (CATEGORIES.indexOf(category) < 0) return { ok: false, error: 'Pick who the shoutout is for.' };
  if (to.length < 1) return { ok: false, error: 'Type who the shoutout is for.' };
  if (message.length < 3) return { ok: false, error: 'Write your shoutout message.' };
  if (CARD_COLORS.indexOf(card) < 0) card = 'yellow';
  if (INK_COLORS.indexOf(ink) < 0) ink = 'black';
  if (FONTS.indexOf(font) < 0) font = 'hand';
  stickers = stickers.filter(function (s) { return STICKERS.indexOf(s) >= 0; }).slice(0, 3);

  var drawing;
  try { drawing = validateDrawing_(b.drawing); } catch (err) { return { ok: false, error: err.message }; }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'The wall is busy. Wait a few seconds and press Send again.' };
  try {
    // Simple per-name rate limit and duplicate check
    var cache = CacheService.getScriptCache();
    var s = ensureSheets_().shoutouts;
    var rateKey = 'rate:' + wall.id + ':' + from.toLowerCase();
    var count = Number(cache.get(rateKey) || 0);
    if (count >= LIMITS.perNamePer10Min) return { ok: false, error: 'Whoa, that\'s a lot of shoutouts! Take a short break and try again in a few minutes.' };
    var dupKey = 'dup:' + Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, wall.id + '|' + from + '|' + to + '|' + message, Utilities.Charset.UTF_8));
    if (cache.get(dupKey)) return { ok: true, id: cache.get(dupKey), duplicate: true };

    // Whole-wall limits: the per-name limit alone is easy to dodge by changing the name.
    var minuteKey = 'wallmin:' + wall.id + ':' + Math.floor(now_().getTime() / 60000);
    var perMinute = Number(cache.get(minuteKey) || 0);
    if (perMinute >= LIMITS.perWallPerMinute) return { ok: false, error: 'Lots of shoutouts are coming in right now! Wait a minute and press Send again.' };
    if (pendingCount_(s, wall.id) >= LIMITS.pendingPerWall) return { ok: false, error: 'The wall has a lot of shoutouts waiting for Mr. Graham. Try again later.' };

    var id = 'S' + new Date().getTime().toString(36).toUpperCase() + Math.floor(Math.random() * 1296).toString(36).toUpperCase();
    var flags = flagsFor_(from, category, to, message, drawing);
    s.appendRow([id, new Date(), wall.id, safeText_(from), fromBand, category, safeText_(to), safeText_(message),
      card, ink, font, stickers.join(' '), drawing, 'Pending', flags, '']);
    cache.put(rateKey, String(count + 1), 600);
    cache.put(dupKey, id, 300);
    cache.put(minuteKey, String(perMinute + 1), 120);
    return { ok: true, id: id };
  } finally {
    lock.releaseLock();
  }
}

/** Pending shoutouts on one wall (reads just the Wall ID and Status columns). */
function pendingCount_(s, wallId) {
  var last = s.getLastRow();
  if (last < 2) return 0;
  var walls = s.getRange(2, C.wall + 1, last - 1, 1).getValues();
  var stats = s.getRange(2, C.status + 1, last - 1, 1).getValues();
  var n = 0;
  for (var i = 0; i < walls.length; i++) if (String(walls[i][0]) === wallId && String(stats[i][0]) === 'Pending') n++;
  return n;
}

/* ============================== Director tools ============================== */

/** The right key always works. Wrong guesses are counted for everyone, so someone spamming bad keys
 *  gets "too many" but can't lock the director out. (A random key is ~49 bits: guessing isn't practical.) */
function checkKey_(key) {
  var real = PropertiesService.getScriptProperties().getProperty('DIRECTOR_KEY');
  if (real && String(key || '') === real) return '';
  var cache = CacheService.getScriptCache();
  var fails = Number(cache.get('adminFails') || 0);
  cache.put('adminFails', String(fails + 1), 600);
  if (fails >= 10) return 'Too many wrong keys. Wait 10 minutes and try again.';
  return 'That director key is not right.';
}

/** "YYYY-MM-DD" -> end of that day (script time zone), or null if it isn't a date from today to PUBLIC_MAX_DAYS ahead. */
function parsePublicUntil_(v) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || ''));
  if (!m) return null;
  var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59);
  if (isNaN(d.getTime()) || d.getDate() !== Number(m[3])) return null;
  var now = now_().getTime();
  if (d.getTime() < now || d.getTime() > now + PUBLIC_MAX_DAYS * DAY_MS) return null;
  return d;
}

function admin_(b) {
  var bad = checkKey_(b.key);
  if (bad) return { ok: false, error: bad, auth: false };
  if (b.action !== 'adminLogin' && b.action !== 'adminWalls' && b.action !== 'adminList' && b.action !== 'adminPreview') clearPublicCache_();

  switch (b.action) {
    case 'adminLogin':
    case 'adminWalls':
      return { ok: true, walls: listWalls_().map(wallOut_), active: wallOut_(activeWall_()) };

    case 'adminList': {
      var w = b.wall ? findWall_(b.wall) : activeWall_();
      if (!w) return { ok: true, wall: null, items: [] };
      var items = allShoutouts_().filter(function (x) { return x.wall === w.id; }).map(function (x) {
        var o = publicCard_(x);
        o.status = x.status; o.flags = x.flags;
        o.ts = x.ts instanceof Date ? x.ts.toISOString() : String(x.ts);
        return o;
      });
      return { ok: true, wall: wallOut_(w), items: items };
    }

    case 'adminSetStatus': {
      var ids = Array.isArray(b.ids) ? b.ids.map(String) : [String(b.id)];
      var status = String(b.status);
      if (['Approved', 'Hidden', 'Pending'].indexOf(status) < 0) return { ok: false, error: 'Bad status.' };
      var lock = LockService.getScriptLock();
      lock.waitLock(20000);
      try {
        var s = ensureSheets_().shoutouts;
        var last = s.getLastRow();
        if (last < 2) return { ok: true, changed: 0 };
        // Read and write the ID/Status/Reviewed columns in one batch each (fast for "approve all")
        var idCol = s.getRange(2, C.id + 1, last - 1, 1).getValues();
        var statusRange = s.getRange(2, C.status + 1, last - 1, 1);
        var reviewedRange = s.getRange(2, C.reviewed + 1, last - 1, 1);
        var statuses = statusRange.getValues(), reviewed = reviewedRange.getValues();
        var now = new Date(), changed = 0;
        for (var i = 0; i < idCol.length; i++) {
          if (ids.indexOf(String(idCol[i][0])) >= 0) { statuses[i][0] = status; reviewed[i][0] = now; changed++; }
        }
        statusRange.setValues(statuses);
        reviewedRange.setValues(reviewed);
        return { ok: true, changed: changed };
      } finally { lock.releaseLock(); }
    }

    case 'adminEdit': {
      var lock2 = LockService.getScriptLock();
      lock2.waitLock(20000);
      try {
        var sh = ensureSheets_().shoutouts;
        var target = allShoutouts_().filter(function (x) { return x.id === String(b.id); })[0];
        if (!target) return { ok: false, error: 'Shoutout not found.' };
        var from = clean_(b.from, LIMITS.from), to = clean_(b.to, LIMITS.to), msg = cleanMessage_(b.message, LIMITS.msg);
        if (from.length < 1 || to.length < 1 || msg.length < 1) return { ok: false, error: 'From, To and Message can\'t be empty.' };
        sh.getRange(target.row, C.from + 1).setValue(safeText_(from));
        sh.getRange(target.row, C.to + 1).setValue(safeText_(to));
        sh.getRange(target.row, C.msg + 1).setValue(safeText_(msg));
        if (b.removeDrawing) sh.getRange(target.row, C.drawing + 1).setValue('');
        return { ok: true };
      } finally { lock2.releaseLock(); }
    }

    case 'adminCreateWall': {
      var title = clean_(b.title, 80);
      if (title.length < 2) return { ok: false, error: 'Give the wall a title.' };
      var id = createWall_(title);
      return { ok: true, id: id, walls: listWalls_().map(wallOut_), active: wallOut_(activeWall_()) };
    }

    case 'adminUpdateWall': {
      var wall = findWall_(b.wall);
      if (!wall) return { ok: false, error: 'Wall not found.' };
      var ws = ensureSheets_().walls;
      if (typeof b.open === 'boolean') ws.getRange(wall.row, W.open + 1).setValue(b.open);
      if (typeof b.revealed === 'boolean') {
        ws.getRange(wall.row, W.revealed + 1).setValue(b.revealed);
        // Revealing starts (or restarts) the public time unless a later date is already set.
        if (b.revealed && !isPublic_({ revealed: true, publicUntil: wall.publicUntil })) {
          ws.getRange(wall.row, W.publicUntil + 1).setValue(new Date(now_().getTime() + PUBLIC_DAYS * DAY_MS));
        }
      }
      if (b.publicUntil !== undefined) {
        var until = parsePublicUntil_(b.publicUntil);
        if (!until) return { ok: false, error: 'Pick a date from today to ' + PUBLIC_MAX_DAYS + ' days from now.' };
        ws.getRange(wall.row, W.publicUntil + 1).setValue(until);
      }
      if (typeof b.title === 'string' && clean_(b.title, 80).length >= 2) ws.getRange(wall.row, W.title + 1).setValue(safeText_(clean_(b.title, 80)));
      if (b.active === true) {
        listWalls_().forEach(function (x) { ws.getRange(x.row, W.active + 1).setValue(x.id === wall.id); });
      }
      return { ok: true, walls: listWalls_().map(wallOut_), active: wallOut_(activeWall_()) };
    }

    case 'adminPreview': {
      // Director preview of a wall before it is revealed to students' devices
      var prev = wallRev_();
      if (b.rev && b.rev === prev) return { ok: true, unchanged: true, rev: prev };
      var pw = b.wall ? findWall_(b.wall) : activeWall_();
      if (!pw) return { ok: false, error: 'No wall found.' };
      var cards = allShoutouts_().filter(function (x) { return x.wall === pw.id && x.status === 'Approved'; }).map(publicCard_);
      return { ok: true, wall: wallOut_(pw), revealed: true, preview: true, cards: cards, rev: prev };
    }
  }
  return { ok: false, error: 'Unknown director action.' };
}
