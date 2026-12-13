/* Backend tests: node tests/backend.test.js  (fictional students only) */
'use strict';
const assert = require('assert');
const { makeEnv } = require('./gas-mock');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('  FAIL ' + name + '\n       ' + e.message); process.exitCode = 1; }
}

function fresh() {
  const env = makeEnv();
  const key = env.ctx.setup();
  return { env, key };
}

const good = { action: 'submit', from: 'Jordan T.', fromBand: '7th Grade Band', category: 'person', to: 'Riley P.',
  message: 'Your flute solo in the second song was beautiful!', card: 'pink', ink: 'purple', font: 'marker', stickers: ['🎺', '🔥'] };

test('setup creates a wall, sheets and a director key', () => {
  const { env, key } = fresh();
  assert.ok(/^RAVEN-[A-HJ-NP-Z2-9]{10}$/.test(key), key);
  assert.notStrictEqual(env.ctx.makeKey_(), env.ctx.makeKey_(), 'keys are random');
  const cfg = env.get({ action: 'config' });
  assert.strictEqual(cfg.wall.title, 'Winterlude Shoutouts');
  assert.strictEqual(cfg.wall.open, true);
  assert.strictEqual(cfg.wall.revealed, false);
  assert.deepStrictEqual(env.sheets.Shoutouts.data[0].slice(0, 3), ['ID', 'Submitted', 'Wall ID']);
});

test('submit saves as Pending with style fields', () => {
  const { env } = fresh();
  const r = env.post(good);
  assert.ok(r.ok, r.error);
  const row = env.sheets.Shoutouts.data[1];
  assert.strictEqual(row[13], 'Pending');
  assert.strictEqual(row[8], 'pink');
  assert.strictEqual(row[9], 'purple');
  assert.strictEqual(row[10], 'marker');
  assert.strictEqual(row[11], '🎺 🔥');
});

test('wall shows nothing until revealed, then only approved cards', () => {
  const { env, key } = fresh();
  const a = env.post(good);
  env.post(Object.assign({}, good, { to: 'The trumpets', category: 'section', message: 'Loud and proud in the fanfare!' }));
  let w = env.get({ action: 'wall' });
  assert.strictEqual(w.revealed, false);
  assert.strictEqual(w.cards.length, 0);
  env.post({ action: 'adminSetStatus', key, ids: [a.id], status: 'Approved' });
  const wallId = env.get({ action: 'config' }).wall.id;
  env.post({ action: 'adminUpdateWall', key, wall: wallId, revealed: true });
  w = env.get({ action: 'wall' });
  assert.strictEqual(w.revealed, true);
  assert.strictEqual(w.cards.length, 1);
  assert.strictEqual(w.cards[0].to, 'Riley P.');
  assert.strictEqual(w.cards[0].flags, undefined, 'flags must not be public');
  assert.strictEqual(w.cards[0].status, undefined, 'status must not be public');
});

test('director preview shows approved cards before reveal', () => {
  const { env, key } = fresh();
  const a = env.post(good);
  env.post({ action: 'adminSetStatus', key, ids: [a.id], status: 'Approved' });
  const p = env.post({ action: 'adminPreview', key });
  assert.ok(p.ok && p.preview);
  assert.strictEqual(p.cards.length, 1);
});

test('wrong keys are refused; spamming wrong keys never locks out the right key', () => {
  const { env, key } = fresh();
  const bad = env.post({ action: 'adminList', key: 'nope' });
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.auth, false);
  for (let i = 0; i < 25; i++) env.post({ action: 'adminList', key: 'nope' + i });
  assert.ok(/Too many/.test(env.post({ action: 'adminList', key: 'still-wrong' }).error), 'wrong keys get "too many"');
  const ok = env.post({ action: 'adminList', key });
  assert.ok(ok.ok, 'right key still works: ' + ok.error);
});

test('closed walls refuse shoutouts', () => {
  const { env, key } = fresh();
  const wallId = env.get({ action: 'config' }).wall.id;
  env.post({ action: 'adminUpdateWall', key, wall: wallId, open: false });
  const r = env.post(good);
  assert.strictEqual(r.ok, false);
  assert.ok(/closed/.test(r.error));
});

