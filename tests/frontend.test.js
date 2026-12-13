/* Front-end unit tests: node tests/frontend.test.js  (loads assets/common.js with fake browser storage) */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('  FAIL ' + name + '\n       ' + e.message); process.exitCode = 1; }
}

function fakeStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
}

function load(now) {
  const ctx = { URLSearchParams, window: {}, sessionStorage: fakeStorage(), localStorage: fakeStorage(), document: {}, location: { pathname: '/shoutout-wall/', search: '' },
    Date: class extends Date { constructor(...a) { super(...(a.length ? a : [now.t])); } static now() { return now.t; } } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'assets', 'common.js'), 'utf8'), ctx);
  return ctx;
}

const DAY = 24 * 60 * 60 * 1000;

test('a key that is not remembered lives only in this tab', () => {
  const now = { t: Date.parse('2026-12-14T15:00:00Z') };
  const c = load(now);
  c.window.SW.saveKey('RAVEN-ABCDEFGHJK', false);
  assert.strictEqual(c.window.SW.savedKey(), 'RAVEN-ABCDEFGHJK');
  assert.strictEqual(c.localStorage.getItem('sw-key'), null);
});

test('a remembered key expires after 30 days', () => {
  const now = { t: Date.parse('2026-12-14T15:00:00Z') };
  const c = load(now);
  c.window.SW.saveKey('RAVEN-ABCDEFGHJK', true);
  c.sessionStorage._m.clear();                       // new tab / browser restart
  now.t += 29 * DAY;
  assert.strictEqual(c.window.SW.savedKey(), 'RAVEN-ABCDEFGHJK');
  assert.strictEqual(c.window.SW.keyRemembered(), true);
  now.t += 2 * DAY;
  assert.strictEqual(c.window.SW.savedKey(), '');
  assert.strictEqual(c.localStorage.getItem('sw-key'), null, 'expired key is deleted');
});

test('a key remembered by the old version (no expiry) is thrown away', () => {
  const now = { t: Date.parse('2026-12-14T15:00:00Z') };
  const c = load(now);
  c.localStorage.setItem('sw-key', 'RAVEN-OLDKEY12');
  assert.strictEqual(c.window.SW.savedKey(), '');
  assert.strictEqual(c.localStorage.getItem('sw-key'), null);
});

test('clearKey removes it everywhere', () => {
  const now = { t: Date.parse('2026-12-14T15:00:00Z') };
  const c = load(now);
  c.window.SW.saveKey('RAVEN-ABCDEFGHJK', true);
  c.window.SW.clearKey();
  assert.strictEqual(c.window.SW.savedKey(), '');
  assert.deepStrictEqual([...c.localStorage._m.keys()].filter((k) => /sw-key/.test(k)), []);
});

test('every public page asks search engines not to index it', () => {
  for (const f of ['index.html', 'wall.html', 'admin.html', 'beta/wall.html']) {
    const html = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    assert.ok(/<meta name="robots" content="noindex/.test(html), f);
  }
});

console.log('\n' + passed + ' passed' + (process.exitCode ? ', some FAILED' : ''));
