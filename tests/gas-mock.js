/* Loads apps-script/Code.gs into a Node vm with in-memory mocks that behave like Apps Script. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

function makeEnv() {
  const sheets = {};

  // Apps Script stores "'=text" as the text "=text"; values typed as numbers come back as numbers.
  function store(v) {
    if (typeof v === 'string' && v.startsWith("'")) return v.slice(1);
    if (typeof v === 'string' && /^[=+\-@]/.test(v)) return '#FORMULA:' + v; // would have become a formula
    return v;
  }

  class Range {
    constructor(sheet, r, c, nr, nc) { Object.assign(this, { sheet, r, c, nr, nc }); }
    getValues() {
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const row = this.sheet.data[this.r - 1 + i] || [];
        const o = [];
        for (let j = 0; j < this.nc; j++) { const v = row[this.c - 1 + j]; o.push(v === undefined ? '' : v); }
        out.push(o);
      }
      return out;
    }
    getValue() { return this.getValues()[0][0]; }
    setValues(vals) {
      if (vals.length !== this.nr || vals.some((r) => r.length !== this.nc)) throw new Error('The number of rows or columns in the data does not match the range.');
      vals.forEach((row, i) => {
        const idx = this.r - 1 + i;
        while (this.sheet.data.length <= idx) this.sheet.data.push([]);
        row.forEach((v, j) => { this.sheet.data[idx][this.c - 1 + j] = store(v); });
      });
      return this;
    }
    setValue(v) { return this.setValues([[v]]); }
    setFontWeight() { return this; }
    setNumberFormat() { return this; }
  }

  class Sheet {
    constructor(name) { this.name = name; this.data = []; }
    getRange(r, c, nr, nc) { return new Range(this, r, c, nr || 1, nc || 1); }
    getLastRow() { let n = this.data.length; while (n > 0 && this.data[n - 1].every((v) => v === '' || v === undefined)) n--; return n; }
    appendRow(row) { this.data.splice(this.getLastRow(), 0, row.map(store)); return this; }
    setFrozenRows() { return this; }
    getName() { return this.name; }
  }

  const ss = {
    getSheetByName: (n) => sheets[n] || null,
    insertSheet: (n) => (sheets[n] = new Sheet(n)),
  };

  const props = {};
  const cache = {};
  const logged = [];
  const ctx = {
    console: { log: console.log, error: (...a) => { logged.push(a.join(' ')); } },
    Logger: { log: () => {} },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ss,
      getUi: () => { throw new Error('Cannot call SpreadsheetApp.getUi() from this context.'); },
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); } }) },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => { const e = cache[k]; if (!e || e.exp < Date.now()) return null; return e.v; },
        put: (k, v, ttl) => { cache[k] = { v: String(v), exp: Date.now() + (ttl || 600) * 1000 }; },
        remove: (k) => { delete cache[k]; },
      }),
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock: () => {}, releaseLock: () => {} }) },
    Utilities: {
      DigestAlgorithm: { MD5: 'md5', SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      getUuid: () => crypto.randomUUID(),
      computeDigest: (alg, s) => Array.from(crypto.createHash(alg).update(s, 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
      base64Encode: (bytes) => Buffer.from(bytes.map((b) => (b < 0 ? b + 256 : b))).toString('base64'),
    },
    ContentService: {
      MimeType: { JSON: 'application/json', JAVASCRIPT: 'application/javascript' },
      createTextOutput: (s) => ({ content: s, mime: 'text/plain', setMimeType(m) { this.mime = m; return this; }, getContent() { return this.content; }, getMimeType() { return this.mime; } }),
    },
  };
  vm.createContext(ctx);
  const code = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8');
  vm.runInContext(code, ctx, { filename: 'Code.gs' });

  return {
    ctx, sheets, props, cache, logged,
    get: (params) => JSON.parse(ctx.doGet({ parameter: params || {} }).getContent()),
    post: (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).getContent()),
  };
}

module.exports = { makeEnv };
