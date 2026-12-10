/* The Shoutout Wall: viewboard grid / spotlight, and students' devices */
(function () {
  'use strict';
  var SW = window.SW, $ = function (id) { return document.getElementById(id); };
  SW.initTheme('dark');

  var params = new URLSearchParams(location.search);
  var wallId = params.get('wall') || '';
  var state = {
    cards: [], ids: {}, mode: 'grid', query: '', scale: Number(SW.store('sw-wall-scale')) || 1,
    spotIndex: 0, playing: true, spotTimer: null, scrolling: false, preview: false, loadedOnce: false
  };

  function directorKey() {
    try { return sessionStorage.getItem('sw-key') || localStorage.getItem('sw-key') || ''; } catch (e) { return ''; }
  }

  function applyScale(noSave) {
    document.documentElement.style.setProperty('--wall-scale', state.scale);
    document.documentElement.style.setProperty('--col', Math.round(300 * state.scale) + 'px');
    if (!noSave) SW.store('sw-wall-scale', state.scale);
  }
  applyScale();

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
    var req = key ? SW.apiPost({ action: 'adminPreview', key: key, wall: wallId }) : SW.apiGet({ action: 'wall', wall: wallId });
    req.then(function (res) {
      if (key && res && res.auth === false) {
        try { sessionStorage.removeItem('sw-key'); } catch (e) { /* ignore */ }
        return load();
      }
      if (!res || !res.ok) { $('loading').textContent = (res && res.error) || 'Couldn\'t load the wall.'; return; }
      handle(res);
    }).catch(function () {
      if (!state.loadedOnce) $('loading').textContent = 'Couldn\'t reach the wall. Check the internet; it will keep trying.';
    });
  }

  function handle(res) {
    state.loadedOnce = true;
    $('loading').classList.add('hidden');
    var w = res.wall || {};
    if (!wallId && w.id) wallId = w.id;
    $('title').textContent = w.title || 'Shoutout Wall';
    document.title = (w.title || 'Shoutout Wall') + ' · Raven Band';
    state.preview = !!res.preview && !w.revealed;
    state.wallOpen = !!w.open;
    $('previewBanner').classList.toggle('hidden', !state.preview);

    if (!res.revealed) {
      $('closedView').classList.remove('hidden');
      $('controls').classList.add('hidden');
      $('gridView').classList.add('hidden');
      $('spotView').classList.add('hidden');
      $('spotNav').classList.add('hidden');
      $('count').textContent = '';
      $('closedTitle').textContent = w.title ? w.title : 'The wall is being built!';
      $('closedText').textContent = 'The wall is being built! Shoutouts will appear here when Mr. Graham reveals it.';
      $('sendLink').classList.toggle('hidden', !w.open);
      $('sendUrl').textContent = location.host + SW.siteDir();
      showQr();
      return;
    }
    $('closedView').classList.add('hidden');
    $('controls').classList.remove('hidden');
    showQr();

    var firstLoad = !state.cardsLoaded;
    var fresh = [];
    res.cards.forEach(function (c) {
      if (!state.ids[c.id]) { state.ids[c.id] = true; state.cards.push(c); fresh.push(c.id); }
    });
    // Drop cards that were hidden after approval
    var keep = {}, before = state.cards.length;
    res.cards.forEach(function (c) { keep[c.id] = true; });
    state.cards = state.cards.filter(function (c) { if (!keep[c.id]) { delete state.ids[c.id]; return false; } return true; });
    var removed = before - state.cards.length;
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

  function render(fresh) {
    fresh = fresh || [];
    var list = visible();
    $('emptyView').classList.toggle('hidden', list.length > 0 || state.cards.length === 0);
    if (state.cards.length === 0) {
      $('emptyView').textContent = 'No shoutouts on this wall yet.';
      $('emptyView').classList.remove('hidden');
    } else {
      $('emptyView').textContent = 'No shoutouts match "' + state.query + '".';
    }
    if (state.mode === 'grid') {
      $('gridView').classList.remove('hidden');
      $('spotView').classList.add('hidden');
      $('spotNav').classList.add('hidden');
      var grid = $('gridView');
      grid.innerHTML = '';
      // Newest first, so live shoutouts pop in at the top
      list.slice().reverse().forEach(function (c) {
        var card = SW.renderCard(c);
        card.addEventListener('click', function (e) { e.stopPropagation(); openZoom(c); });
        if (fresh.indexOf(c.id) >= 0) {
          card.classList.add('new');
          setTimeout(function () { card.classList.remove('new'); }, 10000);
        }
        // Each note sits in its own slot with room above it for the tape and stickers, so nothing
        // pokes into the column before it (some viewboard browsers draw that overhang at the bottom
        // of the previous column, which looks like chopped-off notes).
        var slot = document.createElement('div');
        slot.className = 'card-slot';
        slot.appendChild(card);
        grid.appendChild(slot);
      });
    } else {
      $('gridView').classList.add('hidden');
      $('spotView').classList.remove('hidden');
      $('spotNav').classList.toggle('hidden', list.length === 0);
      showSpot();
    }
    afterRender();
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

  function afterRender() {
    if (state.fit) {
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
    if (!list.length) return;
    if (state.spotIndex >= list.length) state.spotIndex = 0;
    if (state.spotIndex < 0) state.spotIndex = list.length - 1;
    spot.appendChild(SW.renderCard(list[state.spotIndex], { noTilt: true }));
    $('spotPos').textContent = (state.spotIndex + 1) + ' / ' + list.length;
    clearTimeout(state.spotTimer);
    if (state.playing) {
      var c = list[state.spotIndex];
      var ms = 7000 + Math.min(6000, (c.message || '').length * 30) + (c.drawing ? 2000 : 0);
      state.spotTimer = setTimeout(function () { state.spotIndex++; showSpot(); }, ms);
    }
  }

  // ---------- Controls ----------
  $('search').addEventListener('input', function () { state.query = this.value.trim(); state.spotIndex = 0; render(); });
  $('modeBtn').addEventListener('click', function () {
    state.mode = state.mode === 'grid' ? 'spot' : 'grid';
    this.textContent = state.mode === 'grid' ? '🔦 Spotlight' : '🧱 Wall';
    $('scrollBtn').classList.toggle('hidden', state.mode !== 'grid');
    if (state.mode !== 'grid') { stopScroll(); stopFit(); }
    clearTimeout(state.spotTimer);
    window.scrollTo(0, 0);
    render();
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
  function fitNow() {
    if (!state.fit || state.mode !== 'grid') return;
    var grid = $('gridView');
    if (grid.classList.contains('hidden')) return;
    var top = grid.getBoundingClientRect().top + window.scrollY;
    var avail = window.innerHeight - top;
    var lo = 0.2, hi = 1.8;
    for (var i = 0; i < 9; i++) {
      var mid = (lo + hi) / 2;
      state.scale = mid; applyScale(true);
      if (grid.scrollHeight <= avail && grid.scrollWidth <= window.innerWidth + 2) lo = mid; else hi = mid;
    }
    state.scale = lo; applyScale(true);
    window.scrollTo(0, 0);
  }
  function startFit() {
    stopScroll();
    if (state.mode !== 'grid') $('modeBtn').click();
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
      try { sessionStorage.setItem('sw-key', k); } catch (e) { /* ignore */ }
      $('keyInput').value = '';
      handle(res);
    }).catch(function () { SW.toast('Couldn\'t reach the wall.', 'bad'); });
  });
  $('endPreview').addEventListener('click', function () {
    try { sessionStorage.removeItem('sw-key'); localStorage.removeItem('sw-key'); } catch (e) { /* ignore */ }
    state.cards = []; state.ids = {};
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