test('validation: name, band, category, message', () => {
  const { env } = fresh();
  assert.ok(/name/.test(env.post(Object.assign({}, good, { from: 'J' })).error));
  assert.ok(/band/.test(env.post(Object.assign({}, good, { fromBand: 'Jazz Band' })).error));
  assert.ok(/who/.test(env.post(Object.assign({}, good, { category: 'enemy' })).error));
  assert.ok(/message/.test(env.post(Object.assign({}, good, { message: '  ' })).error));
});

test('bad colors/fonts fall back, unknown stickers are dropped, max 3', () => {
  const { env } = fresh();
  env.post(Object.assign({}, good, { card: 'neon', ink: '#ff0000', font: 'papyrus', stickers: ['🎺', '💩', '🔥', '⭐', '🏆'] }));
  const row = env.sheets.Shoutouts.data[1];
  assert.strictEqual(row[8], 'yellow');
  assert.strictEqual(row[9], 'black');
  assert.strictEqual(row[10], 'hand');
  assert.strictEqual(row[11], '🎺 🔥 ⭐');
});

test('text that looks like a formula is stored as text', () => {
  const { env } = fresh();
  env.post(Object.assign({}, good, { message: '=IMPORTXML("http://x","//a") great job' , to: '+Riley' }));
  const row = env.sheets.Shoutouts.data[1];
  assert.ok(!String(row[7]).startsWith('#FORMULA'), 'message became a formula');
  assert.ok(!String(row[6]).startsWith('#FORMULA'), 'to became a formula');
  assert.strictEqual(row[7].slice(0, 1), '=');
});

test('drawings: valid strokes saved, coordinates clamped, junk rejected', () => {
  const { env } = fresh();
  const drawing = JSON.stringify({ s: [['red', 8, [10, 10, 50, 60, 900, -5]], ['blue', 4, [100, 100]]] });
  assert.ok(env.post(Object.assign({}, good, { drawing })).ok);
  const saved = JSON.parse(env.sheets.Shoutouts.data[1][12]);
  assert.strictEqual(saved.v, 2, 'stored in compact format');
  assert.deepStrictEqual(Array.from(env.ctx.decodePoints_(saved.s[0][2])), [10, 10, 50, 60, 600, 0]);
  assert.ok(/flagged|has drawing/.test(env.sheets.Shoutouts.data[1][14]));
  assert.strictEqual(env.post(Object.assign({}, good, { message: 'x2 great', drawing: '{"s":[["chartreuse",8,[1,2]]]}' })).ok, false);
  assert.strictEqual(env.post(Object.assign({}, good, { message: 'x3 great', drawing: '<script>' })).ok, false);
  const huge = JSON.stringify({ s: [['red', 8, new Array(30000).fill(5)]] });
  assert.ok(/too big/.test(env.post(Object.assign({}, good, { message: 'x4 great', drawing: huge })).error));
});

test('flags: bad words, self shoutout, all caps', () => {
  const { env } = fresh();
  env.post(Object.assign({}, good, { message: 'lol you squeaked so much' }));
  env.post(Object.assign({}, good, { to: 'Jordan T.', message: 'I was great today honestly' }));
  env.post(Object.assign({}, good, { message: 'YOU WERE AMAZING ON THE DRUMS TODAY' }));
  const f = env.sheets.Shoutouts.data.slice(1).map((r) => r[14]);
  assert.ok(/words: .*lol/.test(f[0]) && /squeaked/.test(f[0]), f[0]);
  assert.ok(/same name/.test(f[1]), f[1]);
  assert.ok(/all caps/.test(f[2]), f[2]);
});

test('duplicate sends are ignored; rate limit per name', () => {
  const { env } = fresh();
  const a = env.post(good), b = env.post(good);
  assert.strictEqual(a.id, b.id);
  assert.strictEqual(env.sheets.Shoutouts.data.length, 2);
  for (let i = 0; i < 11; i++) env.post(Object.assign({}, good, { message: 'Great job number ' + i }));
  const r = env.post(Object.assign({}, good, { message: 'One too many' }));
  assert.ok(/break/.test(r.error));
});

