/* Student page: write and style a shoutout */
(function () {
  'use strict';
  var SW = window.SW, el = SW.el, $ = function (id) { return document.getElementById(id); };
  SW.initTheme('light');

  var DRAW_LIMIT = 38000; // characters of stroke data (server allows 40000)
  var MAX_STROKES = 300;
  var STARTERS = ['You sounded amazing on…', 'I loved when you…', 'Great job on your solo in…', 'Your narration was…',
    'Our section sounded better because you…', 'You were so focused during…', 'Thank you for helping me…'];

  var state = {
    wall: null, category: 'person', card: 'yellow', ink: 'navy', font: 'hand', stickers: [], strokes: [],
    drawColor: 'black', drawSize: 8, sending: false, sentCount: 0
  };

  // ---------- Build controls ----------
  SW.BANDS.forEach(function (b) { $('fromBand').appendChild(el('option', { value: b, text: b })); });
  SW.BANDS.concat(['All of Raven Band']).forEach(function (b) { $('toBand').appendChild(el('option', { value: b, text: b })); });

  Object.keys(SW.CATEGORIES).forEach(function (k) {
    $('cats').appendChild(el('button', { type: 'button', class: 'chip', 'data-k': k, 'aria-pressed': 'false', text: SW.CATEGORIES[k].label, onclick: function () { setCategory(k); } }));
  });
  STARTERS.forEach(function (s) {
    $('starters').appendChild(el('button', { type: 'button', class: 'chip starter', text: s, onclick: function () { insertStarter(s); } }));
  });
  Object.keys(SW.CARD_COLORS).forEach(function (k) {
    var c = SW.CARD_COLORS[k];
    $('cardColors').appendChild(el('button', { type: 'button', class: 'swatch', 'data-k': k, title: c.name, 'aria-label': c.name + ' card', style: 'background:' + c.hex, onclick: function () { state.card = k; refresh(); } }));
  });
  Object.keys(SW.INK_COLORS).forEach(function (k) {
    var c = SW.INK_COLORS[k];
    $('inkColors').appendChild(el('button', { type: 'button', class: 'swatch ink', 'data-k': k, title: c.name, 'aria-label': c.name + ' writing', style: 'background:' + c.hex, onclick: function () { state.ink = k; refresh(); } }));
  });
  Object.keys(SW.FONTS).forEach(function (k) {
    var f = SW.FONTS[k];
    $('fonts').appendChild(el('button', { type: 'button', class: 'chip font-btn', 'data-k': k, style: 'font-family:' + f.css, text: f.name, onclick: function () { state.font = k; refresh(); } }));
  });
  SW.STICKERS.forEach(function (s) {
    $('stickers').appendChild(el('button', { type: 'button', class: 'sticker-btn', 'data-k': s, 'aria-label': 'Sticker ' + s, text: s, onclick: function () { toggleSticker(s); } }));
  });
  Object.keys(SW.DRAW_COLORS).forEach(function (k) {
    $('drawColors').appendChild(el('button', { type: 'button', class: 'draw-color', 'data-k': k, 'aria-label': k + ' pen', style: 'background:' + SW.DRAW_COLORS[k], onclick: function () { state.drawColor = k; refreshDrawTools(); } }));
  });
  SW.DRAW_SIZES.forEach(function (sz) {
    var dot = Math.max(5, sz * 1.3);
    $('drawSizes').appendChild(el('button', { type: 'button', class: 'draw-size', 'data-k': String(sz), 'aria-label': 'Pen size ' + sz, onclick: function () { state.drawSize = sz; refreshDrawTools(); } }, [el('i', { style: 'width:' + dot + 'px;height:' + dot + 'px' })]));
  });

  function setCategory(k) {
    state.category = k;
    var c = SW.CATEGORIES[k];
    $('toWrap').classList.toggle('hidden', k === 'band');
    $('toBandWrap').classList.toggle('hidden', k !== 'band');
    $('to').placeholder = c.placeholder;
    $('toLabel').textContent = k === 'section' ? 'Which section or instrument?' : k === 'other' ? 'Who?' : 'Their name';
    refresh();
  }

  function insertStarter(s) {
    var t = $('message'), base = s.replace(/…$/, ' ');
    if (!t.value.trim()) t.value = base;
    else t.value = t.value.replace(/\s*$/, ' ') + base;
    t.focus();
    t.setSelectionRange(t.value.length, t.value.length);
    refresh();
  }

  function toggleSticker(s) {
    var i = state.stickers.indexOf(s);
    if (i >= 0) state.stickers.splice(i, 1);
    else if (state.stickers.length < 3) state.stickers.push(s);
    else SW.toast('You can pick up to 3 stickers.');
    refresh();
  }

  function pressed(container, key) {
    Array.prototype.forEach.call($(container).children, function (b) {
      if (b.dataset && b.dataset.k !== undefined) b.setAttribute('aria-pressed', String(b.dataset.k === String(key)));
    });
  }

  // ---------- Current shoutout ----------
  function toValue() { return state.category === 'band' ? $('toBand').value : $('to').value.trim(); }
  function drawingJson() { return state.strokes.length ? JSON.stringify({ s: state.strokes }) : ''; }

  function current() {
    return {
      from: $('from').value.trim(), fromBand: $('fromBand').value, category: state.category, to: toValue(),
      message: $('message').value.trim(), card: state.card, ink: state.ink, font: state.font,
      stickers: state.stickers.slice(), drawing: drawingJson()
    };
  }

  function refresh() {
    pressed('cats', state.category);
    pressed('cardColors', state.card);
    pressed('inkColors', state.ink);
    pressed('fonts', state.font);
    Array.prototype.forEach.call($('stickers').children, function (b) { b.setAttribute('aria-pressed', String(state.stickers.indexOf(b.dataset.k) >= 0)); });
    $('stickerCount').textContent = state.stickers.length ? state.stickers.length + ' of 3 picked' : 'pick up to 3';
    var len = $('message').value.length;
    $('counter').textContent = len + ' / 300';
    $('counter').classList.toggle('warn', len > 270);
    var c = current();
    var prev = $('preview');
    prev.innerHTML = '';
    prev.appendChild(SW.renderCard({ from: c.from || 'Your name', fromBand: c.fromBand, category: c.category, to: c.to || '…', message: c.message || 'Your message will show up here.', card: c.card, ink: c.ink, font: c.font, stickers: c.stickers, drawing: c.drawing }, { noTilt: true }));
    if (state.drawOpen) { paintAll(); }
    saveDraft();
  }

  // ---------- Draft (survives a crashed Chromebook) ----------
  var draftTimer;
  function saveDraft() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(function () {
      SW.store('sw-me', { from: $('from').value, fromBand: $('fromBand').value });
      SW.store('sw-draft', { category: state.category, to: $('to').value, toBand: $('toBand').value, message: $('message').value,
        card: state.card, ink: state.ink, font: state.font, stickers: state.stickers, strokes: state.strokes });
    }, 250);
  }
  function loadDraft() {
    var me = SW.store('sw-me');
    if (me) { $('from').value = me.from || ''; $('fromBand').value = me.fromBand || ''; }
    var d = SW.store('sw-draft');
    if (d) {
      $('to').value = d.to || ''; $('toBand').value = d.toBand || SW.BANDS[0]; $('message').value = d.message || '';
      if (SW.CARD_COLORS[d.card]) state.card = d.card;
      if (SW.INK_COLORS[d.ink]) state.ink = d.ink;
      if (SW.FONTS[d.font]) state.font = d.font;
      state.stickers = (d.stickers || []).filter(function (s) { return SW.STICKERS.indexOf(s) >= 0; }).slice(0, 3);
      state.strokes = Array.isArray(d.strokes) ? d.strokes : [];
      setCategory(SW.CATEGORIES[d.category] ? d.category : 'person');
      if (state.strokes.length) openDraw();
    } else {
      setCategory('person');
    }
  }

  ['from', 'fromBand', 'to', 'toBand', 'message'].forEach(function (id) {
    $(id).addEventListener('input', refresh);
    $(id).addEventListener('change', refresh);
  });

  // ---------- Drawing pad ----------
  var canvas = $('drawCanvas'), ctx = canvas.getContext('2d'), live = null;
  state.drawOpen = false;

  function openDraw() {
    state.drawOpen = true;
    $('drawWrap').classList.remove('hidden');
    $('drawToggle').classList.add('hidden');
    refreshDrawTools();
    requestAnimationFrame(resizeCanvas);
  }
  $('drawToggle').addEventListener('click', openDraw);
  $('drawRemove').addEventListener('click', function () {
    state.strokes = []; state.drawOpen = false;
    $('drawWrap').classList.add('hidden'); $('drawToggle').classList.remove('hidden');
    refresh();
  });
  $('drawUndo').addEventListener('click', function () { state.strokes.pop(); refresh(); updateMeter(); });
  $('drawClear').addEventListener('click', function () { state.strokes = []; refresh(); updateMeter(); });

  function refreshDrawTools() {
    pressed('drawColors', state.drawColor);
    pressed('drawSizes', state.drawSize);
    updateMeter();
  }

  function updateMeter() {
    var used = drawingJson().length / DRAW_LIMIT;
    $('drawMeter').querySelector('i').style.width = Math.min(100, Math.round(used * 100)) + '%';
    $('drawMeter').classList.toggle('full', used > 0.95);
  }

  function resizeCanvas() {
    var box = $('drawBox'), dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(box.clientWidth * dpr));
    canvas.height = Math.max(1, Math.round(box.clientHeight * dpr));
    paintAll();
  }
  window.addEventListener('resize', function () { if (state.drawOpen) resizeCanvas(); });

  function paintAll() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = SW.CARD_COLORS[state.card].hex;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(canvas.width / SW.DRAW_W, 0, 0, canvas.height / SW.DRAW_H, 0, 0);
    state.strokes.concat(live ? [live] : []).forEach(function (st) {
      ctx.strokeStyle = SW.DRAW_COLORS[st[0]];
      ctx.lineWidth = st[1]; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.stroke(new Path2D(SW.strokePath(st[2])));
    });
  }

  function pointFrom(e) {
    var r = canvas.getBoundingClientRect();
    return [Math.round(Math.max(0, Math.min(SW.DRAW_W, (e.clientX - r.left) / r.width * SW.DRAW_W))),
      Math.round(Math.max(0, Math.min(SW.DRAW_H, (e.clientY - r.top) / r.height * SW.DRAW_H)))];
  }

  canvas.addEventListener('pointerdown', function (e) {
    if (state.strokes.length >= MAX_STROKES || drawingJson().length > DRAW_LIMIT - 200) { SW.toast('Your drawing is full! Undo or clear to keep drawing.', 'bad'); return; }
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    var p = pointFrom(e);
    live = [state.drawColor, state.drawSize, [p[0], p[1]]];
    paintAll();
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!live) return;
    var p = pointFrom(e), pts = live[2];
    var dx = p[0] - pts[pts.length - 2], dy = p[1] - pts[pts.length - 1];
    if (dx * dx + dy * dy < 9) return; // skip tiny moves to keep the drawing small
    pts.push(p[0], p[1]);
    ctx.strokeStyle = SW.DRAW_COLORS[live[0]]; ctx.lineWidth = live[1]; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(pts[pts.length - 4], pts[pts.length - 3]); ctx.lineTo(p[0], p[1]); ctx.stroke();
  });
  function endStroke() {
    if (!live) return;
    var st = live; live = null;
    state.strokes.push(st);
    if (drawingJson().length > DRAW_LIMIT) {
      state.strokes.pop();
      SW.toast('Your drawing is full! That last line didn\'t fit.', 'bad');
    }
    refresh(); updateMeter();
  }
  canvas.addEventListener('pointerup', endStroke);
  canvas.addEventListener('pointercancel', endStroke);

  // ---------- Send ----------
  function showError(msg) { $('error').textContent = msg; $('error').classList.toggle('hidden', !msg); }

  function validate(c) {
    if (c.from.length < 2) return 'Type your name (first name and last initial).';
    if (!c.fromBand) return 'Pick your band.';
    if (!c.to) return 'Who is your shoutout for?';
    if (c.message.length < 3) return 'Write your shoutout message.';
    var first = c.from.toLowerCase().split(/\s+/)[0];
    if ((c.category === 'person' || c.category === 'narrator') && first.length > 1 &&
        c.to.toLowerCase().split(/[^a-z]+/).indexOf(first) >= 0) return 'Shoutouts are for someone other than you! 💜';
    return '';
  }

  $('send').addEventListener('click', function () {
    if (state.sending) return;
    var c = current();
    var problem = validate(c);
    showError(problem);
    if (problem) return;
    state.sending = true;
    $('send').disabled = true; $('send').textContent = 'Sending…';
    c.action = 'submit';
    c.wall = state.wall && state.wall.id;
    SW.apiPost(c, 3).then(function (res) {
      if (!res.ok) { showError(res.error || 'Something went wrong. Try again.'); return; }
      state.sentCount++;
      // Keep name, band and style; clear the rest
      $('to').value = ''; $('message').value = ''; state.stickers = []; state.strokes = [];
      state.drawOpen = false; $('drawWrap').classList.add('hidden'); $('drawToggle').classList.remove('hidden');
      refresh();
      $('sentCount').textContent = 'You\'ve sent ' + state.sentCount + ' shoutout' + (state.sentCount === 1 ? '' : 's') + ' today. Keep spreading the love!';
      $('compose').classList.add('hidden');
      $('success').classList.remove('hidden');
      window.scrollTo(0, 0);
    }).catch(function () {
      showError('Couldn\'t reach the wall. Your shoutout is saved on this device. Check your internet and press Send again.');
    }).then(function () {
      state.sending = false; $('send').disabled = false; $('send').textContent = 'Send shoutout 🚀';
    });
  });

  $('another').addEventListener('click', function () {
    $('success').classList.add('hidden');
    $('compose').classList.remove('hidden');
    $('to').focus();
  });

  // ---------- Start ----------
  function show(id) { ['loading', 'closed', 'compose', 'success'].forEach(function (x) { $(x).classList.toggle('hidden', x !== id); }); }

  if (!SW.apiReady()) {
    $('setupWarn').classList.remove('hidden');
    $('wallTitle').textContent = 'Not connected yet';
    show('closed');
    return;
  }
  SW.apiGet({ action: 'config' }).then(function (res) {
    var w = res && res.wall;
    if (!w) { $('wallTitle').textContent = ''; show('closed'); return; }
    state.wall = w;
    $('wallTitle').textContent = w.title;
    if (!w.open) {
      $('closedTitle').textContent = 'Shoutouts for "' + w.title + '" are closed';
      $('closedText').textContent = w.revealed ? 'The wall is up. Go see what everyone wrote!' : 'Mr. Graham will open the wall soon.';
      show('closed');
      return;
    }
    loadDraft();
    refresh();
    show('compose');
  }).catch(function () {
    $('loading').querySelector('h2').textContent = 'Couldn\'t load the wall';
    $('loading').querySelector('p').textContent = 'Check your internet and refresh the page.';
  });
})();
