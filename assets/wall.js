/* The Shoutout Wall (promoted from the beta/ test version, Dec 10, 2026).
 * Same layout as the live wall (CSS columns, which works on the viewboard). Speed changes only:
 *  - Notes are built once and kept. Mode switches, search and live updates no longer throw away and
 *    rebuild every note; new notes are added at the top, hidden ones removed, search just hides/shows.
 *  - Spotlight is an overlay on top of the wall, so the wall isn't touched when switching.
 *  - Fit all needs ~3-5 measurements instead of ~10, and only re-fits when notes were added/removed.
 *  - The 10-second check sends the version it last saw; if nothing changed, nothing is downloaded.
 *  - No content-visibility, no transform-scaling of the whole wall (those broke 1.7.0 on the viewboard).
 */
(function () {
  'use strict';
  var SW = window.SW, $ = function (id) { return document.getElementById(id); };
  SW.initTheme('dark');

  var params = new URLSearchParams(location.search);
  var wallId = params.get('wall') || '';
  var state = {
    cards: [], ids: {}, mode: 'grid', query: '', scale: Number(SW.store('sw-wall-scale')) || 1,
    spotIndex: 0, playing: true, spotTimer: null, scrolling: false, preview: false, loadedOnce: false,
    slots: {}, rev: ''
  };

  function directorKey() {
    return SW.savedKey();
  }

  function applyScale(noSave) {
    document.documentElement.style.setProperty('--wall-scale', state.scale);
    document.documentElement.style.setProperty('--col', Math.round(300 * state.scale) + 'px');
    if (!noSave) SW.store('sw-wall-scale', state.scale);
  }
  applyScale();

  // ---------- QR code for the student link ----------
  function appDir() { return SW.siteDir().replace(/beta\/$/, ''); }
  function studentUrl() {
    var u = location.origin + appDir();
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
    $('qrUrl').textContent = location.host + appDir();
  })();
  state.qrHidden = false;
  state.wallOpen = false;
  function showQr() {
    var on = state.wallOpen && !state.qrHidden && $('closedView').classList.contains('hidden');
    $('qrBadge').classList.toggle('hidden', !on);
    $('qrBtn').classList.toggle('hidden', !state.wallOpen);
    $('gridView').classList.toggle('has-qr', on);
  }
  $('qrClose').addEventListener('click', function () { state.qrHidden = true; showQr(); });
  $('qrBtn').addEventListener('click', function () { state.qrHidden = !state.qrHidden; showQr(); });

  // ---------- Loading ----------
  function load() {
    if (!SW.apiReady()) {
      $('setupWarn').classList.remove('hidden');
      $('loading').textContent = 'Not connected yet.';
      return;
    }
    var key = directorKey();
    // A wall left open past its public time: ask for everything again so the server can take it down.
    if (state.publicUntil && Date.now() > state.publicUntil) { state.rev = ''; state.publicUntil = 0; }
    var req = key ? SW.apiPost({ action: 'adminPreview', key: key, wall: wallId, rev: state.rev })
      : SW.apiGet({ action: 'wall', wall: wallId, rev: state.rev });
    req.then(function (res) {
      if (key && res && res.auth === false) {
        SW.clearKey();
        state.rev = '';
        return load();
      }
      if (!res || !res.ok) { if (!state.loadedOnce) $('loading').textContent = (res && res.error) || 'Couldn\'t load the wall.'; return; }
      if (res.unchanged) return; // nothing approved/hidden/edited since last check
      handle(res);
    }).catch(function () {
      if (!state.loadedOnce) $('loading').textContent = 'Couldn\'t reach the wall. Check the internet; it will keep trying.';
    });
  }

  function handle(res) {
    state.loadedOnce = true;
    if (res.rev) state.rev = res.rev;
    $('loading').classList.add('hidden');
    var w = res.wall || {};
    if (!wallId && w.id) wallId = w.id;
    $('title').textContent = w.title || 'Shoutout Wall';
    document.title = (w.title || 'Shoutout Wall') + ' · Raven Band';
    state.preview = !!res.preview && !w.revealed;
    state.wallOpen = !!w.open;
    state.publicUntil = w.publicUntil ? Date.parse(w.publicUntil) : 0;
    $('previewBanner').classList.toggle('hidden', !state.preview);

    if (!res.revealed) {
      $('closedView').classList.remove('hidden');
      $('controls').classList.add('hidden');
      $('gridView').classList.add('hidden');
      $('spotView').classList.add('hidden');
      $('spotNav').classList.add('hidden');
      $('count').textContent = '';
      $('closedTitle').textContent = w.title ? w.title : 'The wall is being built!';
      $('closedText').textContent = res.expired
        ? 'This wall has been taken down. Thanks for all the shoutouts!'
        : 'The wall is being built! Shoutouts will appear here when Mr. Graham reveals it.';
      $('sendLink').classList.toggle('hidden', !w.open);
      $('sendUrl').textContent = location.host + appDir();
      showQr();
      return;
    }
    $('closedView').classList.add('hidden');
    $('controls').classList.remove('hidden');
    showQr();

    var firstLoad = !state.cardsLoaded;
    var fresh = [];
    var edited = [];
    res.cards.forEach(function (c) {
      if (!state.ids[c.id]) { state.ids[c.id] = true; state.cards.push(c); fresh.push(c.id); return; }
      var i = -1;
      for (var k = 0; k < state.cards.length; k++) if (state.cards[k].id === c.id) { i = k; break; }
      var o = state.cards[i];
      if (o && (o.message !== c.message || o.to !== c.to || o.from !== c.from || o.drawing !== c.drawing)) {
        state.cards[i] = c; edited.push(c.id); dropSlot(c.id);
      }
    });
    // Drop cards that were hidden after approval
    var keep = {}, before = state.cards.length;
    res.cards.forEach(function (c) { keep[c.id] = true; });
    state.cards = state.cards.filter(function (c) { if (!keep[c.id]) { delete state.ids[c.id]; dropSlot(c.id); return false; } return true; });
    var removed = before - state.cards.length + edited.length;
    $('count').textContent = state.cards.length + ' shoutout' + (state.cards.length === 1 ? '' : 's');
    var viewShown = !$('gridView').classList.contains('hidden') || !$('spotView').classList.contains('hidden') || !$('emptyView').classList.contains('hidden');
    if (!firstLoad && viewShown && fresh.length === 0 && removed === 0) return; // nothing new: don't redraw
    state.cardsLoaded = true;
    if (!firstLoad && fresh.length) {
      SW.toast('✨ ' + (fresh.length === 1 ? 'New shoutout!' : fresh.length + ' new shoutouts!'), 'good');
      if (state.mode === 'spot') {
        var idx = visible().map(function (c) { return c.id; }).indexOf(fresh[0]);
        if (idx >= 0) state.spotIndex = idx;
      }
    }
    render(firstLoad ? [] : fresh);
  }

  // ---------- Rendering ----------
  function matches(c) {
    if (!state.query) return true;
    var q = state.query.toLowerCase();
    return (c.to + ' ' + c.from + ' ' + c.message + ' ' + c.fromBand).toLowerCase().indexOf(q) >= 0;
  }

  function visible() { return state.cards.filter(matches); }

  function dropSlot(id) {
    var sl = state.slots[id];
    if (sl) { sl.remove(); delete state.slots[id]; }
  }

  function makeSlot(c) {
    var card = SW.renderCard(c);
    card.addEventListener('click', function (e) { e.stopPropagation(); openZoom(c); });
    // Each note sits in its own slot with room above it for the tape and stickers, so nothing
    // pokes into the column before it.
    var slot = document.createElement('div');
    slot.className = 'card-slot';
    slot.appendChild(card);
    slot._card = card;
    state.slots[c.id] = slot;
    return slot;
  }

  // Build each note once. New notes go in at the top (newest first); search only hides/shows.
  function render(fresh) {
    fresh = fresh || [];
    var grid = $('gridView');
    var newest = state.cards.slice().reverse();
    var missing = newest.filter(function (c) { return !state.slots[c.id]; });
    if (missing.length) {
      if (!grid.firstChild || missing.length === newest.length) {
        // first build (or everything new): one batch, in order
        var frag = document.createDocumentFragment();
        newest.forEach(function (c) { frag.appendChild(state.slots[c.id] || makeSlot(c)); });
        grid.appendChild(frag);
      } else {
        // put each missing note right before the next-older note that already exists
        newest.forEach(function (c, i) {
          if (state.slots[c.id] && state.slots[c.id].parentNode === grid) return;
          var slot = state.slots[c.id] || makeSlot(c);
          var after = null;
          for (var j = i + 1; j < newest.length; j++) {
            var sj = state.slots[newest[j].id];
            if (sj && sj.parentNode === grid) { after = sj; break; }
          }
          grid.insertBefore(slot, after);
        });
      }
    }
    fresh.forEach(function (id) {
      var sl = state.slots[id];
      if (!sl) return;
      sl._card.classList.add('new');
      setTimeout(function () { sl._card.classList.remove('new'); }, 10000);
    });
    applySearch();
    if (state.mode === 'spot') showSpot();
    afterRender(fresh.length > 0 || missing.length > 0);
  }

  function applySearch() {
    var shown = 0;
    state.cards.forEach(function (c) {
      var sl = state.slots[c.id];
      if (!sl) return;
      var on = matches(c);
      if (on) shown++;
      var want = on ? '' : 'none';
      if (sl.style.display !== want) sl.style.display = want;
    });
    $('gridView').classList.remove('hidden');
    $('emptyView').classList.toggle('hidden', shown > 0);
    $('emptyView').textContent = state.cards.length === 0 ? 'No shoutouts on this wall yet.' : 'No shoutouts match "' + state.query + '".';
  }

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
    // Biggest size that still fits on the screen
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

  function afterRender(changed) {
    if (state.fit && changed !== false) {
      requestAnimationFrame(fitNow);
      // Measure again once new notes have finished appearing and fonts/drawings have settled
      clearTimeout(state.refitTimer);
      state.refitTimer = setTimeout(fitNow, 1200);
    }
    syncButtons();
  }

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

  // ---------- Controls ----------
  var searchTimer;
  $('search').addEventListener('input', function () {
    var v = this.value.trim();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      state.query = v; state.spotIndex = 0;
      applySearch();
      if (state.mode === 'spot') showSpot();
      afterRender(true);
    }, 200);
  });
  $('modeBtn').addEventListener('click', function () {
    state.mode = state.mode === 'grid' ? 'spot' : 'grid';
    this.textContent = state.mode === 'grid' ? '🔦 Spotlight' : '🧱 Wall';
    $('scrollBtn').classList.toggle('hidden', state.mode !== 'grid');
    clearTimeout(state.spotTimer);
    if (state.mode === 'spot') {
      stopScroll(); stopFit();
      $('spotView').classList.remove('hidden');
      showSpot();
    } else {
      $('spotView').classList.add('hidden');
      $('spotNav').classList.add('hidden');
      $('spotView').innerHTML = '';
    }
    syncButtons();
  });
  $('prevBtn').addEventListener('click', function () { state.spotIndex--; showSpot(); });
  $('nextBtn').addEventListener('click', function () { state.spotIndex++; showSpot(); });
  $('playBtn').addEventListener('click', function () {
    state.playing = !state.playing;
    this.textContent = state.playing ? '⏸ Pause' : '▶ Play';
    showSpot();
  });
  $('smaller').addEventListener('click', function () { stopFit(); state.scale = Math.max(0.4, +(state.scale - 0.15).toFixed(2)); applyScale(); });
  $('bigger').addEventListener('click', function () { stopFit(); state.scale = Math.min(2.2, +(state.scale + 0.15).toFixed(2)); applyScale(); });

  // ---------- Fit all: shrink every card so the whole wall fits on one screen ----------
  state.fit = false;
  state.savedScale = state.scale;
  // Fit all with a few smart guesses instead of ~10 blind tries. Each try = one full layout, which is
  // the expensive part on the viewboard. Text area grows with scale², so height ≈ k·scale².
  function fitNow() {
    if (!state.fit || state.mode !== 'grid') return;
    var grid = $('gridView');
    if (grid.classList.contains('hidden')) return;
    var top = grid.getBoundingClientRect().top + window.scrollY;
    var avail = window.innerHeight - top;
    function fits(h) { return h <= avail && grid.scrollWidth <= window.innerWidth + 2; }
    // Start from what's already on screen: reading its height costs nothing extra.
    var s = state.scale, h = grid.scrollHeight, layouts = 0;
    if (fits(h) && h > avail * 0.94) { state.fitScale = s; return; } // already a good fit
    for (var i = 0; i < 4; i++) {
      var next = Math.max(0.15, Math.min(1.8, s * Math.sqrt(avail / Math.max(1, h)) * 0.98));
      if (Math.abs(next - s) / s < 0.025 && fits(h)) break;
      s = next; state.scale = s; applyScale(true); h = grid.scrollHeight; layouts++;
      if (fits(h) && h > avail * 0.94) break;
    }
    // make sure it really fits (columns can jump), shrinking a little at a time
    for (var j = 0; j < 6 && !fits(h); j++) { s *= 0.95; state.scale = s; applyScale(true); h = grid.scrollHeight; layouts++; }
    state.fitScale = s;
    state.fitLayouts = layouts;
    window.scrollTo(0, 0);
  }
  function startFit() {
    stopScroll();
    if (state.mode !== 'grid') $('modeBtn').click();
    state.fitScale = 0;
    state.savedScale = state.scale;
    state.fit = true;
    document.body.classList.add('fit-all');
    syncButtons();
    requestAnimationFrame(fitNow);
  }
  function stopFit() {
    if (!state.fit) return;
    state.fit = false;
    document.body.classList.remove('fit-all');
    state.scale = state.savedScale; applyScale(true);
    syncButtons();
  }
  $('fitBtn').addEventListener('click', function () { if (state.fit) stopFit(); else startFit(); });
  var fitTimer;
  window.addEventListener('resize', function () { clearTimeout(fitTimer); fitTimer = setTimeout(fitNow, 200); });
  document.addEventListener('fullscreenchange', function () { setTimeout(fitNow, 300); });
  $('fsBtn').addEventListener('click', function () { toggleFs(); });
  document.addEventListener('keydown', function (e) {
    if (e.target && e.target.tagName === 'INPUT') return;
    if (state.mode === 'spot') {
      if (e.key === 'ArrowRight') { state.spotIndex++; showSpot(); }
      if (e.key === 'ArrowLeft') { state.spotIndex--; showSpot(); }
      if (e.key === ' ') { e.preventDefault(); $('playBtn').click(); }
    }
  });

  // Auto-scroll for the viewboard
  var lastT = 0, pauseUntil = 0, scrollPos = 0;
  function step(t) {
    if (!state.scrolling) return;
    var dt = lastT ? t - lastT : 0; lastT = t;
    if (t > pauseUntil) {
      var max = document.documentElement.scrollHeight - window.innerHeight;
      if (window.scrollY >= max - 2) { pauseUntil = t + 5000; setTimeout(function () { window.scrollTo({ top: 0, behavior: 'smooth' }); scrollPos = 0; }, 3500); }
      else { scrollPos = Math.max(scrollPos, window.scrollY) + dt * 0.035; window.scrollTo(0, scrollPos); }
    }
    requestAnimationFrame(step);
  }
  function stopScroll() { state.scrolling = false; $('scrollBtn').textContent = '▶ Auto-scroll'; syncButtons(); }
  $('scrollBtn').addEventListener('click', function () {
    if (state.scrolling) { stopScroll(); return; }
    stopFit();
    state.scrolling = true; lastT = 0; scrollPos = window.scrollY; pauseUntil = 0;
    this.textContent = '⏸ Stop scroll';
    syncButtons();
    requestAnimationFrame(step);
  });

  // Director preview from this page
  $('keyBtn').addEventListener('click', function () {
    var k = $('keyInput').value.trim();
    if (!k) return;
    SW.apiPost({ action: 'adminPreview', key: k, wall: wallId }).then(function (res) {
      if (!res.ok) { SW.toast(res.error || 'Wrong key.', 'bad'); return; }
      SW.saveKey(k, false);
      $('keyInput').value = '';
      handle(res);
    }).catch(function () { SW.toast('Couldn\'t reach the wall.', 'bad'); });
  });
  $('endPreview').addEventListener('click', function () {
    SW.clearKey();
    state.cards = []; state.ids = {}; state.rev = '';
    Object.keys(state.slots).forEach(dropSlot);
    load();
  });

  // ---------- Full screen (hides the top bar) ----------
  function toggleFs() {
    if (document.fullscreenElement) { document.exitFullscreen(); return; }
    var el = document.documentElement;
    var req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (req) {
      var p = req.call(el);
      if (p && p.catch) p.catch(function () { document.body.classList.toggle('is-fs'); });
    } else {
      document.body.classList.toggle('is-fs'); // fallback: just hide the bar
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
    if (document.fullscreenElement) document.exitFullscreen(); else document.body.classList.remove('is-fs');
  });

  // Full-screen control bar: tap/click anywhere (or the ☰ button) to show it for a few seconds
  var barTimer;
  function showBar() {
    if (!document.body.classList.contains('is-fs')) return;
    document.body.classList.add('show-bar');
    clearTimeout(barTimer);
    barTimer = setTimeout(function () { document.body.classList.remove('show-bar'); }, 6000);
  }
  document.addEventListener('pointerdown', function (e) {
    if (e.target.closest && e.target.closest('#fsBar')) { showBar(); return; }
    showBar();
  });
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