test('bulk approve, edit and remove drawing', () => {
  const { env, key } = fresh();
  const ids = [];
  for (let i = 0; i < 5; i++) ids.push(env.post(Object.assign({}, good, { from: 'Student ' + i, message: 'Nice work ' + i, drawing: i === 0 ? '{"s":[["red",8,[1,1,5,5]]]}' : '' })).id);
  const r = env.post({ action: 'adminSetStatus', key, ids: ids.slice(0, 4), status: 'Approved' });
  assert.strictEqual(r.changed, 4);
  const e = env.post({ action: 'adminEdit', key, id: ids[0], from: 'Student Zero', to: 'Riley P.', message: 'Edited!', removeDrawing: true });
  assert.ok(e.ok, e.error);
  const list = env.post({ action: 'adminList', key }).items;
  assert.strictEqual(list.filter((x) => x.status === 'Approved').length, 4);
  const edited = list.find((x) => x.id === ids[0]);
  assert.strictEqual(edited.message, 'Edited!');
  assert.strictEqual(edited.drawing, '');
});

test('new wall becomes active; old wall still viewable by id', () => {
  const { env, key } = fresh();
  const oldId = env.get({ action: 'config' }).wall.id;
  const a = env.post(good);
  env.post({ action: 'adminSetStatus', key, ids: [a.id], status: 'Approved' });
  env.post({ action: 'adminUpdateWall', key, wall: oldId, revealed: true });
  const c = env.post({ action: 'adminCreateWall', key, title: 'Spring Concert Shoutouts' });
  assert.ok(c.ok);
  assert.strictEqual(env.get({ action: 'config' }).wall.title, 'Spring Concert Shoutouts');
  assert.strictEqual(c.walls.filter((w) => w.active).length, 1);
  assert.strictEqual(env.get({ action: 'wall', wall: oldId }).cards.length, 1);
  env.post(Object.assign({}, good, { message: 'For the spring wall' }));
  const spring = env.post({ action: 'adminList', key }).items;
  assert.strictEqual(spring.length, 1);
});

test('public wall cache updates right away after approving/hiding', () => {
  const { env, key } = fresh();
  const wallId = env.get({ action: 'config' }).wall.id;
  env.post({ action: 'adminUpdateWall', key, wall: wallId, revealed: true });
  assert.strictEqual(env.get({ action: 'wall' }).cards.length, 0);
  const a = env.post(good);
  assert.strictEqual(env.get({ action: 'wall' }).cards.length, 0, 'pending must not show');
  env.post({ action: 'adminSetStatus', key, ids: [a.id], status: 'Approved' });
  assert.strictEqual(env.get({ action: 'wall' }).cards.length, 1, 'approved shows immediately (cache cleared)');
  env.post({ action: 'adminSetStatus', key, ids: [a.id], status: 'Hidden' });
  assert.strictEqual(env.get({ action: 'wall' }).cards.length, 0, 'hidden disappears immediately');
});

test('compact drawings: accepted, about 3x smaller, junk rejected', () => {
  const { env } = fresh();
  // a long scribbly stroke like a student coloring something in
  const pts = []; let x = 300, y = 200;
  for (let i = 0; i < 3000; i++) { x = Math.max(0, Math.min(600, x + ((i * 7919) % 13) - 6)); y = Math.max(0, Math.min(400, y + ((i * 104729) % 11) - 5)); pts.push(x, y); }
  const oldFormat = JSON.stringify({ s: [['red', 8, pts]] });
  const v2 = JSON.stringify({ v: 2, s: [['red', 8, env.ctx.encodePoints_(pts)]] });
  assert.ok(v2.length * 3 < oldFormat.length, `v2 ${v2.length} chars vs old ${oldFormat.length}`);
  assert.ok(oldFormat.length > 20000 && v2.length < 8000);
  assert.ok(env.post(Object.assign({}, good, { drawing: v2 })).ok);
  const stored = JSON.parse(env.sheets.Shoutouts.data[1][12]);
  assert.deepStrictEqual(Array.from(env.ctx.decodePoints_(stored.s[0][2])), pts);
  assert.strictEqual(env.post(Object.assign({}, good, { message: 'bad chars x', drawing: JSON.stringify({ v: 2, s: [['red', 8, 'AA*A']] }) })).ok, false);
  assert.strictEqual(env.post(Object.assign({}, good, { message: 'too short x', drawing: JSON.stringify({ v: 2, s: [['red', 8, 'AA']] }) })).ok, false);
  // out-of-range points get clamped
  const wild = JSON.stringify({ v: 2, s: [['blue', 4, env.ctx.encodePoints_([0, 0, 900, 900])]] });
  assert.ok(env.post(Object.assign({}, good, { message: 'clamp test', drawing: wild })).ok);
  const st = JSON.parse(env.sheets.Shoutouts.data[2][12]);
  assert.deepStrictEqual(Array.from(env.ctx.decodePoints_(st.s[0][2])), [0, 0, 600, 400]);
});

