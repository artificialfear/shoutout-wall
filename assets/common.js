/* Raven Band Shoutout Wall — shared code (palettes, API, card renderer, theme) */
(function () {
  'use strict';

  // ---- Palettes (keys must match apps-script/Code.gs) ----
  var CARD_COLORS = {
    yellow: { hex: '#FFF1A1', name: 'Yellow' },
    pink: { hex: '#FFC6DC', name: 'Pink' },
    mint: { hex: '#C3F2D6', name: 'Mint' },
    sky: { hex: '#C4E3FF', name: 'Sky' },
    lavender: { hex: '#E0D1FF', name: 'Lavender' },
    peach: { hex: '#FFD3B0', name: 'Peach' },
    lime: { hex: '#E2F59E', name: 'Lime' },
    white: { hex: '#FFFFFF', name: 'White' }
  };
  var INK_COLORS = {
    black: { hex: '#1A1A1A', name: 'Black' },
    navy: { hex: '#1B2A6B', name: 'Navy' },
    purple: { hex: '#5B21B6', name: 'Purple' },
    crimson: { hex: '#B0123A', name: 'Red' },
    forest: { hex: '#146B3A', name: 'Green' },
    teal: { hex: '#0B6570', name: 'Teal' },
    brown: { hex: '#7A3E12', name: 'Brown' },
    magenta: { hex: '#A3127A', name: 'Magenta' }
  };
  var DRAW_COLORS = {
    black: '#1A1A1A', red: '#E0262B', orange: '#F07C12', gold: '#D9A400', green: '#1E9E4A', blue: '#1F6FE0',
    purple: '#7B3FE4', pink: '#E8459A', brown: '#8A4B1C', gray: '#8A8F98', white: '#FFFFFF'
  };
  var DRAW_SIZES = [4, 8, 16];
  var FONTS = {
    hand: { name: 'Handwritten', css: "'Patrick Hand', 'Comic Sans MS', cursive" },
    marker: { name: 'Marker', css: "'Permanent Marker', 'Comic Sans MS', cursive" },
    neat: { name: 'Neat', css: "system-ui, 'Segoe UI', Roboto, Arial, sans-serif" }
  };
  var STICKERS = ['🎺', '🎷', '🥁', '🎶', '🎵', '🎼', '⭐', '🌟', '🔥', '👏', '🙌', '💜', '💙', '🏆', '🎉', '😎', '🤩', '💯', '❄️', '🪶'];
  var BANDS = ['8th Grade Band', '7th Grade Band', '6th Grade Intermediate Band', '6th Grade Beginning Band'];
  var CATEGORIES = {
    person: { label: 'A person', tag: 'Person', placeholder: 'Their name (like "Ava M.")' },
    section: { label: 'A section or instrument', tag: 'Section', placeholder: 'Like "the trumpets" or "low brass"' },
    band: { label: 'A whole band', tag: 'Band', placeholder: '' },
    narrator: { label: 'A narrator', tag: 'Narrator', placeholder: 'The narrator\'s name' },
    other: { label: 'Someone else', tag: 'Shoutout', placeholder: 'Stage crew, parents, a teacher...' }
  };
  var DRAW_W = 600, DRAW_H = 400;

  // ---- API ----
  function apiUrl() {
    var q = new URLSearchParams(location.search).get('api');
    if (q && /^(https:\/\/script\.google\.com\/|http:\/\/(localhost|127\.0\.0\.1)[:/])/.test(q)) return q;
    return (window.SHOUTOUT_CONFIG && window.SHOUTOUT_CONFIG.api) || '';
  }
  function apiReady() { var u = apiUrl(); return !!u && u.indexOf('PASTE_') < 0; }

  function withTimeout(promise, ms) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error('timeout')); }, ms);
      promise.then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
    });
  }

  function request(doFetch, tries) {
    tries = tries || 2;
    return withTimeout(doFetch(), 30000).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).catch(function (err) {
      if (tries > 1) return new Promise(function (res) { setTimeout(res, 1200); }).then(function () { return request(doFetch, tries - 1); });
      throw err;
    });
  }

  // School Chromebooks can block background fetches to Google (the page loads, but fetch() fails).
  // Reads then fall back to a <script> load (JSONP) and student submits to a hidden form post.
  var transport = (function () {
    var forced = new URLSearchParams(location.search).get('transport');
    if (forced === 'jsonp' || forced === 'fetch') return forced;
    try { return sessionStorage.getItem('sw-transport') || 'fetch'; } catch (e) { return 'fetch'; }
  })();
  function useFallback() {
    transport = 'jsonp';
    try { sessionStorage.setItem('sw-transport', 'jsonp'); } catch (e) { /* ignore */ }
  }

  var jsonpCount = 0;
  function jsonp(params) {
    return new Promise(function (resolve, reject) {
      var name = '__swcb' + Date.now().toString(36) + (jsonpCount++);
      var script = document.createElement('script');
      var done = false;
      function cleanup() { done = true; try { delete window[name]; } catch (e) { window[name] = undefined; } script.remove(); clearTimeout(t); }
      var t = setTimeout(function () { if (!done) { cleanup(); reject(new Error('timeout')); } }, 25000);
      window[name] = function (data) { if (!done) { cleanup(); resolve(data); } };
      script.onerror = function () { if (!done) { cleanup(); reject(new Error('script error')); } };
      var q = new URLSearchParams(params);
      q.set('callback', name);
      q.set('_', Date.now());
      script.src = apiUrl() + (apiUrl().indexOf('?') >= 0 ? '&' : '?') + q.toString();
      document.head.appendChild(script);
    });
  }

  function apiGet(params) {
    if (transport === 'jsonp') return request(function () { return jsonp(params).then(fakeResponse); });
    var url = apiUrl() + (apiUrl().indexOf('?') >= 0 ? '&' : '?') + new URLSearchParams(params).toString() + '&_=' + Date.now();
    return withTimeout(fetch(url, { method: 'GET', cache: 'no-store' }), 20000).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).catch(function () {
      useFallback();
      return request(function () { return jsonp(params).then(fakeResponse); });
    });
  }
  function fakeResponse(data) { return { ok: true, json: function () { return data; } }; }

  // Director tools (run on Mr. Graham's devices) need a readable response, so they use fetch only.
  function apiPost(body, tries) {
    return request(function () {
      return fetch(apiUrl(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
    }, tries);
  }

  function makeCid() { return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }

  function formPost(body) {
    return new Promise(function (resolve) {
      var name = 'swpost' + Date.now().toString(36);
      var frame = document.createElement('iframe');
      frame.name = name; frame.style.display = 'none';
      var form = document.createElement('form');
      form.method = 'POST'; form.action = apiUrl(); form.target = name; form.style.display = 'none';
      var input = document.createElement('input');
      input.type = 'hidden'; input.name = 'payload'; input.value = JSON.stringify(body);
      form.appendChild(input);
      document.body.appendChild(frame);
      document.body.appendChild(form);
      form.submit();
      setTimeout(function () { form.remove(); frame.remove(); }, 60000);
      resolve();
    });
  }

  function waitForStatus(cid, ms) {
    var end = Date.now() + ms;
    return new Promise(function (resolve, reject) {
      (function check() {
        jsonp({ action: 'status', cid: cid }).then(function (res) {
          if (res && res.found) return resolve(res.result);
          if (Date.now() > end) return reject(new Error('timeout'));
          setTimeout(check, 1500);
        }).catch(function () {
          if (Date.now() > end) return reject(new Error('timeout'));
          setTimeout(check, 2000);
        });
      })();
    });
  }

  /** Student submit: fetch first; if the school blocks it, hidden form post + status check. */
  function apiSubmit(body) {
    body.cid = body.cid || makeCid();
    function viaForm() {
      useFallback();
      return formPost(body).then(function () { return waitForStatus(body.cid, 30000); });
    }
    if (transport === 'jsonp') return viaForm();
    return withTimeout(fetch(apiUrl(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) }), 20000)
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .catch(function () {
        // The fetch may have reached Google even though the page couldn't read the answer.
        return jsonp({ action: 'status', cid: body.cid }).then(function (res) {
          return res && res.found ? res.result : viaForm();
        }, viaForm);
      });
  }

  // The folder the app lives in, e.g. "/shoutout-wall/". Works whether a page was opened as
  // wall.html, wall (GitHub Pages serves both), or with ?query parameters.
  function siteDir() { return location.pathname.replace(/[^/]*$/, ''); }

  // ---- Small helpers ----
  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') n.className = attrs[k];
      else if (k === 'text') n.textContent = attrs[k];
      else if (k === 'style') n.setAttribute('style', attrs[k]);
      else if (k.indexOf('on') === 0 && typeof attrs[k] === 'function') n.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    });
    (children || []).forEach(function (c) { if (c != null) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }

  function hashNum(str) {
    var h = 0;
    for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
    return Math.abs(h);
  }

  // ---- Drawing (stroke JSON -> SVG) ----
  // ---- Compact drawing format (v2) — must match apps-script/Code.gs ----
  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  function enc12(n) { return B64.charAt((n >> 6) & 63) + B64.charAt(n & 63); }
  function encodePoints(pts) {
    var out = enc12(pts[0]) + enc12(pts[1]);
    for (var i = 2; i < pts.length; i++) {
      var d = pts[i] - pts[i - 2];
      out += (d >= -31 && d <= 31) ? B64.charAt(d + 31) : '_' + enc12(d + 2048);
    }
    return out;
  }
  function decodePoints(str) {
    var pos = 0;
    function c() { var k = B64.indexOf(str.charAt(pos++)); if (k < 0) throw new Error('bad'); return k; }
    function n12() { return (c() << 6) | c(); }
    var pts = [n12(), n12()];
    while (pos < str.length) { var k = c(); pts.push(pts[pts.length - 2] + (k === 63 ? n12() - 2048 : k - 31)); }
    return pts;
  }
  function encodeDrawing(strokes) {
    if (!strokes || !strokes.length) return '';
    return JSON.stringify({ v: 2, s: strokes.map(function (st) { return [st[0], st[1], encodePoints(st[2])]; }) });
  }

  function parseDrawing(d) {
    if (!d) return null;
    try {
      var o = typeof d === 'string' ? JSON.parse(d) : d;
      if (!o || !Array.isArray(o.s) || !o.s.length) return null;
      return { s: o.s.map(function (st) { return [st[0], st[1], typeof st[2] === 'string' ? decodePoints(st[2]) : st[2]]; }) };
    } catch (e) { return null; }
  }

  function strokePath(pts) {
    if (pts.length === 2) return 'M' + pts[0] + ' ' + pts[1] + 'l0.01 0';
    if (pts.length === 4) return 'M' + pts[0] + ' ' + pts[1] + 'L' + pts[2] + ' ' + pts[3];
    var d = 'M' + pts[0] + ' ' + pts[1];
    for (var i = 2; i < pts.length - 2; i += 2) {
      var mx = (pts[i] + pts[i + 2]) / 2, my = (pts[i + 1] + pts[i + 3]) / 2;
      d += 'Q' + pts[i] + ' ' + pts[i + 1] + ' ' + mx + ' ' + my;
    }
    d += 'L' + pts[pts.length - 2] + ' ' + pts[pts.length - 1];
    return d;
  }

  function drawingSvg(d) {
    var o = parseDrawing(d);
    if (!o) return null;
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + DRAW_W + ' ' + DRAW_H);
    svg.setAttribute('class', 'card-drawing');
    svg.setAttribute('aria-label', 'Drawing');
    o.s.forEach(function (st) {
      var p = document.createElementNS(NS, 'path');
      p.setAttribute('d', strokePath(st[2]));
      p.setAttribute('stroke', DRAW_COLORS[st[0]] || '#1A1A1A');
      p.setAttribute('stroke-width', st[1]);
      p.setAttribute('fill', 'none');
      p.setAttribute('stroke-linecap', 'round');
      p.setAttribute('stroke-linejoin', 'round');
      svg.appendChild(p);
    });
    return svg;
  }

  // ---- Card renderer (used by student preview, wall and director page) ----
  function renderCard(c, opts) {
    opts = opts || {};
    var card = CARD_COLORS[c.card] ? c.card : 'yellow';
    var ink = INK_COLORS[c.ink] ? c.ink : 'black';
    var font = FONTS[c.font] ? c.font : 'hand';
    var tilt = opts.noTilt ? 0 : ((hashNum(c.id || c.message || 'x') % 7) - 3) * 0.6;
    var len = (c.message || '').length;
    var sizeClass = len < 60 ? 'msg-l' : len < 140 ? 'msg-m' : 'msg-s';
    var cat = CATEGORIES[c.category] || CATEGORIES.other;

    var stickers = (c.stickers || []).length ? el('div', { class: 'card-stickers', 'aria-hidden': 'true' }, (c.stickers || []).map(function (s) { return el('span', { text: s }); })) : null;
    var art = el('article', {
      class: 'card ' + sizeClass,
      style: '--card:' + CARD_COLORS[card].hex + ';--ink:' + INK_COLORS[ink].hex + ';--font:' + FONTS[font].css + ';--tilt:' + tilt + 'deg'
    }, [
      stickers,
      el('div', { class: 'card-tag', text: cat.tag }),
      el('div', { class: 'card-to' }, [el('span', { class: 'card-to-label', text: 'Shoutout to ' }), el('strong', { text: c.to || '…' })]),
      el('p', { class: 'card-msg', text: c.message || '' }),
      drawingSvg(c.drawing),
      el('div', { class: 'card-from', text: '— ' + (c.from || '…') + (c.fromBand ? ' · ' + c.fromBand : '') })
    ]);
    if (c.id) art.dataset.id = c.id;
    return art;
  }

  // ---- Theme ----
  function initTheme(defaultTheme) {
    var saved = null;
    try { saved = localStorage.getItem('sw-theme'); } catch (e) { /* storage blocked */ }
    var theme = saved || defaultTheme || (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    document.documentElement.setAttribute('data-theme', theme);
    var btn = document.getElementById('themeToggle');
    function label() { btn.textContent = document.documentElement.getAttribute('data-theme') === 'dark' ? '☀️ Light' : '🌙 Dark'; }
    if (btn) {
      label();
      btn.addEventListener('click', function () {
        var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', next);
        try { localStorage.setItem('sw-theme', next); } catch (e) { /* ignore */ }
        label();
      });
    }
  }

  function store(key, val) {
    try {
      if (val === undefined) { var v = localStorage.getItem(key); return v ? JSON.parse(v) : null; }
      if (val === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(val));
    } catch (e) { return null; }
  }

  // ---- Director key on this device ----
  // Kept for this tab (sessionStorage). "Remember" also keeps it in localStorage for 30 days;
  // a remembered key without an expiry (saved by an older version) is thrown away.
  var KEY_DAYS = 30;
  function savedKey() {
    try {
      var k = sessionStorage.getItem('sw-key');
      if (k) return k;
      k = localStorage.getItem('sw-key');
      if (!k) return '';
      var exp = Number(localStorage.getItem('sw-key-exp') || 0);
      if (!exp || Date.now() > exp) { clearKey(); return ''; }
      return k;
    } catch (e) { return ''; }
  }
  function keyRemembered() {
    try { return !!localStorage.getItem('sw-key') && Number(localStorage.getItem('sw-key-exp') || 0) > Date.now(); } catch (e) { return false; }
  }
  function saveKey(k, remember) {
    try {
      sessionStorage.setItem('sw-key', k);
      if (remember) {
        localStorage.setItem('sw-key', k);
        localStorage.setItem('sw-key-exp', String(Date.now() + KEY_DAYS * 24 * 60 * 60 * 1000));
      } else { localStorage.removeItem('sw-key'); localStorage.removeItem('sw-key-exp'); }
    } catch (e) { /* ignore */ }
  }
  function clearKey() {
    try { sessionStorage.removeItem('sw-key'); localStorage.removeItem('sw-key'); localStorage.removeItem('sw-key-exp'); } catch (e) { /* ignore */ }
  }

  function toast(msg, kind) {
    var t = document.getElementById('toast');
    if (!t) { t = el('div', { id: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(t); }
    t.textContent = msg;
    t.className = 'show ' + (kind || '');
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.className = ''; }, 3500);
  }

  window.SW = {
    CARD_COLORS: CARD_COLORS, INK_COLORS: INK_COLORS, DRAW_COLORS: DRAW_COLORS, DRAW_SIZES: DRAW_SIZES, FONTS: FONTS,
    STICKERS: STICKERS, BANDS: BANDS, CATEGORIES: CATEGORIES, DRAW_W: DRAW_W, DRAW_H: DRAW_H,
    siteDir: siteDir, apiUrl: apiUrl, apiReady: apiReady, apiGet: apiGet, apiPost: apiPost, apiSubmit: apiSubmit,
    el: el, encodeDrawing: encodeDrawing, parseDrawing: parseDrawing, renderCard: renderCard, drawingSvg: drawingSvg, strokePath: strokePath, initTheme: initTheme, store: store, toast: toast,
    savedKey: savedKey, saveKey: saveKey, clearKey: clearKey, keyRemembered: keyRemembered
  };
})();
