/* The Shoutout Wall: viewboard wall / spotlight, and students' devices.
 *
 * Speed notes (140+ notes on a viewboard):
 * - Each note is built ONCE and kept. Switching modes, searching, resizing, Fit all and A−/A+ only
 *   MOVE or SCALE notes (CSS transforms) — nothing is rebuilt and no text is re-laid out.
 * - The layout is a JS masonry: note heights are measured once at a fixed width, then positions are
 *   simple math. Fit all tries every column count on paper and picks the biggest scale that fits.
 * - Notes off screen are skipped by the browser (content-visibility) while auto-scrolling.
 * - The 10-second check sends the last version it saw; if nothing changed, the server says so
 *   without sending all the notes again.
 */
(function () {
  'use strict';
  var SW = window.SW, $ = function (id) { return document.getElementById(id); };
  SW.initTheme('dark');

  var CARD_W = 300, GAP_X = 26, GAP_Y = 6, PAD_X = 26, PAD_TOP = 6;

  var params = new URLSearchParams(location.search);
  var wallId = params.get('wall') || '';
  var state = {
    cards: [], byId: {}, els: {}, mode: 'grid', query: '', scale: Number(SW.store('sw-wall-scale')) || 1,
    spotIndex: 0, playing: true, spotTimer: null, scrolling: false, preview: false, loadedOnce: false,
    fit: false, rev: '', revealed: false, qrHidden: false, wallOpen: false
  };

  function directorKey() {
    try { return sessionStorage.getItem('sw-key') || localStorage.getItem('sw-key') || ''; } catch (e) { return ''; }
  }

  function setQrScale(s) { document.documentElement.style.setProperty('--wall-scale', s); }
  setQrScale(state.scale);

  // ---------- QR code for the student link ----------
  function studentUrl() {
    var u = location.origin + SW.siteDir();
    var api = params.get('api');
    return api ? u + '?api=' + encodeURIComponent(api) : u;
  }
  function qrSvg(text) {
    if (typeof window.qrcode !== 'function') return '';
    var q = window.qrcode(0, 'M');
    q.addData(text);
    q.make();
    return q.createSvgTag({ cellSize: 8, margin: 2, scalable: true, alt: 'QR code for the shoutout page' });
  }
  (function () {
    var svg = qrSvg(studentUrl());
    $('qrBig').innerHTML = svg;
    $('qrSmall').innerHTML = svg;
    $('qrUrl').textContent = location.host + SW.siteDir();
  })();
  function qrShown() { return state.wallOpen && !state.qrHidden && state.revealed; }
  function showQr() {
    var on = qrShown();
    $('qrBadge').classList.toggle('hidden', !on);
    $('qrBtn').classList.toggle('hidden', !state.wallOpen);
    syncButtons();
  }
  $('qrClose').addEventListener('click', function () { state.qrHidden = true; showQr(); scheduleLayout(); });
  $('qrBtn').addEventListener('click', function () { state.qrHidden = !state.qrHidden; showQr(); scheduleLayout(); });

  // ---------- Loading ----------
  function load() {
    if (!SW.apiReady()) {
      $('setupWarn').classList.remove('hidden');
      $('loading').textContent = 'Not connected yet.';
      return;
    }
    var key = directorKey();
    var req = key ? SW.apiPost({ action: 'adminPreview', key: key, wall: wallId, rev: state.rev })
      : SW.apiGet({ action: 'wall', wall: wallId, rev: state.rev });
    req.then(function (res) {
      if (key && res && res.auth === false) {
        try { sessionStorage.removeItem('sw-key'); } catch (e) { /* ignore */ }
        state.rev = '';
        return load();
      }
      if (!res || !res.ok) { if (!state.loadedOnce) $('loading').textContent = (res && res.error) || 'Couldn\'t load the wall.'; return; }
      if (res.unchanged) return; // nothing changed since last time
      handle(res);
    }).catch(function () {
      if (!state.loadedOnce) $('loading').textContent = 'Couldn\'t reach the wall. Check the internet; it will keep trying.';
    });
  }

  function handle(res) {
    state.loadedOnce = true;
    state.rev = res.rev || '';
    $('loading').classList.add('hidden');
    var w = res.wall || {};
    if (!wallId && w.id) wallId = w.id;
    $('title').textContent = w.title || 'Shoutout Wall';
    document.title = (w.title || 'Shoutout Wall') + ' · Raven Band';
    state.preview = !!res.preview && !w.revealed;
    state.wallOpen = !!w.open;
    $('previewBanner').classList.toggle('hidden', !state.preview);

    if (!res.revealed) {
      state.revealed = false;
      $('closedView').classList.remove('hidden');
      $('controls').classList.add('hidden');
      $('gridView').classList.add('hidden');
      $('spotView').classList.add('hidden');
      $('spotNav').classList.add('hidden');
      $('emptyView').classList.add('hidden');
      $('count').textContent = '';
      $('closedTitle').textContent = w.title ? w.title : 'The wall is being built!';
      $('closedText').textContent = 'The wall is being built! Shoutouts will appear here when Mr. Graham reveals it.';
      $('sendLink').classList.toggle('hidden', !w.open);
      $('sendUrl').textContent = location.host + SW.siteDir();
      showQr();
      return;
    }
    var wasRevealed = state.revealed;
    state.revealed = true;
    $('closedView').classList.add('hidden');
    $('controls').classList.remove('hidden');
    $('gridView').classList.remove('hidden');
    showQr();

    var firstLoad = !wasRevealed || !state.cardsLoaded;
    var fresh = [], keep = {};
    res.cards.forEach(function (c) {
      keep[c.id] = true;
      var old = state.byId[c.id];
      if (!old) { state.byId[c.id] = c; state.cards.push(c); fresh.push(c.id); }
      else if (old.message !== c.message || old.to !== c.to || old.from !== c.from || old.drawing !== c.drawing) {
        // edited by the director: rebuild just this note
        state.byId[c.id] = c;
        state.cards[state.cards.indexOf(old)] = c;
        dropEl(c.id);
        fresh.push(c.id);
      }
    });
    // Notes hidden after approval
    state.cards = state.cards.filter(function (c) {
      if (keep[c.id]) return true;
      delete state.byId[c.id]; dropEl(c.id); return false;
    });
    state.cardsLoaded = true;
    $('count').textContent = state.cards.length + ' shoutout' + (state.cards.length === 1 ? '' : 's');

    buildEls(firstLoad ? [] : fresh);
    layout();
    if (!firstLoad && fresh.length) {
      SW.toast('✨ ' + (fresh.length === 1 ? 'New shoutout!' : fresh.length + ' new shoutouts!'), 'good');
      if (state.mode === 'spot') {
        var idx = visible().map(function (c) { return c.id; }).indexOf(fresh[fresh.length - 1]);
        if (idx >= 0) state.spotIndex = idx;
        showSpot();
      }
    }
  }

  // ---------- Notes: built once, then only moved ----------
  function matches(c) {
    if (!state.query) return true;
    var q = state.query.toLowerCase();
    return (c.to + ' ' + c.from + ' ' + c.message + ' ' + c.fromBand).toLowerCase().indexOf(q) >= 0;
  }
  function visible() { return state.cards.filter(matches); }

  function dropEl(id) {
    var e = state.els[id];
    if (e) { if (ro) ro.unobserve(e.slot); e.slot.remove(); delete state.els[id]; }
  }

  function buildEls(glowIds) {
    var inner = $('gridInner'), created = [];
    state.cards.forEach(function (c) {
      if (state.els[c.id]) return;
      var card = SW.renderCard(c);
      card.addEventListener('click', function (e) { e.stopPropagation(); openZoom(c); });
      var slot = document.createElement('div');
      slot.className = 'card-slot';
      slot.appendChild(card);
      inner.appendChild(slot);
      var e = { slot: slot, card: card, h: 0 };
      slot._sw = e;
      state.els[c.id] = e;
      created.push(e);
      if (glowIds.indexOf(c.id) >= 0) {
        card.classList.add('new');
        setTimeout(function () { card.classList.remove('new'); }, 10000);
      }
    });
    measure(created);
  }

  // One layout pass for all new notes: append everything, then read every height.
  function measure(list) {
    list.forEach(function (e) { e.slot.classList.remove('cv'); });
    list.forEach(function (e) { e.h = e.slot.offsetHeight; });
    list.forEach(function (e) {
      e.slot.style.containIntrinsicSize = CARD_W + 'px ' + e.h + 'px';
      e.slot.classList.add('cv');
      if (ro) ro.observe(e.slot);
    });
  }
  function remeasureAll() {
    measure(Object.keys(state.els).map(function (k) { return state.els[k]; }));
    layout();
  }
  // Notes can change height after they're measured (a handwriting font finishing its download,
  // a drawing appearing). Watch every note and re-place the wall when one changes size.
  var ro = window.ResizeObserver ? new ResizeObserver(function (entries) {
    var changed = false;
    entries.forEach(function (en) {
      var e = en.target._sw;
      if (!e) return;
      var h = en.target.offsetHeight;
      if (Math.abs(h - e.h) > 1) {
        e.h = h;
        en.target.style.containIntrinsicSize = CARD_W + 'px ' + h + 'px';
        changed = true;
      }
    });
    if (changed) scheduleLayout();
  }) : null;
  if (document.fonts) {
    if (document.fonts.ready) document.fonts.ready.then(function () { if (state.cardsLoaded) remeasureAll(); });
    if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', function () { if (state.cardsLoaded) remeasureAll(); });
  }

  // Masonry on paper: shortest column first. Returns positions + total height.
  function masonry(list, n) {
    var cols = [], pos = [], i;
    for (i = 0; i < n; i++) cols.push(0);
    for (i = 0; i < list.length; i++) {
      var best = 0;
      for (var k = 1; k < n; k++) if (cols[k] < cols[best] - 0.5) best = k;
      var e = state.els[list[i].id];
      pos.push([best * (CARD_W + GAP_X), cols[best]]);
      cols[best] += (e ? e.h : 200) + GAP_Y;
    }
    var h = 0;
    for (i = 0; i < n; i++) h = Math.max(h, cols[i]);
    return { pos: pos, h: h };
  }

  function layout() {
    if (!state.revealed) return;
    var list = visible().reverse(); // newest first
    var shown = {};
    list.forEach(function (c) { shown[c.id] = true; });
    Object.keys(state.els).forEach(function (id) { state.els[id].slot.style.display = shown[id] ? '' : 'none'; });

    $('emptyView').classList.toggle('hidden', list.length > 0);
    $('emptyView').textContent = state.cards.length === 0 ? 'No shoutouts on this wall yet.' : 'No shoutouts match "' + state.query + '".';

    var grid = $('gridView'), inner = $('gridInner');
    var W = document.documentElement.clientWidth;
    var s, n, m, offX;
    if (state.fit) {
      var reserve = qrShown() ? 250 : 0;
      var top = grid.getBoundingClientRect().top + window.scrollY;
      var bottomPad = document.body.classList.contains('is-fs') ? 70 : 16;
      var availW = W - 2 * 18 - reserve, availH = window.innerHeight - top - PAD_TOP - bottomPad;
      var best = { s: 0, n: 1, m: null };
      var maxN = Math.max(1, Math.min(list.length, 40));
      for (var k = 1; k <= maxN; k++) {
        var mk = masonry(list, k);
        var wk = k * CARD_W + (k - 1) * GAP_X;
        var sk = Math.min(availW / wk, availH / Math.max(1, mk.h), 1.6);
        if (sk > best.s) best = { s: sk, n: k, m: mk };
      }
      s = best.s; n = best.n; m = best.m || masonry(list, 1);
      offX = 18 + (availW - (n * CARD_W + (n - 1) * GAP_X) * s) / 2;
      setQrScale(1);
    } else {
      s = state.scale;
      n = Math.max(1, Math.floor((W - 2 * PAD_X + GAP_X) / ((CARD_W + GAP_X) * s)));
      m = masonry(list, n);
      offX = (W - (n * CARD_W + (n - 1) * GAP_X) * s) / 2;
      setQrScale(s);
    }
    list.forEach(function (c, i) {
      state.els[c.id].slot.style.transform = 'translate(' + m.pos[i][0] + 'px,' + m.pos[i][1] + 'px)';
    });
    inner.style.transform = 'translate(' + Math.max(0, offX) + 'px,' + PAD_TOP + 'px) scale(' + s + ')';
    var extra = state.fit ? 0 : 60 + (qrShown() ? 300 * s : 0);
    grid.style.height = Math.ceil(m.h * s + PAD_TOP + extra) + 'px';
    state.layoutScale = s;
    if (state.fit) window.scrollTo(0, 0);
    syncButtons();
  }
  var layoutTimer;
  function scheduleLayout() { clearTimeout(layoutTimer); layoutTimer = setTimeout(layout, 120); }
  window.addEventListener('resize', scheduleLayout);
  document.addEventListener('fullscreenchange', function () { setTimeout(layout, 250); });

  // ---------- Tap a note to see it big ----------
  var zoomWasScrolling = false;
  function openZoom(c) {
    var box = $('zoomCard');
    box.innerHTML = '';
    var card = SW.renderCard(c, { noTilt: true });
    box.appendChild(card);
    $('zoomView').classList.remove('hidden');
    setTimeout(function () { document.body.classList.remove('show-bar'); }, 0);
    zoomWasScrolling = state.scrolling;
    if (state.scrolling) stopScroll();
    var scale = Math.min(2.4, window.innerWidth / 560, window.innerHeight / 380);
    for (var i = 0; i < 12; i++) {
      card.style.setProperty('--scale', scale.toFixed(2));
      if (card.offsetHeight <= window.innerHeight * 0.88 || scale < 0.9) break;
      scale *= 0.88;
    }
  }
  function closeZoom() {
    if ($('zoomView').classList.contains('hidden')) return;
    $('zoomView').classList.add('hidden');
    $('zoomCard').innerHTML = '';
    if (zoomWasScrolling) $('scrollBtn').click();
  }
  $('zoomView').addEventListener('click', function (e) { e.stopPropagation(); closeZoom(); });
  $('zoomView').addEventListener('pointerdown', function (e) { e.stopPropagation(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeZoom(); });

  // ---------- Spotlight (an overlay — the wall underneath stays as it is) ----------
  function showSpot() {
    var list = visible(), spot = $('spotView');
    spot.innerHTML = '';
    clearTimeout(state.spotTimer);
    $('spotNav').classList.toggle('hidden', list.length === 0);
    if (!list.length) return;
    if (state.spotIndex >= list.length) state.spotIndex = 0;
    if (state.spotIndex < 0) state.spotIndex = list.length - 1;
    spot.appendChild(SW.renderCard(list[state.spotIndex], { noTilt: true }));
    $('spotPos').textContent = (state.spotIndex + 1) + ' / ' + list.length;
    if (state.playing) {
      var c = list[state.spotIndex];
      var ms = 7000 + Math.min(6000, (c.message || '').length * 30) + (c.drawing ? 2000 : 0);
      state.spotTimer = setTimeout(function () { state.spotIndex++; showSpot(); }, ms);
    }
  }
  function setMode(mode) {
    state.mode = mode;
    $('modeBtn').textContent = mode === 'grid' ? '🔦 Spotlight' : '🧱 Wall';
    $('scrollBtn').classList.toggle('hidden', mode !== 'grid');
    if (mode === 'spot') {
      stopScroll(); stopFit();
      $('spotView').classList.remove('hidden');
      document.body.classList.add('spot-on');
      showSpot();
    } else {
      clearTimeout(state.spotTimer);
      $('spotView').classList.add('hidden');
      $('spotNav').classList.add('hidden');
      $('spotView').innerHTML = '';
      document.body.classList.remove('spot-on');
    }
    syncButtons();
  }

  // ---------- Controls ----------
  var searchTimer;
  $('search').addEventListener('input', function () {
    var v = this.value.trim();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      state.query = v; state.spotIndex = 0;
      layout();
      if (state.mode === 'spot') showSpot();
    }, 150);
  });
  $('modeBtn').addEventListener('click', function () { setMode(state.mode === 'grid' ? 'spot' : 'grid'); });
  $('prevBtn').addEventListener('click', function () { state.spotIndex--; showSpot(); });
  $('nextBtn').addEventListener('click', function () { state.spotIndex++; showSpot(); });
  $('playBtn').addEventListener('click', function () {
    state.playing = !state.playing;
    this.textContent = state.playing ? '⏸ Pause' : '▶ Play';
    showSpot();
  });
  function setScale(s) {
    stopFit(true);
    state.scale = Math.max(0.4, Math.min(2.2, +s.toFixed(2)));
    SW.store('sw-wall-scale', state.scale);
    layout();
  }
  $('smaller').addEventListener('click', function () { setScale((state.fit ? state.layoutScale : state.scale) - 0.15); });
  $('bigger').addEventListener('click', function () { setScale((state.fit ? state.layoutScale : state.scale) + 0.15); });

  // ---------- Fit all ----------
  function startFit() {
    stopScroll();
    if (state.mode !== 'grid') setMode('grid');
    state.fit = true;
    document.body.classList.add('fit-all');
    layout();
  }
  function stopFit(noLayout) {
    if (!state.fit) return;
    state.fit = false;
    document.body.classList.remove('fit-all');
    if (!noLayout) layout();
  }
  $('fitBtn').addEventListener('click', function () { if (state.fit) stopFit(); else startFit(); });
  $('fsBtn').addEventListener('click', function () { toggleFs(); });
  document.addEventListener('keydown', function (e) {
    if (e.target && e.target.tagName === 'INPUT') return;
    if (state.mode === 'spot') {
      if (e.key === 'ArrowRight') { state.spotIndex++; showSpot(); }
      if (e.key === 'ArrowLeft') { state.spotIndex--; showSpot(); }
      if (e.key === ' ') { e.preventDefault(); $('playBtn').click(); }
    }
  });

  // ---------- Auto-scroll ----------
  var lastT = 0, pauseUntil = 0, scrollPos = 0;
  function step(t) {
    if (!state.scrolling) return;
    var dt = lastT ? Math.min(100, t - lastT) : 0; lastT = t;
    if (t > pauseUntil) {
      var max = document.documentElement.scrollHeight - window.innerHeight;
      if (window.scrollY >= max - 2) {
        pauseUntil = t + 5000;
        setTimeout(function () { window.scrollTo({ top: 0, behavior: 'smooth' }); scrollPos = 0; }, 3500);
      } else {
        scrollPos = Math.max(scrollPos, window.scrollY) + dt * 0.035;
        window.scrollTo(0, scrollPos);
      }
    }
    requestAnimationFrame(step);
  }
  function stopScroll() {
    state.scrolling = false;
    $('scrollBtn').textContent = '▶ Auto-scroll';
    document.body.classList.remove('scrolling');
    syncButtons();
  }
  $('scrollBtn').addEventListener('click', function () {
    if (state.scrolling) { stopScroll(); return; }
    stopFit();
    state.scrolling = true; lastT = 0; scrollPos = window.scrollY; pauseUntil = 0;
    this.textContent = '⏸ Stop scroll';
    document.body.classList.add('scrolling');
    syncButtons();
    requestAnimationFrame(step);
  });

  // ---------- Director preview from this page ----------
  $('keyBtn').addEventListener('click', function () {
    var k = $('keyInput').value.trim();
    if (!k) return;
    SW.apiPost({ action: 'adminPreview', key: k, wall: wallId }).then(function (res) {
      if (!res.ok) { SW.toast(res.error || 'Wrong key.', 'bad'); return; }
      try { sessionStorage.setItem('sw-key', k); } catch (e) { /* ignore */ }
      $('keyInput').value = '';
      handle(res);
    }).catch(function () { SW.toast('Couldn\'t reach the wall.', 'bad'); });
  });
  $('endPreview').addEventListener('click', function () {
    try { sessionStorage.removeItem('sw-key'); localStorage.removeItem('sw-key'); } catch (e) { /* ignore */ }
    state.rev = '';
    load();
  });

  // ---------- Full screen ----------
  function toggleFs() {
    if (document.fullscreenElement) { document.exitFullscreen(); return; }
    var el = document.documentElement;
    var req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (req) {
      var p = req.call(el);
      if (p && p.catch) p.catch(function () { document.body.classList.toggle('is-fs'); scheduleLayout(); });
    } else {
      document.body.classList.toggle('is-fs');
      scheduleLayout();
    }
  }
  document.addEventListener('fullscreenchange', function () {
    var on = !!document.fullscreenElement;
    document.body.classList.toggle('is-fs', on);
    if (on) { SW.toast('Full screen. Tap anywhere for controls.'); showBar(); } else document.body.classList.remove('show-bar');
  });
  $('fsExit').addEventListener('click', function (e) {
    e.stopPropagation();
    document.body.classList.remove('show-bar');
    if (document.fullscreenElement) document.exitFullscreen(); else { document.body.classList.remove('is-fs'); scheduleLayout(); }
  });

  // Full-screen control bar: tap anywhere (or ☰ Controls) to show it for a few seconds
  var barTimer;
  function showBar() {
    if (!document.body.classList.contains('is-fs')) return;
    document.body.classList.add('show-bar');
    clearTimeout(barTimer);
    barTimer = setTimeout(function () { document.body.classList.remove('show-bar'); }, 6000);
  }
  document.addEventListener('pointerdown', function () { showBar(); });
  document.addEventListener('mousemove', function () { if (document.body.classList.contains('show-bar')) showBar(); });
  $('fsHandle').addEventListener('click', function (e) { e.stopPropagation(); showBar(); });
  Array.prototype.forEach.call(document.querySelectorAll('#fsBar [data-proxy]'), function (b) {
    b.addEventListener('click', function (e) { e.stopPropagation(); $(b.dataset.proxy).click(); showBar(); });
  });
  function syncButtons() {
    $('fitBtn').classList.toggle('on', state.fit);
    $('fitBtn').textContent = state.fit ? '🔲 Fit all: on' : '🔲 Fit all';
    Array.prototype.forEach.call(document.querySelectorAll('#fsBar [data-proxy]'), function (b) {
      var src = $(b.dataset.proxy);
      b.textContent = src.textContent;
      b.classList.toggle('on', src.classList.contains('on') || (b.dataset.proxy === 'scrollBtn' && state.scrolling));
      b.classList.toggle('hidden', src.classList.contains('hidden'));
    });
  }
  document.addEventListener('keydown', function (e) {
    if (e.target && e.target.tagName === 'INPUT') return;
    if (e.key === 'f' || e.key === 'F') toggleFs();
  });

  // ---------- Live updates ----------
  load();
  (function poll() {
    setTimeout(function () { if (!document.hidden) load(); poll(); }, 10000 + Math.random() * 3000);
  })();
})();