test('wall check sends nothing when unchanged, everything after a change', () => {
  const { env, key } = fresh();
  const wallId = env.get({ action: 'config' }).wall.id;
  env.post({ action: 'adminUpdateWall', key, wall: wallId, revealed: true });
  const a = env.post(good);
  env.post({ action: 'adminSetStatus', key, ids: [a.id], status: 'Approved' });
  const first = env.get({ action: 'wall' });
  assert.ok(first.rev && first.cards.length === 1);
  const again = env.get({ action: 'wall', rev: first.rev });
  assert.strictEqual(again.unchanged, true);
  assert.strictEqual(again.cards, undefined, 'no notes sent when unchanged');
  // a new pending shoutout doesn't change the public wall
  const b = env.post(Object.assign({}, good, { message: 'Another great one' }));
  assert.strictEqual(env.get({ action: 'wall', rev: first.rev }).unchanged, true);
  // approving it does
  env.post({ action: 'adminSetStatus', key, ids: [b.id], status: 'Approved' });
  const after = env.get({ action: 'wall', rev: first.rev });
  assert.ok(!after.unchanged && after.cards.length === 2 && after.rev !== first.rev);
  // director preview works the same way
  const p1 = env.post({ action: 'adminPreview', key });
  assert.strictEqual(env.post({ action: 'adminPreview', key, rev: p1.rev }).unchanged, true);
});

// ---------- Audit fixes (Dec 13, 2026) ----------
const DAY = 24 * 60 * 60 * 1000;
function clock(env, ms) { env.ctx.now_ = () => new Date(ms); }

function revealedWithCard(env, key) {
  const wallId = env.get({ action: 'config' }).wall.id;
  const a = env.post(good);
  env.post({ action: 'adminSetStatus', key, ids: [a.id], status: 'Approved' });
  env.post({ action: 'adminUpdateWall', key, wall: wallId, revealed: true });
  return wallId;
}

test('revealing sets a public-until date 14 days out', () => {
  const { env, key } = fresh();
  const t0 = Date.parse('2026-12-14T15:00:00Z'); clock(env, t0);
  revealedWithCard(env, key);
  const w = env.get({ action: 'config' }).wall;
  assert.strictEqual(Date.parse(w.publicUntil), t0 + 14 * DAY);
  assert.strictEqual(w.isPublic, true);
});

test('after its public time the wall is hidden from the public, director preview still works', () => {
  const { env, key } = fresh();
  const t0 = Date.parse('2026-12-14T15:00:00Z'); clock(env, t0);
  const wallId = revealedWithCard(env, key);
  assert.strictEqual(env.get({ action: 'wall' }).cards.length, 1);
  clock(env, t0 + 15 * DAY);
  env.cache['pubwall'] && delete env.cache['pubwall'];
  const pub = env.get({ action: 'wall' });
  assert.strictEqual(pub.revealed, false);
  assert.strictEqual(pub.expired, true);
  assert.strictEqual(pub.cards.length, 0, 'no names or messages after expiry');
  assert.strictEqual(env.get({ action: 'wall', wall: wallId }).cards.length, 0, 'not by id either');
  assert.strictEqual(env.post({ action: 'adminPreview', key }).cards.length, 1, 'director still sees it');
  // Revealing again restarts the clock
  env.post({ action: 'adminUpdateWall', key, wall: wallId, revealed: true });
  assert.strictEqual(env.get({ action: 'wall' }).cards.length, 1);
});

test('director can pick the public-until date (today to 90 days), bad dates refused', () => {
  const { env, key } = fresh();
  clock(env, new Date(2026, 11, 14, 10, 0, 0).getTime());
  const wallId = revealedWithCard(env, key);
  const r = env.post({ action: 'adminUpdateWall', key, wall: wallId, publicUntil: '2026-12-20' });
  assert.ok(r.ok, r.error);
  const until = new Date(env.get({ action: 'config' }).wall.publicUntil);
  assert.deepStrictEqual([until.getFullYear(), until.getMonth(), until.getDate(), until.getHours()], [2026, 11, 20, 23]);
  for (const bad of ['2026-12-01', '2027-06-01', '2026-02-30', 'soon', '']) {
    assert.strictEqual(env.post({ action: 'adminUpdateWall', key, wall: wallId, publicUntil: bad }).ok, false, bad);
  }
});

test('sheets made before Public Until: column added, revealed walls get 14 days from now', () => {
  const { env, key } = fresh();
  const wallId = revealedWithCard(env, key);
  const w = env.sheets.Walls.data;
  w[0].length = 6; w[1].length = 6;            // what the live sheet looks like today
  const t0 = Date.parse('2026-12-14T15:00:00Z'); clock(env, t0);
  const cfg = env.get({ action: 'config' }).wall;
  assert.strictEqual(w[0][6], 'Public Until');
  assert.strictEqual(Date.parse(cfg.publicUntil), t0 + 14 * DAY);
  assert.strictEqual(env.get({ action: 'wall', wall: wallId }).cards.length, 1);
  // a wall that was never revealed stays without a date
  const c = env.post({ action: 'adminCreateWall', key, title: 'Spring Concert Shoutouts' });
  assert.strictEqual(c.active.publicUntil, '');
  assert.strictEqual(c.active.isPublic, false);
});

test('changing names does not get around the whole-wall limits', () => {
  const { env } = fresh();
  let t = Date.parse('2026-12-14T15:00:30Z'); clock(env, t);
  let last;
  for (let i = 0; i < 61; i++) last = env.post(Object.assign({}, good, { from: 'Spammer ' + i, message: 'Spam ' + i }));
  assert.strictEqual(last.ok, false);
  assert.ok(/Wait a minute/.test(last.error), last.error);
  assert.strictEqual(env.sheets.Shoutouts.data.length - 1, 60);
  // next minute: allowed again, until 300 are pending on the wall
  for (let m = 1; m <= 5; m++) {
    clock(env, t + m * 60000);
    for (let i = 0; i < 60; i++) last = env.post(Object.assign({}, good, { from: 'S' + m + '-' + i, message: 'Spam ' + m + ' ' + i }));
  }
  assert.strictEqual(env.sheets.Shoutouts.data.length - 1, 300, 'stops at 300 pending');
  assert.ok(/waiting/.test(last.error), last.error);
});

test('approving pending shoutouts makes room under the pending cap', () => {
  const { env, key } = fresh();
  const ids = [];
  for (let m = 0; m < 5; m++) {
    clock(env, Date.parse('2026-12-14T15:00:00Z') + m * 60000);
    for (let i = 0; i < 60; i++) ids.push(env.post(Object.assign({}, good, { from: 'S' + m + '-' + i, message: 'Hi ' + m + ' ' + i })).id);
  }
  clock(env, Date.parse('2026-12-14T15:10:00Z'));
  assert.strictEqual(env.post(Object.assign({}, good, { from: 'Late Kid', message: 'late one' })).ok, false);
  env.post({ action: 'adminSetStatus', key, ids: ids.slice(0, 10), status: 'Approved' });
  assert.ok(env.post(Object.assign({}, good, { from: 'Late Kid', message: 'late one' })).ok);
});

test('server errors do not send internal details', () => {
  const { env } = fresh();
  env.ctx.SpreadsheetApp.getActiveSpreadsheet = () => { throw new Error('Exception: secret internal detail sheet 1hG9'); };
  const r = env.get({ action: 'config' });
  assert.strictEqual(r.ok, false);
  assert.ok(!/secret|1hG9|Exception/.test(r.error), r.error);
  const p = env.post(good);
  assert.ok(!/secret|1hG9/.test(p.error), p.error);
  assert.ok(env.logged.some((l) => /secret internal detail/.test(l)), 'real error goes to the log');
});

console.log('\n' + passed + ' passed' + (process.exitCode ? ', some FAILED' : ''));
